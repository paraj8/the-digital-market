const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  createTrackingEventService,
} = require("../src/modules/shipping/tracking_event_service");

const objectId = (suffix) => suffix.padStart(24, "0");

const makeFixture = ({ maxProcessingAttempts = 5 } = {}) => {
  const order = {
    _id: objectId("1"),
    orderStatus: "processing",
    fulfilmentStatus: "booked",
    shippingQuote: objectId("2"),
  };
  const shipment = {
    _id: objectId("3"),
    order: order._id,
    providerId: "mock-carrier",
    providerAccountReference: "test-account",
    providerShipmentReference: "mock-shipment",
    awb: "mock-awb",
    bookingState: "booked",
    tracking: {
      status: "unknown",
      lastEventAt: null,
      handedOverAt: null,
      events: [{ status: "shipment_created", description: "legacy" }],
    },
  };
  const quote = {
    _id: order.shippingQuote,
    packagePlan: { packages: [{ warehouseId: objectId("4") }] },
  };
  const events = [];
  const receipts = [];
  let nextId = 10;
  let failNextShipmentSave = false;
  const matchesIdentity = (existing, incoming) =>
    existing.deduplicationKey === incoming.deduplicationKey ||
    (incoming.providerEventId &&
      existing.providerId === incoming.providerId &&
      existing.providerAccountReference ===
        incoming.providerAccountReference &&
      existing.providerTrackingIdentifier ===
        incoming.providerTrackingIdentifier &&
      existing.providerEventId === incoming.providerEventId);
  const repository = {
    async findEventByIdentity(incoming) {
      return events.find((event) => matchesIdentity(event, incoming)) || null;
    },
    async getEvent(id) {
      return events.find((event) => event._id === String(id)) || null;
    },
    async getReceipt(id) {
      return receipts.find((receipt) => receipt._id === String(id)) || null;
    },
    async getShipment(id) {
      return shipment._id === String(id) ? shipment : null;
    },
    async findShipmentByTrackingIdentifier(query) {
      return query.providerId === shipment.providerId &&
        query.providerAccountReference ===
          shipment.providerAccountReference &&
        [shipment.awb, shipment.providerShipmentReference].includes(
          query.providerTrackingIdentifier
        )
        ? shipment
        : null;
    },
    async getOrder(id) {
      return order._id === String(id) ? order : null;
    },
    async getQuote(id) {
      return quote._id === String(id) ? quote : null;
    },
    async listShipments() {
      return [shipment];
    },
    async createEvent(document) {
      if (events.some((event) => matchesIdentity(event, document))) {
        const error = new Error("duplicate event");
        error.code = 11000;
        throw error;
      }
      const event = { ...document, _id: objectId(String(nextId++)) };
      events.push(event);
      return event;
    },
    async createReceipt(document) {
      const receipt = { ...document, _id: objectId(String(nextId++)) };
      receipts.push(receipt);
      return receipt;
    },
    async saveEvent(event) {
      return event;
    },
    async saveShipment(updated) {
      if (failNextShipmentSave) {
        failNextShipmentSave = false;
        throw new Error("simulated shipment write failure");
      }
      Object.assign(shipment, updated);
      return shipment;
    },
    async saveOrder(updated) {
      Object.assign(order, updated);
      return order;
    },
    async updateReceivedReceipts(eventId, outcome, details) {
      for (const receipt of receipts) {
        if (
          receipt.trackingEvent === eventId &&
          receipt.outcome === "received"
        ) {
          Object.assign(receipt, details, { outcome });
        }
      }
    },
    async claimEvent({ eventId, token, now, leaseMs, maxAttempts }) {
      const event = events.find(
        (candidate) =>
          (!eventId || candidate._id === String(eventId)) &&
          candidate.processingAttempts < maxAttempts &&
          ((candidate.processingStatus === "pending" &&
            (!candidate.nextAttemptAt ||
              candidate.nextAttemptAt <= now)) ||
            (candidate.processingStatus === "processing" &&
              candidate.leaseExpiresAt <= now))
      );
      if (!event) return null;
      event.processingStatus = "processing";
      event.processingAttempts += 1;
      event.claimToken = token;
      event.leaseExpiresAt = new Date(now.getTime() + leaseMs);
      return event;
    },
    async requeueFailedEvent(id, now) {
      const event = events.find(
        (candidate) =>
          candidate._id === String(id) &&
          candidate.processingStatus === "failed"
      );
      if (!event) return null;
      Object.assign(event, {
        processingStatus: "pending",
        nextAttemptAt: now,
        processingAttempts: 0,
        manualRetryCount: (event.manualRetryCount || 0) + 1,
        claimToken: null,
        leaseExpiresAt: null,
        failureCode: null,
        safeFailureMessage: null,
      });
      return event;
    },
    async listEventsForShipment(id) {
      return events
        .filter((event) => event.shipment === String(id))
        .sort(
          (left, right) =>
            (left.occurredAt?.getTime() || 0) -
              (right.occurredAt?.getTime() || 0) ||
            left.receivedAt - right.receivedAt
        );
    },
    async listReceiptsForShipment(id) {
      return receipts.filter((receipt) => receipt.shipment === String(id));
    },
  };
  const service = createTrackingEventService({
    repository,
    transactionRunner: async (operation) => operation({}),
    now: () => new Date("2026-03-01T00:00:00.000Z"),
    maxProcessingAttempts,
  });
  return {
    order,
    shipment,
    quote,
    events,
    receipts,
    service,
    failShipmentSave() {
      failNextShipmentSave = true;
    },
  };
};

const input = (event, overrides = {}) => ({
  providerId: "mock-carrier",
  providerAccountReference: "test-account",
  providerTrackingIdentifier: "mock-awb",
  shipmentId: objectId("3"),
  source: "polling",
  event,
  ...overrides,
});

const event = (status, occurredAt, extra = {}) => ({
  status,
  eventCode: status,
  occurredAt,
  description: `Shipment ${status}`,
  ...extra,
});

test("duplicate events with and without provider IDs create one canonical event", async () => {
  const fixture = makeFixture();
  const withId = event("in_transit", "2026-02-01T10:00:00.000Z", {
    providerEventId: "event-1",
  });
  await fixture.service.ingestEvent(input(withId));
  const duplicateWithId = await fixture.service.ingestEvent(input(withId));
  const withoutId = event("out_for_delivery", "2026-02-01T11:00:00.000Z");
  await fixture.service.ingestEvent(input(withoutId));
  const duplicateWithoutId = await fixture.service.ingestEvent(
    input(withoutId)
  );

  assert.equal(fixture.events.length, 2);
  assert.equal(duplicateWithId.receipt.outcome, "duplicate");
  assert.equal(duplicateWithoutId.receipt.outcome, "duplicate");
});

test("conflicting events with identical timestamps use a deterministic terminal-aware rule", async () => {
  const fixture = makeFixture();
  const occurredAt = "2026-02-01T10:00:00.000Z";
  await fixture.service.ingestEvent(
    input(event("in_transit", occurredAt, { providerEventId: "first" }))
  );
  const conflict = await fixture.service.ingestEvent(
    input(event("exception", occurredAt, { providerEventId: "second" }))
  );
  assert.equal(fixture.shipment.tracking.status, "in_transit");
  assert.equal(conflict.event.processingStatus, "ignored");

  const delivered = await fixture.service.ingestEvent(
    input(event("delivered", occurredAt, { providerEventId: "delivered" }))
  );
  assert.equal(delivered.event.processingStatus, "accepted");
  assert.equal(fixture.shipment.tracking.status, "delivered");
});

test("missing and invalid provider timestamps are retained but never applied", async () => {
  const fixture = makeFixture();
  const invalid = await fixture.service.ingestEvent(
    input(event("in_transit", "not-a-provider-time"))
  );
  const missing = await fixture.service.ingestEvent(
    input(event("out_for_delivery", null))
  );

  assert.equal(fixture.events.length, 2);
  assert.equal(fixture.events[0].timestampIssue, "invalid");
  assert.equal(fixture.events[1].timestampIssue, "missing");
  assert.equal(invalid.event.processingStatus, "ignored");
  assert.equal(missing.event.processingStatus, "ignored");
  assert.equal(fixture.shipment.tracking.status, "unknown");
  assert.equal(fixture.shipment.tracking.lastEventAt, null);
});

test("delayed out-of-order events remain in history without regressing shipment state", async () => {
  const fixture = makeFixture();
  await fixture.service.ingestEvent(
    input(event("in_transit", "2026-02-02T10:00:00.000Z", {
      providerEventId: "later",
    }))
  );
  const delayed = await fixture.service.ingestEvent(
    input(event("out_for_delivery", "2026-02-01T10:00:00.000Z", {
      providerEventId: "older",
    }))
  );

  assert.equal(fixture.events.length, 2);
  assert.equal(delayed.event.processingStatus, "ignored");
  assert.equal(fixture.shipment.tracking.status, "in_transit");
});

test("delivered shipment state cannot regress through ordinary tracking events", async () => {
  const fixture = makeFixture();
  await fixture.service.ingestEvent(
    input(event("delivered", "2026-02-02T10:00:00.000Z", {
      providerEventId: "delivered",
    }))
  );
  const delayed = await fixture.service.ingestEvent(
    input(event("in_transit", "2026-02-03T10:00:00.000Z", {
      providerEventId: "late-regression",
    }))
  );

  assert.equal(delayed.event.processingStatus, "ignored");
  assert.equal(fixture.shipment.tracking.status, "delivered");
  assert.equal(fixture.order.orderStatus, "delivered");
});

test("exception and lost events remain operational and never cancel the order", async () => {
  const fixture = makeFixture();
  const exception = await fixture.service.ingestEvent(
    input(event("exception", "2026-02-01T10:00:00.000Z", {
      providerEventId: "exception",
    }))
  );
  const lost = await fixture.service.ingestEvent(
    input(event("lost", "2026-02-01T11:00:00.000Z", {
      providerEventId: "lost",
    }))
  );

  assert.equal(exception.event.processingStatus, "accepted");
  assert.equal(fixture.order.fulfilmentStatus, "tracking_exception");
  assert.equal(lost.event.processingStatus, "accepted");
  assert.equal(fixture.shipment.tracking.status, "lost");
  assert.equal(fixture.order.orderStatus, "processing");
  assert.notEqual(fixture.order.orderStatus, "cancelled");
});

test("normalized courier RTO status is tracked without refund or inventory changes", async () => {
  const fixture = makeFixture();
  fixture.shipment.providerId = "delhivery";
  fixture.shipment.tracking.status = "in_transit";
  fixture.shipment.tracking.handedOverAt = new Date(
    "2026-02-01T09:00:00.000Z"
  );
  fixture.order.orderStatus = "shipped";
  fixture.order.paymentStatus = "paid";
  fixture.order.inventoryStatus = "deducted";
  const received = await fixture.service.ingestEvent(
    input(
      event("return_to_origin", "2026-02-01T10:00:00.000Z", {
        eventCode: "RT|In Transit",
        providerEventId: "documented-return",
      }),
      { providerId: "delhivery" }
    )
  );
  const regression = await fixture.service.ingestEvent(
    input(
      event("in_transit", "2026-02-01T11:00:00.000Z", {
        eventCode: "UD|In Transit",
        providerEventId: "late-forward-event",
      }),
      { providerId: "delhivery" }
    )
  );

  assert.equal(received.event.processingStatus, "accepted");
  assert.equal(regression.event.processingStatus, "ignored");
  assert.equal(fixture.shipment.tracking.status, "return_to_origin");
  assert.equal(fixture.order.orderStatus, "shipped");
  assert.equal(fixture.order.fulfilmentStatus, "tracking_exception");
  assert.equal(fixture.order.paymentStatus, "paid");
  assert.equal(fixture.order.inventoryStatus, "deducted");
});

test("failed processing is recoverable through an explicit retry", async () => {
  const fixture = makeFixture({ maxProcessingAttempts: 1 });
  fixture.failShipmentSave();
  const failed = await fixture.service.ingestEvent(
    input(event("in_transit", "2026-02-01T10:00:00.000Z", {
      providerEventId: "recoverable",
    }))
  );

  assert.equal(failed.event.processingStatus, "failed");
  assert.equal(failed.receipt.outcome, "failed");
  const adminUserId = objectId("8");
  const retried = await fixture.service.retryFailedEvent(
    failed.event._id,
    adminUserId
  );
  assert.equal(retried.processingStatus, "accepted");
  assert.equal(fixture.shipment.tracking.status, "in_transit");
  assert.ok(
    fixture.receipts.some(
      (receipt) =>
        receipt.source === "manual" &&
        receipt.actor === adminUserId
    )
  );
});

test("tracking descriptions redact obvious contact details before persistence", async () => {
  const fixture = makeFixture();
  await fixture.service.ingestEvent(
    input(
      event("in_transit", "2026-02-01T10:00:00.000Z", {
        description: "Contact customer@example.test at +1 (555) 234-56789",
      })
    )
  );

  assert.equal(fixture.events[0].description.includes("customer@example.test"), false);
  assert.equal(fixture.events[0].description.includes("234-56789"), false);
});

test("polling events preserve legacy history and append canonical history", async () => {
  const fixture = makeFixture();
  const legacyHistory = structuredClone(fixture.shipment.tracking.events);
  await fixture.service.ingestEvents(
    input(null, { event: undefined }),
    [
      event("in_transit", "2026-02-01T10:00:00.000Z", {
        providerEventId: "poll-1",
      }),
      event("delivered", "2026-02-02T10:00:00.000Z", {
        providerEventId: "poll-2",
      }),
    ]
  );
  const history = await fixture.service.listEventsForShipment(
    fixture.shipment._id
  );

  assert.deepEqual(fixture.shipment.tracking.events, legacyHistory);
  assert.deepEqual(
    history.map((trackingEvent) => trackingEvent.status),
    ["in_transit", "delivered"]
  );
});
