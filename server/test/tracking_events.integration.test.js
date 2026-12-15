const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const TrackingEvent = require("../src/modules/shipping/tracking_event_model");
const TrackingEventReceipt = require(
  "../src/modules/shipping/tracking_event_receipt_model"
);
const TrackingWebhookDelivery = require(
  "../src/modules/shipping/tracking_webhook_delivery_model"
);
const { createDefaultRepository } = require(
  "../src/modules/shipping/tracking_event_service"
);
const { createTrackingWebhookService } = require(
  "../src/modules/shipping/tracking_webhook_service"
);
const { runMongoTransaction } = require(
  "../src/services/mongo_transaction_service"
);

const mongoTestUri = process.env.MONGO_TEST_URI;
const databaseName = (() => {
  if (!mongoTestUri) return null;
  try {
    return decodeURIComponent(new URL(mongoTestUri).pathname)
      .replace(/^\/+/, "")
      .split("/")[0];
  } catch {
    return null;
  }
})();
const isDedicatedDisposableDatabase =
  process.env.RUN_DISPOSABLE_MONGO_TESTS === "1" &&
  /^the_digital_market_tracking_test(?:_[a-z0-9]+)?$/i.test(
    databaseName || ""
  );

test(
  "tracking event unique indexes and claims are enforced by MongoDB",
  { skip: !isDedicatedDisposableDatabase },
  async (t) => {
    let connected = false;
    let safeToDropDatabase = false;
    try {
      await mongoose.connect(mongoTestUri, {
        serverSelectionTimeoutMS: 5000,
      });
      connected = true;
      const hello = await mongoose.connection.db.admin().command({
        hello: 1,
      });
      if (!hello.setName && hello.msg !== "isdbgrid") {
        t.skip("MONGO_TEST_URI must point to a disposable replica set or mongos.");
        return;
      }

      safeToDropDatabase = true;
      await mongoose.connection.dropDatabase();
      await Promise.all([
        TrackingEvent.createIndexes(),
        TrackingEventReceipt.createIndexes(),
        TrackingWebhookDelivery.createIndexes(),
      ]);

      const [eventIndexes, receiptIndexes, deliveryIndexes] =
        await Promise.all([
          TrackingEvent.collection.listIndexes().toArray(),
          TrackingEventReceipt.collection.listIndexes().toArray(),
          TrackingWebhookDelivery.collection.listIndexes().toArray(),
        ]);
      assert.ok(
        eventIndexes.some(
          (index) =>
            index.unique === true && index.key.deduplicationKey === 1
        )
      );
      assert.ok(
        eventIndexes.some(
          (index) =>
            index.unique === true &&
            index.key.providerId === 1 &&
            index.key.providerAccountReference === 1 &&
            index.key.providerTrackingIdentifier === 1 &&
            index.key.providerEventId === 1
        )
      );
      assert.ok(
        receiptIndexes.some(
          (index) =>
            index.key.order === 1 &&
            index.key.shipment === 1 &&
            index.key.receivedAt === -1
        )
      );
      assert.ok(
        deliveryIndexes.some(
          (index) =>
            index.unique === true &&
            index.key.providerId === 1 &&
            index.key.providerAccountReference === 1 &&
            index.key.deliveryKey === 1
        )
      );

      const orderId = new mongoose.Types.ObjectId();
      const shipmentId = new mongoose.Types.ObjectId();
      const event = await TrackingEvent.create({
        order: orderId,
        shipment: shipmentId,
        providerId: "mock-carrier",
        providerAccountReference: "disposable-account",
        providerTrackingIdentifier: "AWB-TEST-1",
        providerEventId: "provider-event-1",
        eventCode: "in_transit",
        status: "in_transit",
        occurredAt: new Date("2026-03-01T10:00:00.000Z"),
        receivedAt: new Date(),
        source: "polling",
        deduplicationKey: "test-deduplication-key",
        processingStatus: "pending",
        nextAttemptAt: new Date(),
      });
      const repository = createDefaultRepository();
      const claimTime = new Date();
      const claims = await Promise.all([
        repository.claimEvent({
          eventId: event._id,
          token: "claim-a",
          now: claimTime,
          leaseMs: 30_000,
          maxAttempts: 5,
        }),
        repository.claimEvent({
          eventId: event._id,
          token: "claim-b",
          now: claimTime,
          leaseMs: 30_000,
          maxAttempts: 5,
        }),
      ]);
      assert.equal(claims.filter(Boolean).length, 1);

      const duplicate = new TrackingEvent({
        order: orderId,
        shipment: shipmentId,
        providerId: "mock-carrier",
        providerAccountReference: "disposable-account",
        providerTrackingIdentifier: "AWB-TEST-1",
        eventCode: "in_transit",
        status: "in_transit",
        occurredAt: new Date("2026-03-01T10:00:00.000Z"),
        receivedAt: new Date(),
        source: "polling",
        deduplicationKey: "test-deduplication-key",
      });
      await assert.rejects(duplicate.save(), { code: 11000 });
      const duplicateProviderId = new TrackingEvent({
        order: orderId,
        shipment: shipmentId,
        providerId: "mock-carrier",
        providerAccountReference: "disposable-account",
        providerTrackingIdentifier: "AWB-TEST-1",
        providerEventId: "provider-event-1",
        eventCode: "in_transit",
        status: "in_transit",
        occurredAt: new Date("2026-03-01T10:00:00.000Z"),
        receivedAt: new Date(),
        source: "polling",
        deduplicationKey: "different-deduplication-key",
      });
      await assert.rejects(duplicateProviderId.save(), { code: 11000 });

      const deliveryDocument = {
        providerId: "mock-carrier",
        providerAccountReference: "disposable-account",
        providerDeliveryId: "delivery-rollback",
        deliveryKey: "delivery-rollback-key",
        payloadFingerprint: "payload-fingerprint",
        providerTrackingIdentifier: "AWB-TEST-1",
        events: [],
        receivedAt: new Date(),
        verifiedAt: new Date(),
        nextAttemptAt: new Date(),
      };
      await assert.rejects(
        runMongoTransaction(async (session) => {
          await TrackingWebhookDelivery.create(
            [deliveryDocument],
            { session }
          );
          throw new Error("simulated failure after receipt staging");
        }),
        /simulated failure/
      );
      assert.equal(
        await TrackingWebhookDelivery.countDocuments({
          deliveryKey: "delivery-rollback-key",
        }),
        0
      );

      await TrackingWebhookDelivery.create(deliveryDocument);
      assert.equal(
        await TrackingWebhookDelivery.countDocuments({
          deliveryKey: "delivery-rollback-key",
        }),
        1
      );

      let webhookProcessingCalls = 0;
      const webhookService = createTrackingWebhookService({
        deliveryModel: TrackingWebhookDelivery,
        trackingEventProcessor: {
          async ingestEvents() {
            webhookProcessingCalls += 1;
            return [];
          },
        },
        now: () => new Date(),
      });
      await Promise.all([
        webhookService.processNextDelivery(),
        webhookService.processNextDelivery(),
      ]);
      assert.equal(webhookProcessingCalls, 1);
      assert.equal(
        await TrackingWebhookDelivery.countDocuments({
          deliveryKey: "delivery-rollback-key",
          processingStatus: "processed",
        }),
        1
      );
    } finally {
      if (safeToDropDatabase) {
        await mongoose.connection.dropDatabase();
      }
      if (connected) await mongoose.disconnect();
    }
  }
);
