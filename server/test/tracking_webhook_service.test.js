const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createTrackingWebhookService,
} = require("../src/modules/shipping/tracking_webhook_service");
const TrackingWebhookDelivery = require("../src/modules/shipping/tracking_webhook_delivery_model");

const createMockDeliveryModel = () => {
  const deliveries = [];
  let nextId = 1;
  const matches = (delivery, filter) =>
    Object.entries(filter).every(([key, value]) => {
      if (key === "$or") {
        return value.some((condition) => matches(delivery, condition));
      }
      if (key === "processingAttempts") {
        return delivery.processingAttempts < value.$lt;
      }
      if (key === "nextAttemptAt") {
        if (value === null) return delivery.nextAttemptAt == null;
        return (
          delivery.nextAttemptAt == null ||
          delivery.nextAttemptAt <= value.$lte
        );
      }
      if (key === "leaseExpiresAt") {
        return value === null
          ? delivery.leaseExpiresAt == null
          : delivery.leaseExpiresAt <= value.$lte;
      }
      return String(delivery[key]) === String(value);
    });
  const apply = (delivery, update) => {
    Object.assign(delivery, update.$set || {});
    for (const [key, value] of Object.entries(update.$inc || {})) {
      delivery[key] = (delivery[key] || 0) + value;
    }
  };
  return {
    deliveries,
    async create(documents) {
      const document = documents[0];
      if (
        deliveries.some(
          (existing) =>
            existing.providerId === document.providerId &&
            existing.providerAccountReference ===
              document.providerAccountReference &&
            existing.deliveryKey === document.deliveryKey
        )
      ) {
        const error = new Error("duplicate delivery");
        error.code = 11000;
        throw error;
      }
      const delivery = {
        ...document,
        _id: String(nextId++).padStart(24, "0"),
        duplicateCount: 0,
        conflictingDuplicateCount: 0,
        processingAttempts: 0,
        manualRetryCount: 0,
      };
      deliveries.push(delivery);
      return [delivery];
    },
    async findOne(filter) {
      return deliveries.find((delivery) => matches(delivery, filter)) || null;
    },
    async updateOne(filter, update) {
      const delivery = deliveries.find((candidate) =>
        matches(candidate, filter)
      );
      if (!delivery) return { matchedCount: 0 };
      apply(delivery, update);
      return { matchedCount: 1 };
    },
    findOneAndUpdate(filter, update) {
      const delivery = deliveries.find((candidate) =>
        matches(candidate, filter)
      );
      if (!delivery) return Promise.resolve(null);
      apply(delivery, update);
      return Promise.resolve(delivery);
    },
  };
};

const makeFixture = ({ maxProcessingAttempts = 5, failProcessingCount = 0 } = {}) => {
  let currentTime = new Date("2026-03-01T00:00:00.000Z");
  let remainingFailures = failProcessingCount;
  const deliveryModel = createMockDeliveryModel();
  const calls = [];
  const provider = {
    id: "mock-carrier",
    async verifyTrackingWebhook({ headers, rawBody }) {
      assert.equal(headers["x-mock-signature"], "verified");
      assert.ok(Buffer.isBuffer(rawBody));
      return {
        verified: true,
        providerAccountReference: "test-account",
        providerDeliveryId: "delivery-1",
        providerTrackingIdentifier: "awb-1",
        events: [
          {
            providerEventId: "event-1",
            eventCode: "in_transit",
            status: "in_transit",
            occurredAt: "2026-02-28T10:00:00.000Z",
            description: "Shipment in transit",
          },
        ],
        acknowledgement: {
          statusCode: 202,
          contentType: "application/json",
          body: { received: true },
        },
      };
    },
  };
  const trackingEventProcessor = {
    async ingestEvents(input, events, options) {
      calls.push({ input, events, options });
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        throw new Error("simulated transient event persistence error");
      }
      return events.map((trackingEvent) => ({
        event: { _id: "tracking-event-1", status: trackingEvent.status },
        receipt: { outcome: "accepted" },
      }));
    },
  };
  const service = createTrackingWebhookService({
    providers: [provider],
    deliveryModel,
    trackingEventProcessor,
    transactionRunner: async (operation) => operation({}),
    now: () => new Date(currentTime),
    maxProcessingAttempts,
  });
  return {
    service,
    provider,
    deliveryModel,
    calls,
    setTime(value) {
      currentTime = new Date(value);
    },
  };
};

const webhookRequest = () => ({
  providerId: "mock-carrier",
  headers: { "x-mock-signature": "verified" },
  rawBody: Buffer.from('{"mock":"payload"}'),
});

test("verified webhook receipt is durable before acknowledgement", async () => {
  const fixture = makeFixture();
  const acknowledgement = await fixture.service.receive(webhookRequest());

  assert.equal(acknowledgement.statusCode, 202);
  assert.equal(fixture.deliveryModel.deliveries.length, 1);
  assert.equal(
    fixture.deliveryModel.deliveries[0].processingStatus,
    "pending"
  );
  assert.equal(fixture.calls.length, 0);
  assert.equal(
    Object.prototype.hasOwnProperty.call(
      fixture.deliveryModel.deliveries[0],
      "rawBody"
    ),
    false
  );
});

test("unverified webhook deliveries are rejected without persisting or acknowledging", async () => {
  const fixture = makeFixture();
  fixture.provider.verifyTrackingWebhook = async () => ({
    verified: false,
  });

  await assert.rejects(
    fixture.service.receive(webhookRequest()),
    { code: "TRACKING_WEBHOOK_UNVERIFIED" }
  );
  assert.equal(fixture.deliveryModel.deliveries.length, 0);
});

test("duplicate webhook delivery increments receipt count without re-queueing", async () => {
  const fixture = makeFixture();
  await fixture.service.receive(webhookRequest());
  await fixture.service.processNextDelivery();
  await fixture.service.receive(webhookRequest());

  assert.equal(fixture.deliveryModel.deliveries.length, 1);
  assert.equal(fixture.deliveryModel.deliveries[0].duplicateCount, 1);
  assert.equal(fixture.calls.length, 1);
});

test("concurrent delivery workers claim a webhook receipt only once", async () => {
  const fixture = makeFixture();
  await fixture.service.receive(webhookRequest());
  const results = await Promise.all([
    fixture.service.processNextDelivery(),
    fixture.service.processNextDelivery(),
  ]);

  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(fixture.calls.length, 1);
});

test("webhook processing failure is retried from its durable receipt", async () => {
  const fixture = makeFixture({ failProcessingCount: 1 });
  await fixture.service.receive(webhookRequest());
  const firstAttempt = await fixture.service.processNextDelivery();
  assert.equal(firstAttempt.processingStatus, "pending");
  assert.equal(fixture.deliveryModel.deliveries.length, 1);

  fixture.setTime("2026-03-01T00:00:02.000Z");
  const secondAttempt = await fixture.service.processNextDelivery();
  assert.equal(secondAttempt.processingStatus, "processed");
  assert.equal(fixture.calls.length, 2);
  assert.deepEqual(fixture.calls[1].options, {
    processImmediately: true,
  });
  assert.equal(fixture.calls[1].input.source, "webhook");
  assert.equal(
    fixture.deliveryModel.deliveries[0].processingStatus,
    "processed"
  );
});

test("failed webhook receipt can be explicitly retried after reaching its attempt limit", async () => {
  const fixture = makeFixture({
    maxProcessingAttempts: 1,
    failProcessingCount: 1,
  });
  await fixture.service.receive(webhookRequest());
  const failed = await fixture.service.processNextDelivery();
  assert.equal(failed.processingStatus, "failed");

  const queued = await fixture.service.retryFailedDelivery(failed._id);
  assert.equal(queued.processingStatus, "pending");
  const retried = await fixture.service.processNextDelivery();
  assert.equal(retried.processingStatus, "processed");
  assert.equal(
    fixture.deliveryModel.deliveries[0].processingStatus,
    "processed"
  );
});

test("Delhivery does not accept tracking webhooks without verified contract support", async () => {
  const fixture = makeFixture();
  fixture.service = createTrackingWebhookService({
    providers: [{ id: "delhivery" }],
    deliveryModel: fixture.deliveryModel,
    trackingEventProcessor: { ingestEvents: async () => [] },
    transactionRunner: async (operation) => operation({}),
  });
  await assert.rejects(
    fixture.service.receive({
      ...webhookRequest(),
      providerId: "delhivery",
    }),
    { code: "SHIPPING_OPERATION_UNSUPPORTED" }
  );
});

test("webhook delivery index enforces provider-scoped idempotency", () => {
  const indexes = TrackingWebhookDelivery.schema.indexes();
  assert.ok(
    indexes.some(
      ([index, options]) =>
        index.providerId === 1 &&
        index.providerAccountReference === 1 &&
        index.deliveryKey === 1 &&
        options.unique === true
    )
  );
});
