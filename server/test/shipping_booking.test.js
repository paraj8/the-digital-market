const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  assertShipmentEligibility,
  summarizeShipmentProgress,
  createShipmentService,
} = require("../src/modules/shipping/shipment_service");
const { ShippingError } = require("../src/modules/shipping/shipping_errors");
const Shipment = require("../src/modules/shipping/shipment_model");
const {
  makeProviderShipmentReference,
  prepareShipmentPayload,
} = require("../src/modules/shipping/shipment_payload");
const {
  toDelhiveryShipmentWeightGrams,
} = require("../src/modules/shipping/providers/delhivery/delhivery_adapter");
const Order = require("../src/modules/orders/order_model");
const orderService = require("../src/modules/orders/order_service");
const adminOrderService = require("../src/modules/orders/admin/admin_order_service");
const adminMiddleware = require("../src/middleware/admin_middleware");

const objectId = (suffix) => suffix.padStart(24, "0");

const destination = {
  fullName: "Test Customer",
  phone: "5550100",
  addressLine1: "1 Test Road",
  addressLine2: "",
  landmark: "",
  city: "Test City",
  state: "Test State",
  country: "India",
  postalCode: "100001",
  addressType: "home",
};

const makeFixture = (warehouseCount = 1) => {
  const orderId = objectId("1");
  const quoteId = objectId("2");
  const reservationId = objectId("3");
  const productId = objectId("4");
  const warehouseEntries = Array.from({ length: warehouseCount }, (_, index) => {
    const warehouseId = objectId(String(index + 5));
    return {
      warehouseId,
      warehouseName: `Warehouse ${index + 1}`,
      warehouseCode: `WH-${index + 1}`,
      contactPerson: "Warehouse Contact",
      phone: "5550101",
      email: "",
      addressLine1: "10 Depot Road",
      addressLine2: "",
      city: "Origin City",
      state: "Origin State",
      postalCode: `20000${index}`,
      country: "India",
    };
  });
  const allocations = warehouseEntries.map((warehouse, index) => ({
    orderItemIndex: 0,
    productId,
    variantId: null,
    quantity: 1,
    warehouse,
    reservationWarehouseId: warehouse.warehouseId,
    packageNumber: index + 1,
  }));
  const quote = {
    _id: quoteId,
    status: "used",
    boundOrder: orderId,
    destination,
    quotedCourierCost: { amount: 65.98, currency: "INR" },
    allocations: allocations.map((allocation) => ({
      orderItemIndex: allocation.orderItemIndex,
      productId: allocation.productId,
      variantId: allocation.variantId,
      quantity: allocation.quantity,
      warehouse: {
        ...allocation.warehouse,
        quantity: allocation.quantity,
      },
    })),
    packagePlan: {
      packages: allocations.map((allocation) => ({
        packageNumber: allocation.packageNumber,
        orderItemIndex: 0,
        productId,
        variantId: null,
        warehouseId: allocation.reservationWarehouseId,
        quantity: 1,
        actualWeightKg: 1,
        volumetricWeightKg: 1,
        chargeableWeightKg: 1,
        lengthCm: 10,
        widthCm: 10,
        heightCm: 10,
        volumeCm3: 1000,
      })),
    },
  };
  const reservation = {
    _id: reservationId,
    order: orderId,
    status: "consumed",
    consumedAt: new Date("2026-01-01T00:00:00.000Z"),
    allocations: allocations.map((allocation) => ({
      orderItemIndex: 0,
      product: productId,
      variantId: null,
      warehouse: allocation.reservationWarehouseId,
      quantity: 1,
      warehouseSnapshot: {
        warehouseName: allocation.warehouse.warehouseName,
        warehouseCode: allocation.warehouse.warehouseCode,
        city: allocation.warehouse.city,
        state: allocation.warehouse.state,
        postalCode: allocation.warehouse.postalCode,
        country: allocation.warehouse.country,
      },
    })),
  };
  const order = {
    _id: orderId,
    user: objectId("9"),
    orderStatus: "confirmed",
    paymentMethod: "Razorpay",
    paymentStatus: "paid",
    paymentProvider: "Razorpay",
    paymentCaptureStatus: "captured",
    paymentCapturedAt: new Date("2026-01-01T00:00:00.000Z"),
    razorpayPaymentId: "pay_captured",
    inventoryStatus: "deducted",
    reservationRequired: true,
    customerShippingCharge: 0,
    shippingCharge: 0,
    inventoryReservation: reservationId,
    shippingQuote: quoteId,
    shippingDestination: destination,
    fulfilmentStatus: "ready",
    items: [
      {
        product: productId,
        variantId: null,
        quantity: warehouseCount,
        inventoryMode: "warehouse",
      },
    ],
  };
  const shipments = [];
  let nextShipmentNumber = 1;
  const repository = {
    async getOrder() {
      return order;
    },
    async getWarehouse(warehouseId) {
      const snapshot = warehouseEntries.find(
        (warehouse) => warehouse.warehouseId === String(warehouseId)
      );
      return snapshot
        ? {
            _id: snapshot.warehouseId,
            name: snapshot.warehouseName,
            code: snapshot.warehouseCode,
            city: snapshot.city,
            state: snapshot.state,
            postalCode: snapshot.postalCode,
            country: snapshot.country,
            isActive: true,
            delhiveryPickupLocationName: "Registered Pickup A",
            delhiveryPickupLocationVerifiedAt: new Date(
              "2026-01-01T00:00:00.000Z"
            ),
            delhiveryPickupLocationVerifiedBy: objectId("a"),
          }
        : null;
    },
    async getQuote() {
      return quote;
    },
    async getReservation() {
      return reservation;
    },
    async listShipments() {
      return shipments;
    },
    async findShipmentByKey(_orderId, shipmentKey) {
      return shipments.find((shipment) => shipment.shipmentKey === shipmentKey) || null;
    },
    async getShipment(shipmentId) {
      return shipments.find((shipment) => shipment._id === String(shipmentId)) || null;
    },
    async createShipment(document) {
      if (shipments.some((shipment) => shipment.shipmentKey === document.shipmentKey)) {
        const error = new Error("duplicate shipment key");
        error.code = 11000;
        throw error;
      }
      const shipment = {
        ...document,
        _id: objectId(String(nextShipmentNumber + 20)),
        createdAt: new Date(),
        updatedAt: new Date(),
        attempts: document.attempts.map((attempt) => ({ ...attempt })),
        tracking: { status: "unknown", lastFetchedAt: null, events: [] },
        label: { url: null, contentType: null, retrievedAt: null },
      };
      nextShipmentNumber += 1;
      shipments.push(shipment);
      return shipment;
    },
    async saveShipment(shipment) {
      shipment.updatedAt = new Date();
      return shipment;
    },
    async saveOrder(savedOrder) {
      Object.assign(order, savedOrder);
      return order;
    },
  };
  const trackingEventProcessor = {
    async ingestEvents({ shipmentId }, events) {
      const shipment = shipments.find((item) => item._id === String(shipmentId));
      for (const event of events) {
        const occurredAt = new Date(event.occurredAt);
        if (!Number.isFinite(occurredAt.getTime())) continue;
        if (
          shipment.tracking.status === "delivered" &&
          event.status !== "delivered"
        ) {
          continue;
        }
        if (
          shipment.tracking.lastEventAt &&
          occurredAt < shipment.tracking.lastEventAt
        ) {
          continue;
        }
        if (
          shipment.tracking.lastEventAt &&
          occurredAt.getTime() ===
            shipment.tracking.lastEventAt.getTime() &&
          event.status !== shipment.tracking.status &&
          event.status !== "delivered"
        ) {
          continue;
        }
        shipment.tracking.status = event.status;
        shipment.tracking.lastEventAt = occurredAt;
        if (
          [
            "picked_up",
            "in_transit",
            "out_for_delivery",
            "delivery_attempted",
            "delivered",
          ].includes(event.status) &&
          !shipment.tracking.handedOverAt
        ) {
          shipment.tracking.handedOverAt = occurredAt;
        }
      }
      Object.assign(
        order,
        summarizeShipmentProgress(
          shipments,
          quote.packagePlan.packages.length
        )
      );
    },
  };
  return {
    order,
    quote,
    reservation,
    shipments,
    repository,
    trackingEventProcessor,
  };
};

const makeProvider = (options = {}) => {
  const trackingStatuses = new Map();
  const state = {
    createCalls: 0,
    serviceabilityCalls: 0,
    rateCalls: 0,
    reconcileCalls: 0,
    cancelCalls: 0,
    nextReconciliation: { status: "unknown" },
    nextCancellationReconciliation: { status: "unknown" },
    cancellationResult: true,
    throwOnCreate: false,
    throwOnCancel: false,
    acceptThenTimeout: false,
    trackingStatuses,
  };
  const provider = {
    id: options.id || "carrier_a",
    getCapabilities: () => ({
      serviceability: true,
      rateEstimation: true,
      shipmentCreation: true,
      shipmentReconciliation: true,
      cancellationReconciliation: true,
      cancellation: true,
      labelRetrieval: true,
      tracking: true,
    }),
    async serviceability() {
      state.serviceabilityCalls += 1;
      return { serviceable: true };
    },
    async rateEstimate() {
      state.rateCalls += 1;
      return {
        estimatedCost: 125,
        currency: "INR",
        estimatedDeliveryDays: 3,
        historicalPerformance: null,
      };
    },
    async createShipment() {
      state.createCalls += 1;
      if (state.acceptThenTimeout) {
        state.nextReconciliation = {
          status: "found",
          shipmentReference: `ref-${state.createCalls}`,
          awb: `awb-${state.createCalls}`,
        };
        throw new ShippingError(
          "The courier request timed out.",
          504,
          "SHIPPING_PROVIDER_TIMEOUT"
        );
      }
      if (state.throwOnCreate) {
        throw new ShippingError(
          "secret-bearing courier response with customer data",
          504,
          "SHIPPING_PROVIDER_TIMEOUT"
        );
      }
      return {
        shipmentReference: `ref-${state.createCalls}`,
        awb: `awb-${state.createCalls}`,
        actualCourierCost: { amount: 130, currency: "INR" },
      };
    },
    async reconcileShipment(input) {
      state.reconcileCalls += 1;
      return input.reconciliationTarget === "cancellation"
        ? state.nextCancellationReconciliation
        : state.nextReconciliation;
    },
    async cancelShipment() {
      state.cancelCalls += 1;
      if (state.throwOnCancel) {
        throw new ShippingError(
          "The courier cancellation request timed out.",
          504,
          "SHIPPING_PROVIDER_TIMEOUT"
        );
      }
      return { cancelled: state.cancellationResult };
    },
    async retrieveLabel() {
      return {
        url: "https://labels.example.test/label.pdf",
        contentType: "application/pdf",
      };
    },
    async trackShipment(input) {
      const status =
        state.trackingStatuses.get(input.providerShipmentReference) ||
        "pre_transit";
      const statusTimes = {
        shipment_created: "2026-01-01T00:00:00.000Z",
        pickup_scheduled: "2026-01-01T01:00:00.000Z",
        pre_transit: "2026-01-01T02:00:00.000Z",
        picked_up: "2026-01-01T03:00:00.000Z",
        in_transit: "2026-01-01T04:00:00.000Z",
        out_for_delivery: "2026-01-01T05:00:00.000Z",
        delivery_attempted: "2026-01-01T06:00:00.000Z",
        exception: "2026-01-01T07:00:00.000Z",
        lost: "2026-01-01T08:00:00.000Z",
        delivered: "2026-01-01T09:00:00.000Z",
      };
      return {
        status,
        events: [
          {
            status,
            eventCode: status,
            providerEventId: `${input.providerShipmentReference}:${status}`,
            occurredAt: statusTimes[status],
          },
        ],
      };
    },
  };
  return { provider, state };
};

const makeService = (fixture, provider, extra = {}) =>
  createShipmentService({
    providers: [provider],
    repository: fixture.repository,
    transactionRunner: async (operation) => operation({}),
    configLoader: () => ({
      scoringWeights: { cost: 0.6, eta: 0.4, performance: 0 },
    }),
    now: () => new Date("2026-01-02T00:00:00.000Z"),
    trackingEventProcessor: fixture.trackingEventProcessor,
    ...extra,
  });

test("shipment eligibility requires captured payment and a consumed matching reservation", () => {
  const fixture = makeFixture();
  assert.doesNotThrow(() =>
    assertShipmentEligibility({
      order: fixture.order,
      quote: fixture.quote,
      reservation: fixture.reservation,
    })
  );
  assert.throws(
    () =>
      assertShipmentEligibility({
        order: { ...fixture.order, paymentCaptureStatus: "unknown" },
        quote: fixture.quote,
        reservation: fixture.reservation,
      }),
    { code: "SHIPMENT_PAYMENT_NOT_CAPTURED" }
  );
  assert.throws(
    () =>
      assertShipmentEligibility({
        order: fixture.order,
        quote: fixture.quote,
        reservation: { ...fixture.reservation, status: "active" },
      }),
    { code: "SHIPMENT_RESERVATION_NOT_CONSUMED" }
  );
  assert.throws(
    () =>
      assertShipmentEligibility({
        order: {
          ...fixture.order,
          shippingQuote: null,
          paymentCaptureStatus: "unknown",
        },
        quote: null,
        reservation: fixture.reservation,
      }),
    { code: "SHIPMENT_PAYMENT_NOT_CAPTURED" }
  );
});

test("shipment eligibility normalizes mixed ObjectId and string snapshot references", () => {
  const fixture = makeFixture();
  const objectIdReference = (value) => new mongoose.Types.ObjectId(value);
  const warehouseId = fixture.quote.allocations[0].warehouse.warehouseId;

  fixture.order.inventoryReservation = objectIdReference(
    fixture.reservation._id
  );
  fixture.order.shippingQuote = objectIdReference(fixture.quote._id);
  fixture.order.items[0].product = {
    _id: objectIdReference(fixture.order.items[0].product),
  };
  fixture.reservation.order = objectIdReference(fixture.order._id);
  fixture.reservation.allocations[0].product = {
    _id: objectIdReference(fixture.reservation.allocations[0].product),
  };
  fixture.reservation.allocations[0].warehouse = {
    _id: objectIdReference(warehouseId),
  };
  fixture.quote.boundOrder = objectIdReference(fixture.order._id);
  fixture.quote.allocations[0].productId = objectIdReference(
    fixture.quote.allocations[0].productId
  );
  fixture.quote.allocations[0].warehouse.warehouseId =
    objectIdReference(warehouseId);
  fixture.quote.packagePlan.packages[0].warehouseId =
    objectIdReference(warehouseId);

  assert.doesNotThrow(() =>
    assertShipmentEligibility({
      order: fixture.order,
      quote: fixture.quote,
      reservation: fixture.reservation,
    })
  );
});

test("shipment readiness and booking accept a captured order with non-zero shipping charges", async () => {
  const fixture = makeFixture();
  fixture.order.customerShippingCharge = 65.98;
  fixture.order.shippingCharge = 65.98;
  fixture.quote.customerShippingCharge = 65.98;
  const { provider, state } = makeProvider();
  const service = makeService(fixture, provider);

  const readiness = await service.getShipmentReadinessPreview(
    fixture.order._id
  );
  assert.equal(readiness.paymentReady, true);
  assert.equal(readiness.payloadReady, true);
  assert.deepEqual(readiness.diagnostics, []);
  assert.equal(readiness.inventoryReady, true);
  assert.equal(readiness.snapshotsReady, true);

  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  assert.equal(shipment.bookingState, "booked");
  assert.equal(state.createCalls, 1);
});

test("shipment progress stays partial until every required shipment reaches handover and delivery", () => {
  const shipments = [
    { bookingState: "booked", tracking: { status: "in_transit" } },
    { bookingState: "booked", tracking: { status: "pre_transit" } },
  ];
  assert.deepEqual(summarizeShipmentProgress(shipments, 2), {
    orderStatus: "processing",
    fulfilmentStatus: "partially_shipped",
  });
  shipments[1].tracking.status = "in_transit";
  assert.deepEqual(summarizeShipmentProgress(shipments, 2), {
    orderStatus: "shipped",
    fulfilmentStatus: "shipped",
  });
  shipments[0].tracking.status = "delivered";
  shipments[1].tracking.status = "delivered";
  assert.deepEqual(summarizeShipmentProgress(shipments, 2), {
    orderStatus: "delivered",
    fulfilmentStatus: "delivered",
  });
});

test("shipment generation is idempotent and preserves separate warehouse shipments", async () => {
  const fixture = makeFixture(2);
  const { provider, state } = makeProvider();
  const service = makeService(fixture, provider);
  const [first, duplicate] = await Promise.all([
    service.generateShipments(fixture.order._id, objectId("a")),
    service.generateShipments(fixture.order._id, objectId("a")),
  ]);
  assert.equal(first.length, 2);
  assert.equal(duplicate.length, 2);
  assert.equal(fixture.shipments.length, 2);
  assert.equal(state.createCalls, 2);
  assert.equal(
    new Set(fixture.shipments.map((shipment) => shipment.warehouse.warehouseId))
      .size,
    2
  );
  assert.equal(
    fixture.shipments.every((shipment) => shipment.bookingState === "booked"),
    true
  );
  assert.equal(
    fixture.shipments.every(
      (shipment) =>
        shipment.idempotencyKey.length === 64 &&
        shipment.providerOrderReference ===
          makeProviderShipmentReference(
            shipment.providerId,
            shipment.idempotencyKey
          )
    ),
    true
  );
  assert.equal(
    new Set(fixture.shipments.map((shipment) => shipment.providerOrderReference))
      .size,
    2
  );
  assert.equal(fixture.order.orderStatus, "processing");
  assert.equal(fixture.order.fulfilmentStatus, "booked");
});

test("provider shipment references are stable, provider-scoped, unique, and bounded", () => {
  const firstKey = "a".repeat(64);
  const secondKey = "b".repeat(64);
  const first = makeProviderShipmentReference("delhivery", firstKey);
  assert.equal(first, makeProviderShipmentReference("delhivery", firstKey));
  assert.notEqual(first, makeProviderShipmentReference("delhivery", secondKey));
  assert.notEqual(first, makeProviderShipmentReference("carrier_b", firstKey));
  assert.match(first, /^[A-Za-z0-9_-]+$/);
  assert.ok(first.length <= 50);
  assert.equal(first.length, 47);
  assert.throws(() => makeProviderShipmentReference("delhivery", "short"));
});

test("shipment payload preparation keeps kg/cm internally and maps validated snapshot contents", () => {
  const fixture = makeFixture();
  const warehouse = {
    _id: fixture.quote.allocations[0].warehouse.warehouseId,
    name: "Warehouse 1",
    code: "WH-1",
    city: "Origin City",
    state: "Origin State",
    postalCode: "200000",
    country: "India",
    isActive: true,
    delhiveryPickupLocationName: "  Main Pickup  ",
    delhiveryPickupLocationVerifiedAt: new Date(),
    delhiveryPickupLocationVerifiedBy: objectId("a"),
  };
  const prepared = prepareShipmentPayload({
    providerId: "delhivery",
    shipmentReference: makeProviderShipmentReference(
      "delhivery",
      "c".repeat(64)
    ),
    order: fixture.order,
    destination: fixture.quote.destination,
    group: {
      warehouseId: warehouse._id,
      warehouse: fixture.quote.allocations[0].warehouse,
      packages: fixture.quote.packagePlan.packages,
    },
    warehouse,
    reservation: fixture.reservation,
  });
  assert.equal(prepared.payloadReady, true);
  assert.equal(prepared.payload.paymentMode, "Prepaid");
  assert.equal(prepared.payload.dispatchWarehouse.pickupLocationName, "  Main Pickup  ");
  assert.equal(prepared.payload.packages[0].grossWeightKg, 1);
  assert.deepEqual(prepared.payload.packages[0].dimensionsCm, {
    length: 10,
    width: 10,
    height: 10,
  });
  assert.equal(prepared.payload.packages[0].quantity, 1);
  assert.equal(toDelhiveryShipmentWeightGrams(0.25), 250);
  assert.throws(() => toDelhiveryShipmentWeightGrams(0));
});

test("shipment readiness preview reports blockers without mutating orders or creating shipments", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  const service = createShipmentService({
    providers: [provider],
    repository: fixture.repository,
    transactionRunner: async (operation) => operation({}),
  });
  const before = {
    orderStatus: fixture.order.orderStatus,
    fulfilmentStatus: fixture.order.fulfilmentStatus,
    shipmentCount: fixture.shipments.length,
    reservationStatus: fixture.reservation.status,
  };
  const ready = await service.getShipmentReadinessPreview(fixture.order._id);
  assert.equal(ready.paymentReady, true);
  assert.equal(ready.inventoryReady, true);
  assert.equal(ready.addressReady, true);
  assert.equal(ready.warehouseReady, true);
  assert.equal(ready.packageMeasurementsReady, true);
  assert.equal(ready.payloadReady, true);
  assert.equal(ready.bookingEnabled, false);
  assert.equal(ready.groups[0].classification, "single_piece");
  assert.equal(ready.groups[0].warehouse.pickupLocationName, "Registered Pickup A");
  assert.deepEqual(ready.quotedCourierCost, {
    amount: 65.98,
    currency: "INR",
  });
  assert.deepEqual(
    {
      quantity: ready.groups[0].packages[0].quantity,
      actualWeightKg: ready.groups[0].packages[0].actualWeightKg,
      chargeableWeightKg: ready.groups[0].packages[0].chargeableWeightKg,
      dimensions: [
        ready.groups[0].packages[0].lengthCm,
        ready.groups[0].packages[0].widthCm,
        ready.groups[0].packages[0].heightCm,
      ],
    },
    {
      quantity: 1,
      actualWeightKg: 1,
      chargeableWeightKg: 1,
      dimensions: [10, 10, 10],
    }
  );
  assert.ok(ready.shipmentReference.length <= 50);
  assert.equal(state.createCalls, 0);
  const serializedPreview = JSON.stringify(ready);
  assert.equal(serializedPreview.includes(fixture.quote.destination.fullName), false);
  assert.equal(serializedPreview.includes(fixture.quote.destination.phone), false);

  fixture.repository.getWarehouse = async () => ({
    _id: fixture.quote.allocations[0].warehouse.warehouseId,
    name: "Warehouse 1",
    code: "WH-1",
    city: "Origin City",
    state: "Origin State",
    postalCode: "200000",
    country: "India",
    isActive: true,
    delhiveryPickupLocationName: null,
  });
  fixture.quote.destination.postalCode = "invalid";
  const blocked = await service.getShipmentReadinessPreview(fixture.order._id);
  assert.equal(blocked.addressReady, false);
  assert.equal(blocked.warehouseReady, false);
  assert.equal(blocked.groups[0].warehouse.pickupLocationStatus, "missing");
  assert.ok(blocked.blockers.length > 0);
  assert.deepEqual(
    {
      orderStatus: fixture.order.orderStatus,
      fulfilmentStatus: fixture.order.fulfilmentStatus,
      shipmentCount: fixture.shipments.length,
      reservationStatus: fixture.reservation.status,
    },
    before
  );
  assert.equal(state.createCalls, 0);
});

test("shipment readiness exposes sanitized reason codes for invalid reservations", async () => {
  const fixture = makeFixture();
  fixture.reservation.status = "active";
  fixture.reservation.consumedAt = null;
  const service = createShipmentService({
    providers: [makeProvider().provider],
    repository: fixture.repository,
    transactionRunner: async (operation) => operation({}),
  });

  const preview = await service.getShipmentReadinessPreview(
    fixture.order._id
  );
  assert.equal(preview.inventoryReady, false);
  assert.deepEqual(
    preview.diagnostics.find(
      (diagnostic) => diagnostic.code === "RESERVATION_NOT_CONSUMED"
    ),
    {
      code: "RESERVATION_NOT_CONSUMED",
      message: "The saved inventory reservation has not been consumed.",
      expected: "consumed",
      actual: "active",
    }
  );
  assert.equal(
    JSON.stringify(preview.diagnostics).includes(destination.fullName),
    false
  );
});

test("shipment readiness reports allocation count mismatches with expected and actual quantities", async () => {
  const fixture = makeFixture();
  fixture.reservation.allocations[0].quantity = 2;
  const service = createShipmentService({
    providers: [makeProvider().provider],
    repository: fixture.repository,
    transactionRunner: async (operation) => operation({}),
  });

  const preview = await service.getShipmentReadinessPreview(
    fixture.order._id
  );
  const diagnostic = preview.diagnostics.find(
    (entry) => entry.code === "WAREHOUSE_ALLOCATION_MISMATCH"
  );
  assert.deepEqual(diagnostic, {
    code: "WAREHOUSE_ALLOCATION_MISMATCH",
    message:
      "Consumed reservation allocations do not match quoted allocations.",
    expected: "1 allocation group(s), 1 unit(s)",
    actual: "1 allocation group(s), 2 unit(s)",
  });
  assert.equal(preview.inventoryReady, true);
  assert.equal(preview.snapshotsReady, false);
});

test("label retrieval rejects a booked shipment without an AWB before provider access", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  let labelCalls = 0;
  const originalRetrieveLabel = provider.retrieveLabel;
  provider.retrieveLabel = async (...args) => {
    labelCalls += 1;
    return originalRetrieveLabel(...args);
  };
  const service = makeService(fixture, provider);
  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  shipment.awb = null;
  const attemptsBefore = shipment.attempts.length;

  await assert.rejects(
    service.retrieveLabel(fixture.order._id, shipment._id),
    { code: "SHIPMENT_AWB_MISSING" }
  );
  assert.equal(labelCalls, 0);
  assert.equal(shipment.attempts.length, attemptsBefore);
  assert.equal(state.createCalls, 1);
});

test("saved labels are downloaded through the provider boundary without exposing the stored URL", async () => {
  const fixture = makeFixture();
  const { provider } = makeProvider();
  provider.id = "delhivery";
  let downloadedUrl;
  provider.downloadLabelDocument = async ({ url }) => {
    downloadedUrl = url;
    return {
      data: Buffer.from("%PDF-1.7\nmock document"),
      contentType: "application/pdf",
    };
  };
  const service = makeService(fixture, provider);
  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  await service.retrieveLabel(fixture.order._id, shipment._id, {
    pdfSize: "A4",
  });

  const document = await service.downloadLabelDocument(
    fixture.order._id,
    shipment._id
  );

  assert.equal(downloadedUrl, shipment.label.url);
  assert.equal(document.contentType, "application/pdf");
  assert.equal(document.fileName, `shipping-label-${shipment.awb}.pdf`);
  assert.equal(document.data.subarray(0, 5).toString("ascii"), "%PDF-");
});

test("shipment readiness splits same-warehouse parcels into independent bookings", async () => {
  const fixture = makeFixture();
  const warehouseAllocation = fixture.quote.allocations[0];
  warehouseAllocation.quantity = 2;
  warehouseAllocation.warehouse.quantity = 2;
  fixture.reservation.allocations[0].quantity = 2;
  fixture.order.items[0].quantity = 2;
  fixture.quote.packagePlan.packages.push({
    ...fixture.quote.packagePlan.packages[0],
    packageNumber: 2,
  });
  const service = createShipmentService({
    providers: [makeProvider().provider],
    repository: fixture.repository,
    transactionRunner: async (operation) => operation({}),
  });
  const preview = await service.getShipmentReadinessPreview(fixture.order._id);
  assert.equal(preview.packageCount, 2);
  assert.equal(preview.classification, "multiple_single_piece_shipments");
  assert.equal(preview.groups.length, 2);
  assert.ok(preview.groups.every((group) => group.packageCount === 1));
  assert.ok(
    preview.bookingBlockers.every(
      (blocker) => !blocker.includes("one package per warehouse shipment")
    )
  );
  assert.equal(preview.bookingEnabled, false);
});

test("unknown booking must reconcile to confirmed absence before retry", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  state.throwOnCreate = true;
  const service = makeService(fixture, provider);
  const [unknown] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  assert.equal(unknown.bookingState, "booking_unknown");
  assert.equal(unknown.attempts[0].status, "unknown");
  assert.equal(unknown.attempts[0].safeMessage, "Courier request timed out.");
  assert.doesNotMatch(
    unknown.attempts[0].safeMessage,
    /secret|customer data/i
  );
  await assert.rejects(
    service.retryShipment(fixture.order._id, unknown._id),
    { code: "SHIPMENT_RETRY_NOT_SAFE" }
  );

  state.nextReconciliation = { status: "not_found" };
  const reconciled = await service.reconcileShipment(
    fixture.order._id,
    unknown._id
  );
  assert.equal(reconciled.bookingState, "booking_failed");
  assert.equal(reconciled.attempts.at(-1).retryable, true);

  state.throwOnCreate = false;
  const retried = await service.retryShipment(
    fixture.order._id,
    unknown._id
  );
  assert.equal(retried.bookingState, "booked");
  assert.equal(state.createCalls, 2);
  assert.equal(state.reconcileCalls, 1);
});

test("timeout after remote booking reconciles to the existing shipment without a retry", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  state.acceptThenTimeout = true;
  const service = makeService(fixture, provider);
  const [unknown] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  assert.equal(unknown.bookingState, "booking_unknown");

  const reconciled = await service.reconcileShipment(
    fixture.order._id,
    unknown._id
  );
  assert.equal(reconciled.bookingState, "booked");
  assert.equal(reconciled.providerShipmentReference, "ref-1");
  assert.equal(reconciled.awb, "awb-1");
  await assert.rejects(
    service.retryShipment(fixture.order._id, unknown._id),
    { code: "SHIPMENT_RETRY_NOT_SAFE" }
  );
  assert.equal(state.createCalls, 1);
});

test("reconciliation that remains ambiguous never enables retry", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  state.throwOnCreate = true;
  const service = makeService(fixture, provider);
  const [unknown] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  const unresolved = await service.reconcileShipment(
    fixture.order._id,
    unknown._id
  );
  assert.equal(unresolved.bookingState, "booking_unknown");
  await assert.rejects(
    service.retryShipment(fixture.order._id, unknown._id),
    { code: "SHIPMENT_RETRY_NOT_SAFE" }
  );
  assert.equal(state.createCalls, 1);
});

test("reconciliation cannot race an in-progress booking call", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  state.throwOnCreate = true;
  const service = makeService(fixture, provider);
  const [unknown] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  unknown.attempts[unknown.attempts.length - 1].status = "started";
  unknown.attempts[unknown.attempts.length - 1].requestedAt = new Date(
    "2026-01-02T00:00:00.000Z"
  );
  await assert.rejects(
    service.reconcileShipment(fixture.order._id, unknown._id),
    { code: "SHIPMENT_OPERATION_IN_PROGRESS" }
  );
  assert.equal(state.reconcileCalls, 0);
});

test("order and quote assumptions are rechecked before persisting a booking attempt", async () => {
  const fixture = makeFixture();
  const { provider } = makeProvider();
  const originalServiceability = provider.serviceability;
  provider.serviceability = async (...args) => {
    fixture.quote.packagePlan.packages[0].lengthCm = 11;
    return originalServiceability(...args);
  };
  const service = makeService(fixture, provider);
  await assert.rejects(
    service.generateShipments(fixture.order._id, objectId("a")),
    { code: "SHIPMENT_INPUT_CHANGED" }
  );
  assert.equal(fixture.shipments.length, 0);
});

test("admin courier override requires and records an audit reason", async () => {
  const fixture = makeFixture();
  const { provider } = makeProvider();
  const service = makeService(fixture, provider);
  await assert.rejects(
    service.generateShipments(fixture.order._id, objectId("a"), {
      providerId: provider.id,
      reason: "short",
    }),
    { code: "SHIPMENT_OVERRIDE_INVALID" }
  );
  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a"),
    { providerId: provider.id, reason: "Use the preferred local courier" }
  );
  assert.equal(shipment.selection.mode, "admin_override");
  assert.equal(
    shipment.selection.override.adminUserId,
    objectId("a")
  );
  assert.equal(
    shipment.selection.override.reason,
    "Use the preferred local courier"
  );
});

test("supported courier cancellation is recorded without reopening order cancellation", async () => {
  const fixture = makeFixture();
  const { provider } = makeProvider();
  const service = makeService(fixture, provider);
  const [booked] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  const cancelled = await service.cancelShipment(
    fixture.order._id,
    booked._id
  );
  assert.equal(cancelled.bookingState, "cancelled");
  assert.equal(cancelled.attempts.at(-1).operation, "cancel");
  assert.equal(cancelled.attempts.at(-1).status, "succeeded");
  assert.equal(fixture.order.orderStatus, "processing");
  assert.equal(fixture.order.fulfilmentStatus, "shipment_cancelled");
});

test("delivered shipments cannot be cancelled", async () => {
  const deliveredFixture = makeFixture();
  const deliveredProvider = makeProvider();
  const deliveredService = makeService(
    deliveredFixture,
    deliveredProvider.provider
  );
  const [deliveredShipment] = await deliveredService.generateShipments(
    deliveredFixture.order._id,
    objectId("a")
  );
  deliveredShipment.tracking.status = "delivered";
  await assert.rejects(
    deliveredService.cancelShipment(
      deliveredFixture.order._id,
      deliveredShipment._id
    ),
    { code: "SHIPMENT_ALREADY_DELIVERED" }
  );
  assert.equal(deliveredProvider.state.cancelCalls, 0);
});

test("courier handover and terminal tracking states require return review, not cancellation", async () => {
  for (const status of [
    "picked_up",
    "in_transit",
    "out_for_delivery",
    "delivery_attempted",
    "exception",
    "lost",
  ]) {
    const fixture = makeFixture();
    const { provider, state } = makeProvider();
    const service = makeService(fixture, provider);
    const [shipment] = await service.generateShipments(
      fixture.order._id,
      objectId("a")
    );
    shipment.tracking.status = status;
    await assert.rejects(
      service.cancelShipment(fixture.order._id, shipment._id),
      { code: "SHIPMENT_RTO_REQUIRES_REVIEW" }
    );
    assert.equal(shipment.bookingState, "booked");
    assert.equal(shipment.tracking.status, status);
    assert.equal(state.cancelCalls, 0);
  }
});

test("one handed-over package does not mutate sibling shipments or order payment and inventory", async () => {
  const fixture = makeFixture(2);
  const { provider, state } = makeProvider();
  const service = makeService(fixture, provider);
  const shipments = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  assert.equal(shipments.length, 2);
  shipments[0].tracking.status = "in_transit";

  await assert.rejects(
    service.cancelShipment(fixture.order._id, shipments[0]._id),
    { code: "SHIPMENT_RTO_REQUIRES_REVIEW" }
  );
  assert.equal(shipments[0].bookingState, "booked");
  assert.equal(shipments[1].bookingState, "booked");
  assert.equal(fixture.order.paymentStatus, "paid");
  assert.equal(fixture.order.inventoryStatus, "deducted");
  assert.equal(state.cancelCalls, 0);
});

test("failed shipments cannot be cancelled", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  const service = makeService(fixture, provider);
  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  shipment.bookingState = "booking_failed";
  await assert.rejects(
    service.cancelShipment(fixture.order._id, shipment._id),
    { code: "SHIPMENT_NOT_BOOKED" }
  );
  assert.equal(state.cancelCalls, 0);
});

test("ambiguous cancellation is reconciled without repeating the cancellation request", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  state.throwOnCancel = true;
  const service = makeService(fixture, provider);
  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  const unknown = await service.cancelShipment(
    fixture.order._id,
    shipment._id
  );
  assert.equal(unknown.bookingState, "cancellation_unknown");
  assert.equal(unknown.attempts.at(-1).result, "unknown");
  assert.equal(state.cancelCalls, 1);

  state.nextCancellationReconciliation = { status: "active" };
  const active = await service.reconcileShipment(
    fixture.order._id,
    shipment._id
  );
  assert.equal(active.bookingState, "booked");
  assert.equal(active.attempts.at(-1).reconciliationTarget, "cancellation");
  assert.equal(active.attempts.at(-1).result, "shipment_active");
  assert.equal(state.cancelCalls, 1);

  await service.cancelShipment(fixture.order._id, shipment._id);
  assert.equal(state.cancelCalls, 2);
});

test("explicit cancellation rejection is recorded separately from an unknown outcome", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  state.cancellationResult = false;
  const service = makeService(fixture, provider);
  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );

  await assert.rejects(
    service.cancelShipment(fixture.order._id, shipment._id),
    { code: "SHIPMENT_CANCELLATION_REJECTED" }
  );
  assert.equal(shipment.bookingState, "booked");
  assert.equal(shipment.attempts.at(-1).status, "failed");
  assert.equal(shipment.attempts.at(-1).result, "cancellation_rejected");
  assert.equal(shipment.attempts.at(-1).retryable, false);
  assert.equal(fixture.order.orderStatus, "processing");
  assert.equal(fixture.order.paymentStatus, "paid");
  assert.equal(fixture.order.inventoryStatus, "deducted");
  assert.equal(state.cancelCalls, 1);
});

test("cancellation confirmation racing with courier handover remains unknown for manual review", async () => {
  const fixture = makeFixture();
  const { provider } = makeProvider();
  const service = makeService(fixture, provider);
  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  let resolveCancellation;
  let markCancellationStarted;
  const cancellationStarted = new Promise((resolve) => {
    markCancellationStarted = resolve;
  });
  provider.cancelShipment = () =>
    new Promise((resolve) => {
      resolveCancellation = resolve;
      markCancellationStarted();
    });

  const cancellation = service.cancelShipment(
    fixture.order._id,
    shipment._id
  );
  await cancellationStarted;
  shipment.tracking.status = "in_transit";
  resolveCancellation({ cancelled: true });
  await cancellation;

  assert.equal(shipment.bookingState, "cancellation_unknown");
  assert.equal(shipment.attempts.at(-1).status, "unknown");
  assert.equal(shipment.attempts.at(-1).result, "cancellation_conflict");
  assert.equal(shipment.attempts.at(-1).errorCode, "SHIPMENT_RTO_REQUIRES_REVIEW");
  assert.equal(fixture.order.paymentStatus, "paid");
  assert.equal(fixture.order.inventoryStatus, "deducted");
});

test("cancellation reconciliation records confirmed cancellation and remains unknown when ambiguous", async () => {
  for (const result of [
    { status: "cancelled", expectedState: "cancelled", expectedResult: "cancellation_confirmed" },
    { status: "unknown", expectedState: "cancellation_unknown", expectedResult: "unknown" },
  ]) {
    const fixture = makeFixture();
    const { provider, state } = makeProvider();
    state.throwOnCancel = true;
    const service = makeService(fixture, provider);
    const [shipment] = await service.generateShipments(
      fixture.order._id,
      objectId("a")
    );
    await service.cancelShipment(fixture.order._id, shipment._id);
    state.nextCancellationReconciliation = { status: result.status };
    const reconciled = await service.reconcileShipment(
      fixture.order._id,
      shipment._id
    );
    assert.equal(reconciled.bookingState, result.expectedState);
    assert.equal(reconciled.attempts.at(-1).result, result.expectedResult);
    assert.equal(state.cancelCalls, 1);
  }
});

test("booked shipments can be manually reconciled for external cancellation without refund or inventory changes", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  const service = makeService(fixture, provider);
  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  state.nextCancellationReconciliation = { status: "cancelled" };

  const reconciled = await service.reconcileShipment(
    fixture.order._id,
    shipment._id
  );

  assert.equal(state.reconcileCalls, 1);
  assert.equal(reconciled.bookingState, "cancelled");
  assert.equal(fixture.order.paymentStatus, "paid");
  assert.equal(fixture.order.inventoryStatus, "deducted");
});

test("cancellation reconciliation does not interpret progressed shipments as canceled or active", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  const service = makeService(fixture, provider);
  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  shipment.bookingState = "cancellation_unknown";
  shipment.tracking.status = "in_transit";

  await assert.rejects(
    service.reconcileShipment(fixture.order._id, shipment._id),
    { code: "SHIPMENT_RTO_REQUIRES_REVIEW" }
  );
  assert.equal(state.reconcileCalls, 0);
  assert.equal(shipment.bookingState, "cancellation_unknown");
});

test("cancellation waits for an active tracking refresh and preserves its delivery update", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  const service = makeService(fixture, provider);
  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  let resolveTracking;
  let markTrackingStarted;
  const trackingStarted = new Promise((resolve) => {
    markTrackingStarted = resolve;
  });
  provider.trackShipment = () =>
    new Promise((resolve) => {
      resolveTracking = resolve;
      markTrackingStarted();
    });
  const trackingPromise = service.refreshTracking(
    fixture.order._id,
    shipment._id
  );
  await trackingStarted;
  await assert.rejects(
    service.cancelShipment(fixture.order._id, shipment._id),
    { code: "SHIPMENT_OPERATION_IN_PROGRESS" }
  );
  resolveTracking({
    status: "delivered",
    events: [
      {
        status: "delivered",
        eventCode: "delivered",
        occurredAt: "2026-01-01T10:00:00.000Z",
      },
    ],
  });
  await trackingPromise;
  assert.equal(shipment.tracking.status, "delivered");
  assert.equal(state.cancelCalls, 0);
});

test("partial shipment tracking does not mark the order delivered early", async () => {
  const fixture = makeFixture(2);
  const { provider, state } = makeProvider();
  const service = makeService(fixture, provider);
  const shipments = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  state.trackingStatuses.set(
    shipments[0].providerShipmentReference,
    "in_transit"
  );
  state.trackingStatuses.set(
    shipments[1].providerShipmentReference,
    "pre_transit"
  );
  await service.refreshTracking(fixture.order._id, shipments[0]._id);
  assert.equal(fixture.order.orderStatus, "processing");
  assert.equal(fixture.order.fulfilmentStatus, "partially_shipped");

  state.trackingStatuses.set(
    shipments[1].providerShipmentReference,
    "in_transit"
  );
  await service.refreshTracking(fixture.order._id, shipments[1]._id);
  assert.equal(fixture.order.orderStatus, "shipped");

  state.trackingStatuses.set(
    shipments[0].providerShipmentReference,
    "delivered"
  );
  await service.refreshTracking(fixture.order._id, shipments[0]._id);
  assert.equal(fixture.order.orderStatus, "shipped");

  state.trackingStatuses.set(
    shipments[1].providerShipmentReference,
    "delivered"
  );
  await service.refreshTracking(fixture.order._id, shipments[1]._id);
  assert.equal(fixture.order.orderStatus, "delivered");
  assert.equal(fixture.order.fulfilmentStatus, "delivered");
});

test("tracking refresh preserves previously stored legacy history", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider();
  const service = makeService(fixture, provider);
  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  const legacyEvent = {
    status: "shipment_created",
    occurredAt: "2025-12-31T10:00:00.000Z",
    description: "Existing legacy scan",
  };
  shipment.tracking.events.push(legacyEvent);
  state.trackingStatuses.set(
    shipment.providerShipmentReference,
    "in_transit"
  );

  await service.refreshTracking(fixture.order._id, shipment._id);
  state.trackingStatuses.set(
    shipment.providerShipmentReference,
    "delivered"
  );
  await service.refreshTracking(fixture.order._id, shipment._id);

  assert.deepEqual(shipment.tracking.events, [legacyEvent]);
  assert.equal(shipment.tracking.status, "delivered");
});

test("shipment schema validates snapshots and has per-order idempotency indexes", async () => {
  const indexes = Shipment.schema.indexes();
  assert.ok(
    indexes.some(
      ([index, options]) =>
        index.order === 1 &&
        index.shipmentKey === 1 &&
        options.unique === true
    )
  );
  assert.ok(
    indexes.some(
      ([index, options]) => index.idempotencyKey === 1 && options.unique === true
    )
  );
  assert.ok(
    indexes.some(
      ([index]) => index.bookingState === 1 && index.updatedAt === 1
    )
  );
  const fixture = makeFixture();
  const warehouse = fixture.quote.allocations[0].warehouse;
  const shipment = new Shipment({
    order: fixture.order._id,
    quote: fixture.quote._id,
    customer: fixture.order.user,
    shipmentKey: "a".repeat(64),
    providerId: "carrier_a",
    warehouse,
    destination: fixture.quote.destination,
    packages: fixture.quote.packagePlan.packages,
    paymentMode: "prepaid",
    quotedCourierCost: { amount: 125, currency: "INR" },
    idempotencyKey: "a".repeat(64),
    bookingState: "booking_unknown",
    attempts: [
      {
        operation: "book",
        status: "started",
        requestedAt: new Date(),
        idempotencyKey: "a".repeat(64),
      },
    ],
    selection: {
      mode: "automatic",
      reason: "Lowest eligible courier cost.",
    },
  });
  await shipment.validate();
  assert.equal(shipment.providerOrderReference, null);
});

test("admin status changes cannot directly set fulfilment states", async () => {
  const originalFindById = Order.findById;
  const order = {
    orderStatus: "confirmed",
    reservationRequired: true,
    inventoryStatus: "deducted",
  };
  try {
    Order.findById = async () => order;
    await assert.rejects(
      adminOrderService.updateOrderStatus(objectId("1"), "shipped"),
      { statusCode: 409, code: "ORDER_STATUS_REQUIRES_FULFILMENT_ACTION" }
    );
    await assert.rejects(
      adminOrderService.updateOrderStatus(objectId("1"), "delivered"),
      { statusCode: 409, code: "ORDER_STATUS_REQUIRES_FULFILMENT_ACTION" }
    );
  } finally {
    Order.findById = originalFindById;
  }
});

test("order cancellation is rejected after a booking attempt is persisted", async () => {
  const originalStartSession = mongoose.startSession;
  const originalFindById = Order.findById;
  const originalShipmentExists = Shipment.exists;
  const order = {
    _id: objectId("1"),
    orderStatus: "confirmed",
    inventoryStatus: "not_deducted",
    reservationRequired: false,
    paymentStatus: "pending",
    async save() {},
  };
  mongoose.startSession = async () => ({
    async withTransaction(operation) {
      return operation(this);
    },
    async endSession() {},
  });
  Order.findById = () => ({
    session: async () => order,
  });
  Shipment.exists = () => ({
    session: async () => ({ _id: objectId("b") }),
  });
  try {
    await assert.rejects(
      orderService.cancelOrder(order._id),
      { code: "ORDER_SHIPMENT_ALREADY_STARTED", statusCode: 409 }
    );
    assert.equal(order.orderStatus, "confirmed");
  } finally {
    mongoose.startSession = originalStartSession;
    Order.findById = originalFindById;
    Shipment.exists = originalShipmentExists;
  }
});

test("shipment admin authorization remains admin-only", () => {
  const runMiddleware = (role) => {
    let statusCode = null;
    let nextCalled = false;
    const response = {
      status(value) {
        statusCode = value;
        return this;
      },
      json() {
        return this;
      },
    };
    adminMiddleware(
      { user: { role } },
      response,
      () => {
        nextCalled = true;
      }
    );
    return { statusCode, nextCalled };
  };
  assert.deepEqual(runMiddleware("admin"), {
    statusCode: null,
    nextCalled: true,
  });
  assert.deepEqual(runMiddleware("staff"), {
    statusCode: 403,
    nextCalled: false,
  });
});

test("courier capability diagnostics expose supported flags without provider settings", () => {
  const service = createShipmentService({
    providers: [
      {
        id: "delhivery",
        getCapabilities: () => ({
          serviceability: true,
          rateEstimation: true,
          shipmentCreation: false,
          shipmentReconciliation: false,
          cancellationReconciliation: false,
          cancellation: false,
          labelRetrieval: false,
          tracking: false,
          trackingWebhookVerification: false,
          configurationStatus: "verified_contract_configured",
          apiToken: "must-not-be-returned",
        }),
      },
    ],
  });

  assert.deepEqual(service.getProviderCapabilities(), [
    {
      providerId: "delhivery",
      configurationStatus: "verified_contract_configured",
      manualTestingEnabled: false,
      operationStatuses: {},
      serviceability: true,
      rateEstimation: true,
      expectedTat: false,
      shipmentBooking: false,
      bookingReconciliation: false,
      cancellationReconciliation: false,
      labelGeneration: false,
      shipmentCancellation: false,
      trackingRefresh: false,
      webhooks: false,
      pickupScheduling: false,
    },
  ]);
});
