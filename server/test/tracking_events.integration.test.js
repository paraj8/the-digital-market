const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const TrackingEvent = require("../src/modules/shipping/tracking_event_model");
const TrackingEventReceipt = require(
  "../src/modules/shipping/tracking_event_receipt_model"
);
const { createDefaultRepository } = require(
  "../src/modules/shipping/tracking_event_service"
);

const mongoTestUri = process.env.MONGO_TEST_URI;
const databaseName =
  process.env.MONGO_TEST_DB_NAME ||
  "the_digital_market_tracking_test";
const isDedicatedDisposableDatabase =
  /^mongodb(\+srv)?:\/\//i.test(mongoTestUri || "") &&
  /test/i.test(databaseName);

test(
  "tracking event unique indexes and claims are enforced by MongoDB",
  { skip: !isDedicatedDisposableDatabase },
  async (t) => {
    let connected = false;
    let safeToDropDatabase = false;
    try {
      await mongoose.connect(mongoTestUri, {
        dbName: databaseName,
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
      ]);

      const [eventIndexes, receiptIndexes] =
        await Promise.all([
          TrackingEvent.collection.listIndexes().toArray(),
          TrackingEventReceipt.collection.listIndexes().toArray(),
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

    } finally {
      if (safeToDropDatabase) {
        await mongoose.connection.dropDatabase();
      }
      if (connected) await mongoose.disconnect();
    }
  }
);
