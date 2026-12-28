const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createTrackingQueryService,
} = require("../src/modules/shipping/tracking_query_service");

const userId = "000000000000000000000001";
const otherUserId = "000000000000000000000002";
const orderId = "000000000000000000000003";
const shipmentId = "000000000000000000000004";

const query = (value) => ({
  select() {
    return this;
  },
  sort() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
});

const makeService = ({ order, shipments, events }) =>
  createTrackingQueryService({
    orderModel: {
      findOne(filter) {
        return query(
          filter.user === userId && filter._id === orderId ? order : null
        );
      },
    },
    shipmentModel: {
      find() {
        return query(shipments);
      },
    },
    eventModel: {
      find(filter) {
        return query(
          events.filter((event) => {
            const shipmentMatch =
              filter.shipment?.$in
                ? filter.shipment.$in.some(
                    (shipmentId) => event.shipment === shipmentId
                  )
                : event.shipment === filter.shipment;
            return shipmentMatch && event.processingStatus === "accepted";
          })
        );
      },
    },
  });

test("customer tracking is owner-scoped and does not expose another customer's order", async () => {
  const service = makeService({
    order: { _id: orderId, orderStatus: "processing" },
    shipments: [],
    events: [],
  });

  await assert.rejects(
    service.getCustomerOrderTracking(otherUserId, orderId),
    { code: "ORDER_NOT_FOUND" }
  );
});

test("legacy orders without shipments return an empty tracking timeline", async () => {
  const service = makeService({
    order: {
      _id: orderId,
      orderStatus: "confirmed",
      fulfilmentStatus: "not_started",
    },
    shipments: [],
    events: [],
  });
  const result = await service.getCustomerOrderTracking(userId, orderId);

  assert.equal(result.orderStatus, "confirmed");
  assert.deepEqual(result.shipments, []);
});

test("tracking timeline query batches canonical events for 1, 5, and 10 shipments", async () => {
  for (const shipmentCount of [1, 5, 10]) {
    let eventQueryCount = 0;
    const shipments = Array.from({ length: shipmentCount }, (_, index) => ({
      _id: `shipment-${index}`,
      providerId: "mock-carrier",
      awb: `AWB-${index}`,
      bookingState: "booked",
      tracking: { status: "unknown", events: [] },
    }));
    const service = createTrackingQueryService({
      orderModel: {
        findOne() {
          return query({ _id: orderId, orderStatus: "processing" });
        },
      },
      shipmentModel: {
        find() {
          return query(shipments);
        },
      },
      eventModel: {
        find(filter) {
          eventQueryCount += 1;
          assert.ok(Array.isArray(filter.shipment.$in));
          assert.equal(
            filter.shipment.$in.length,
            shipmentCount
          );
          return query([]);
        },
      },
    });
    await service.getCustomerOrderTracking(userId, orderId);
    assert.equal(eventQueryCount, 1);
  }
});

test("multiple shipment timelines preserve partial fulfilment and suppress unprocessed events", async () => {
  const shipments = [
    {
      _id: shipmentId,
      providerId: "mock-carrier",
      awb: "AWB-1",
      bookingState: "booked",
      tracking: {
        status: "in_transit",
        lastFetchedAt: new Date("2026-02-01T11:00:00.000Z"),
        events: [
          {
            status: "in_transit",
            occurredAt: new Date("2026-02-01T10:00:00.000Z"),
            description: "legacy scan",
          },
        ],
      },
    },
    {
      _id: "000000000000000000000005",
      providerId: "mock-carrier",
      awb: "AWB-2",
      bookingState: "booking_unknown",
      tracking: { status: "unknown", events: [] },
    },
  ];
  const service = makeService({
    order: {
      _id: orderId,
      orderStatus: "processing",
      fulfilmentStatus: "partially_shipped",
    },
    shipments,
    events: [
      {
        shipment: shipmentId,
        status: "in_transit",
        eventCode: "in_transit",
        occurredAt: new Date("2026-02-01T10:00:00.000Z"),
        description: "legacy scan",
        processingStatus: "accepted",
      },
      {
        shipment: shipmentId,
        status: "delivered",
        eventCode: "delivered",
        occurredAt: new Date("2026-02-02T10:00:00.000Z"),
        description: "not yet accepted",
        processingStatus: "pending",
      },
    ],
  });
  const result = await service.getCustomerOrderTracking(userId, orderId);

  assert.equal(result.fulfilmentStatus, "partially_shipped");
  assert.equal(result.shipments.length, 2);
  assert.equal(result.shipments[0].events.length, 1);
  assert.equal(
    result.shipments[0].lastFetchedAt.toISOString(),
    "2026-02-01T11:00:00.000Z"
  );
  assert.equal(result.shipments[0].events[0].description, "legacy scan");
  assert.equal(result.shipments[1].bookingState, "booking_unknown");
});
