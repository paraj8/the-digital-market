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
const ShippingQuote = require("../src/modules/shipping/shipping_quote_model");
const InventoryReservation = require(
  "../src/modules/inventory/inventory_reservation_model"
);
const {
  makeProviderShipmentReference,
  prepareShipmentPayload,
} = require("../src/modules/shipping/shipment_payload");
const {
  toDelhiveryShipmentWeightGrams,
  createDelhiveryAdapter,
  createDefaultExpressContract,
} = require("../src/modules/shipping/providers/delhivery/delhivery_adapter");
const delhiveryMapper = require(
  "../src/modules/shipping/providers/delhivery/delhivery_mapper"
);
const capturedRateResponses = require(
  "./fixtures/delhivery_rate_responses.json"
);
const Order = require("../src/modules/orders/order_model");
const orderService = require("../src/modules/orders/order_service");
const adminOrderService = require("../src/modules/orders/admin/admin_order_service");
const adminMiddleware = require("../src/middleware/admin_middleware");
const {
  applyPickupLocationVerification,
} = require("../src/modules/warehouses/warehouse_service");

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
  const warehouseRecords = new Map(
    warehouseEntries.map((snapshot) => [
      snapshot.warehouseId,
      {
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
        delhiveryPickupLocationReviewRequiredAt: null,
        delhiveryPickupLocationReviewReason: null,
      },
    ])
  );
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
    destination: { ...destination },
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
    shippingDestination: { ...destination },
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
      const warehouse = warehouseRecords.get(String(warehouseId));
      return warehouse ? { ...warehouse } : null;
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
    async saveWarehouse(warehouse) {
      warehouseRecords.set(String(warehouse._id), { ...warehouse });
      return warehouse;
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
    rateRequests: [],
    reconcileCalls: 0,
    cancelCalls: 0,
    nextReconciliation: { status: "unknown" },
    nextCancellationReconciliation: { status: "unknown" },
    cancellationResult: true,
    throwOnCreate: false,
    throwOnCancel: false,
    acceptThenTimeout: false,
    nextCreateResponse: null,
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
    async rateEstimate(input) {
      state.rateCalls += 1;
      state.rateRequests.push(input);
      if (typeof options.rateEstimate === "function") {
        return options.rateEstimate(input, state.rateCalls);
      }
      return {
        estimatedCost: 125,
        currency: "INR",
        estimatedDeliveryDays: 3,
        historicalPerformance: null,
      };
    },
    async createShipment() {
      state.createCalls += 1;
      if (state.nextCreateResponse) {
        const response = state.nextCreateResponse;
        state.nextCreateResponse = null;
        return response;
      }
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
      volumetricDivisorCm3PerKg: 5000,
    }),
    now: () => new Date("2026-01-02T00:00:00.000Z"),
    trackingEventProcessor: fixture.trackingEventProcessor,
    ...extra,
  });

test("equivalent split quote allocations reconcile with one consumed reservation allocation", () => {
  const fixture = makeFixture();
  fixture.order.items[0].quantity = 2;
  const warehouse = fixture.quote.allocations[0].warehouse;
  fixture.quote.allocations = [
    {
      ...fixture.quote.allocations[0],
      warehouse: { ...warehouse, quantity: 1 },
      quantity: 1,
    },
    {
      ...fixture.quote.allocations[0],
      orderItemIndex: fixture.order.items[0].orderItemIndex ?? 0,
      warehouse: { ...warehouse, quantity: 1 },
      quantity: 1,
    },
  ];
  fixture.reservation.allocations = [
    {
      ...fixture.reservation.allocations[0],
      quantity: 2,
    },
  ];
  fixture.quote.packagePlan.packages = [
    {
      ...fixture.quote.packagePlan.packages[0],
      warehouseId: fixture.reservation.allocations[0].warehouse,
      quantity: 2,
      contents: [
        {
          orderItemIndex: 0,
          productId: fixture.quote.allocations[0].productId,
          variantId: null,
          quantity: 2,
        },
      ],
    },
  ];

  assert.doesNotThrow(() =>
    assertShipmentEligibility({
      order: fixture.order,
      quote: fixture.quote,
      reservation: fixture.reservation,
    })
  );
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

test("shipment eligibility compares hydrated reservation warehouse snapshots", () => {
  const fixture = makeFixture();
  const quote = ShippingQuote.hydrate(fixture.quote);
  const reservation = InventoryReservation.hydrate(fixture.reservation);

  assert.doesNotThrow(() =>
    assertShipmentEligibility({
      order: fixture.order,
      quote,
      reservation,
    })
  );

  reservation.allocations[0].warehouseSnapshot.warehouseCode = "OTHER";
  assert.throws(
    () =>
      assertShipmentEligibility({
        order: fixture.order,
        quote,
        reservation,
      }),
    { code: "SHIPMENT_WAREHOUSE_SNAPSHOT_MISMATCH" }
  );
});

test("shipment eligibility reconciles reordered multi-product warehouse allocations with mixed identifier types", () => {
  const fixture = makeFixture(2);
  const secondProduct = objectId("c");
  fixture.order.items[0].quantity = 1;
  fixture.order.items.push({
    product: secondProduct,
    variantId: null,
    quantity: 1,
    inventoryMode: "warehouse",
  });
  fixture.quote.allocations[1].orderItemIndex = 1;
  fixture.quote.allocations[1].productId = secondProduct;
  fixture.reservation.allocations[1].orderItemIndex = 1;
  fixture.reservation.allocations[1].product = secondProduct;
  fixture.quote.packagePlan.packages[1].orderItemIndex = 1;
  fixture.quote.packagePlan.packages[1].productId = secondProduct;
  fixture.quote.allocations.reverse();
  fixture.reservation.allocations.reverse();
  delete fixture.quote.allocations[0].variantId;
  fixture.reservation.allocations[0].variantId = null;
  fixture.quote.allocations[0].productId = new mongoose.Types.ObjectId(
    fixture.quote.allocations[0].productId
  );
  fixture.reservation.allocations[0].product = String(
    fixture.reservation.allocations[0].product
  );
  fixture.quote.allocations[0].warehouse.warehouseId =
    new mongoose.Types.ObjectId(
      fixture.quote.allocations[0].warehouse.warehouseId
    );
  fixture.reservation.allocations[0].warehouse = String(
    fixture.reservation.allocations[0].warehouse
  );

  assert.doesNotThrow(() =>
    assertShipmentEligibility({
      order: fixture.order,
      quote: fixture.quote,
      reservation: fixture.reservation,
    })
  );

  fixture.reservation.allocations[0].quantity += 1;
  assert.throws(
    () =>
      assertShipmentEligibility({
        order: fixture.order,
        quote: fixture.quote,
        reservation: fixture.reservation,
      }),
    { code: "SHIPMENT_ALLOCATION_MISMATCH" }
  );
});

test("shipment readiness reconciles hydrated snapshots whose cart item indexes drifted", async () => {
  const fixture = makeFixture();
  const secondProduct = objectId("c");
  fixture.order.items[0].quantity = 1;
  fixture.order.items[0].title = "First product";
  fixture.order.items.push({
    product: secondProduct,
    variantId: null,
    quantity: 1,
    inventoryMode: "warehouse",
    title: "Second product",
  });
  fixture.quote.allocations.push({
    ...fixture.quote.allocations[0],
    orderItemIndex: 1,
    productId: secondProduct,
    warehouse: { ...fixture.quote.allocations[0].warehouse },
  });
  fixture.reservation.allocations.push({
    ...fixture.reservation.allocations[0],
    orderItemIndex: 1,
    product: secondProduct,
    warehouseSnapshot: {
      ...fixture.reservation.allocations[0].warehouseSnapshot,
    },
  });
  fixture.quote.packagePlan.packages.push({
    ...fixture.quote.packagePlan.packages[0],
    packageNumber: 2,
    orderItemIndex: 1,
    productId: secondProduct,
  });
  fixture.quote.allocations.reverse();
  fixture.quote.packagePlan.packages.reverse();
  const quote = ShippingQuote.hydrate(fixture.quote);
  const reservation = InventoryReservation.hydrate(fixture.reservation);
  fixture.repository.getQuote = async () => quote;
  fixture.repository.getReservation = async () => reservation;

  const service = createShipmentService({
    providers: [makeProvider().provider],
    repository: fixture.repository,
    transactionRunner: async (operation) => operation({}),
  });
  const readiness = await service.getShipmentReadinessPreview(
    fixture.order._id
  );

  assert.equal(readiness.snapshotsReady, true);
  assert.equal(readiness.packageMeasurementsReady, true);
  assert.equal(readiness.payloadReady, true);
  assert.deepEqual(readiness.diagnostics, []);
  assert.deepEqual(
    readiness.groups
      .flatMap((group) => group.packages)
      .flatMap((packageItem) => packageItem.contents)
      .map((content) => content.title)
      .sort(),
    ["First product", "Second product"]
  );
  assert.ok(
    readiness.bookingBlockers.every(
      (blocker) =>
        !blocker.includes("consumed inventory reservation") &&
        !blocker.includes("Package contents")
    )
  );

  quote.allocations[0].productId = objectId("d");
  assert.throws(
    () =>
      assertShipmentEligibility({
        order: fixture.order,
        quote,
        reservation,
      }),
    { code: "SHIPMENT_ALLOCATION_MISMATCH" }
  );
  quote.allocations[0].productId = secondProduct;
  quote.packagePlan.packages[0].productId = objectId("e");
  assert.throws(
    () =>
      assertShipmentEligibility({
        order: fixture.order,
        quote,
        reservation,
      }),
    { code: "SHIPMENT_PACKAGE_ALLOCATION_MISMATCH" }
  );
});

test("shipment eligibility keeps product and variant allocations distinct by order item", () => {
  const fixture = makeFixture();
  const warehouseAllocation = fixture.quote.allocations[0];
  const reservationAllocation = fixture.reservation.allocations[0];
  const firstVariant = objectId("a");
  const secondVariant = objectId("b");
  const secondProduct = objectId("c");

  fixture.order.items[0].variantId = firstVariant;
  warehouseAllocation.variantId = firstVariant;
  fixture.reservation.allocations[0].variantId = firstVariant;
  fixture.quote.packagePlan.packages[0].variantId = firstVariant;

  const appendItemAllocation = ({
    orderItemIndex,
    productId,
    variantId,
  }) => {
    fixture.order.items.push({
      product: productId,
      variantId,
      quantity: 1,
      inventoryMode: "warehouse",
    });
    fixture.quote.allocations.push({
      ...warehouseAllocation,
      orderItemIndex,
      productId,
      variantId,
      warehouse: { ...warehouseAllocation.warehouse },
    });
    fixture.reservation.allocations.push({
      ...reservationAllocation,
      orderItemIndex,
      product: productId,
      variantId,
      warehouseSnapshot: { ...reservationAllocation.warehouseSnapshot },
    });
    fixture.quote.packagePlan.packages.push({
      ...fixture.quote.packagePlan.packages[0],
      packageNumber: orderItemIndex + 1,
      orderItemIndex,
      productId,
      variantId,
    });
  };

  appendItemAllocation({
    orderItemIndex: 1,
    productId: secondProduct,
    variantId: null,
  });
  appendItemAllocation({
    orderItemIndex: 2,
    productId: fixture.order.items[0].product,
    variantId: secondVariant,
  });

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

test("booking revalidates each same-warehouse package separately", async () => {
  const fixture = makeFixture();
  const firstPackage = fixture.quote.packagePlan.packages[0];
  fixture.quote.packagePlan.packages.push({
    ...firstPackage,
    packageNumber: 2,
  });
  fixture.order.items[0].quantity = 2;
  fixture.quote.allocations[0].quantity = 2;
  fixture.quote.allocations[0].warehouse.quantity = 2;
  fixture.reservation.allocations[0].quantity = 2;
  const { provider, state } = makeProvider({
    rateEstimate: () => ({
      estimatedCost: 32.99,
      currency: "INR",
      estimatedDeliveryDays: 3,
      historicalPerformance: null,
    }),
  });
  const service = makeService(fixture, provider);

  const shipments = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );

  assert.equal(state.rateCalls, 2);
  assert.equal(shipments.length, 2);
  assert.ok(
    state.rateRequests.every(
      (request) =>
        request.packages.length === 1 &&
        request.volumetricDivisorCm3PerKg === 5000
    )
  );
  assert.equal(
    shipments.reduce(
      (total, shipment) => total + shipment.quotedCourierCost.amount,
      0
    ),
    65.98
  );
});

test("shipment readiness and mocked Delhivery booking use the same validated origin and destination payload", async () => {
  const fixture = makeFixture();
  fixture.order.items[0].title = "Test product";
  fixture.order.items[0].subtotal = 199;
  fixture.order.subtotal = 199;
  fixture.order.totalAmount = 238.07;
  fixture.quote.destination.postalCode = "816108";
  fixture.order.shippingDestination.postalCode = "816108";
  fixture.quote.allocations[0].warehouse.warehouseName = "Jamnagar";
  fixture.quote.allocations[0].warehouse.warehouseCode = "01";
  fixture.quote.allocations[0].warehouse.postalCode = "816108";
  fixture.quote.allocations[0].warehouse.city = "Rajmahal";
  fixture.quote.allocations[0].warehouse.state = "Jharkhand";
  fixture.reservation.allocations[0].warehouseSnapshot.warehouseName =
    "Jamnagar";
  fixture.reservation.allocations[0].warehouseSnapshot.warehouseCode =
    "01";
  fixture.reservation.allocations[0].warehouseSnapshot.postalCode =
    "816108";
  fixture.reservation.allocations[0].warehouseSnapshot.city =
    "Rajmahal";
  fixture.reservation.allocations[0].warehouseSnapshot.state =
    "Jharkhand";
  Object.assign(fixture.quote.packagePlan.packages[0], {
    actualWeightKg: 0.149,
    volumetricWeightKg: 0.2304,
    chargeableWeightKg: 0.2304,
    lengthCm: 18,
    widthCm: 16,
    heightCm: 4,
    volumeCm3: 1152,
  });
  fixture.quote.quotedCourierCost = { amount: 39.07, currency: "INR" };
  fixture.quote.customerShippingCharge = 39.07;
  fixture.order.customerShippingCharge = 39.07;
  fixture.order.shippingCharge = 39.07;
  fixture.repository.getWarehouse = async () => ({
    _id: fixture.quote.allocations[0].warehouse.warehouseId,
    name: "Jamnagar",
    code: "01",
    city: "Rajmahal",
    state: "Jharkhand",
    postalCode: "816108",
    country: "India",
    isActive: true,
    delhiveryPickupLocationName: "Registered Pickup A",
    delhiveryPickupLocationVerifiedAt: new Date(
      "2026-01-01T00:00:00.000Z"
    ),
    delhiveryPickupLocationVerifiedBy: objectId("a"),
  });
  const httpCalls = [];
  const actualRateFixture = capturedRateResponses.find(
    (response) => response.chargeableWeightGrams === 231
  );
  assert.ok(actualRateFixture);
  const provider = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
        "https://track.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "production",
      DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "test-only-token",
      DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED: "true",
      DELHIVERY_RATE_CONTRACT_VERIFIED: "true",
      DELHIVERY_RATE_CURRENCY: "INR",
    },
    contract: createDefaultExpressContract({ rateCurrency: "INR" }),
    mapResponse: {
      ...delhiveryMapper,
      mapServiceabilityResponse: (_response, _contract, input) => ({
        serviceable: true,
        prepaidSupported: true,
        pickupSupported: true,
        outOfDeliveryArea: false,
        pinCode: input.destination.postalCode,
      }),
    },
    httpClient: async (options) => {
      httpCalls.push({
        method: options.method,
        url: options.url,
        headers: options.headers,
        params: options.params,
        data: options.data,
      });
      if (options.method === "GET" && options.url.includes("/charges/")) {
        return { status: 200, data: actualRateFixture.response };
      }
      if (options.method === "POST") {
        return {
          status: 200,
          data: { success: true, waybill: "MOCK-AWB-001" },
        };
      }
      return { status: 200, data: {} };
    },
  });
  const service = createShipmentService({
    providers: [provider],
    repository: fixture.repository,
    transactionRunner: async (operation) => operation({}),
    configLoader: () => ({
      scoringWeights: { cost: 1, eta: 0, performance: 0 },
      volumetricDivisorCm3PerKg: 5000,
    }),
    now: () => new Date("2026-01-02T00:00:00.000Z"),
    trackingEventProcessor: fixture.trackingEventProcessor,
  });

  const invalidConfigurationService = createShipmentService({
    providers: [provider],
    repository: fixture.repository,
    transactionRunner: async (operation) => operation({}),
    configLoader: () => ({
      scoringWeights: { cost: 1, eta: 0, performance: 0 },
    }),
    now: () => new Date("2026-01-02T00:00:00.000Z"),
    trackingEventProcessor: fixture.trackingEventProcessor,
  });
  const invalidReadiness =
    await invalidConfigurationService.getShipmentReadinessPreview(
      fixture.order._id
    );
  assert.equal(invalidReadiness.rateEstimateReady, false);
  assert.equal(invalidReadiness.bookingEnabled, false);
  assert.ok(
    invalidReadiness.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "DELHIVERY_RATE_DIVISOR_INVALID"
    )
  );
  assert.equal(httpCalls.length, 0);

  const readiness = await service.getShipmentReadinessPreview(
    fixture.order._id
  );
  assert.equal(readiness.addressReady, true);
  assert.equal(readiness.warehouseReady, true);
  assert.equal(readiness.payloadReady, true);
  assert.equal(readiness.rateEstimateReady, true);
  assert.equal(readiness.bookingEnabled, true);
  assert.deepEqual(readiness.diagnostics, []);
  assert.equal(httpCalls.length, 0);

  const [shipment] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  assert.equal(shipment.bookingState, "booked");
  assert.equal(shipment.awb, "MOCK-AWB-001");

  const rateCall = httpCalls.find(
    (call) =>
      call.method === "GET" &&
      new URL(call.url).pathname.includes("charges")
  );
  assert.ok(rateCall);
  assert.equal(rateCall.params.o_pin, "816108");
  assert.equal(rateCall.params.d_pin, "816108");
  assert.equal(rateCall.params.cgm, 231);
  assert.equal(rateCall.params.ss, "Delivered");
  assert.equal(rateCall.params.pt, "Pre-paid");
  assert.equal(shipment.quotedCourierCost.amount, 39.07);

  const bookingCall = httpCalls.find((call) => call.method === "POST");
  assert.ok(bookingCall);
  assert.equal(bookingCall.url, "https://track.delhivery.com/api/cmu/create.json");
  assert.equal(
    bookingCall.headers["Content-Type"],
    "application/x-www-form-urlencoded"
  );
  const bookingForm = new URLSearchParams(bookingCall.data);
  assert.equal(bookingForm.get("format"), "json");
  const bookingPayload = JSON.parse(
    bookingForm.get("data")
  );
  assert.equal(bookingPayload.shipments.length, 1);
  assert.equal(
    bookingPayload.shipments[0].order,
    shipment.providerOrderReference
  );
  assert.ok(bookingPayload.shipments[0].order.length <= 50);
  assert.equal(bookingPayload.shipments[0].pin, 816108);
  assert.equal(bookingPayload.shipments[0].return_pin, 816108);
  assert.equal(bookingPayload.shipments[0].payment_mode, "Prepaid");
  assert.equal(bookingPayload.shipments[0].cod_amount, 0);
  assert.equal(bookingPayload.shipments[0].total_amount, 199);
  assert.equal(bookingPayload.shipments[0].quantity, "1");
  assert.equal(bookingPayload.shipments[0].weight, 149);
  assert.equal(bookingPayload.shipments[0].shipment_length, 18);
  assert.equal(bookingPayload.shipments[0].shipment_width, 16);
  assert.equal(bookingPayload.shipments[0].shipment_height, 4);
  assert.equal(bookingPayload.shipments[0].products_desc, "Test product");
  assert.equal(bookingPayload.pickup_location.name, "Registered Pickup A");
});

test("readiness and booking reject missing or malformed origin and destination PINs before staging", async () => {
  const cases = [
    {
      invalidPin: "",
      set(fixture) {
        fixture.quote.allocations[0].warehouse.postalCode = "";
        fixture.reservation.allocations[0].warehouseSnapshot.postalCode = "";
      },
      readyKey: "warehouseReady",
    },
    {
      invalidPin: "12AB56",
      set(fixture, pin) {
        fixture.quote.destination.postalCode = pin;
        fixture.order.shippingDestination.postalCode = pin;
      },
      readyKey: "addressReady",
    },
  ];

  for (const testCase of cases) {
    const fixture = makeFixture();
    testCase.set(fixture, testCase.invalidPin);
    const { provider, state } = makeProvider();
    const service = makeService(fixture, provider);
    const readiness = await service.getShipmentReadinessPreview(
      fixture.order._id
    );

    assert.equal(readiness[testCase.readyKey], false);
    assert.equal(readiness.payloadReady, false);
    assert.equal(readiness.bookingEnabled, false);
    await assert.rejects(
      service.generateShipments(fixture.order._id, objectId("a")),
      { code: "SHIPPING_PIN_INVALID" }
    );
    assert.equal(fixture.shipments.length, 0);
    assert.equal(state.serviceabilityCalls, 0);
    assert.equal(state.rateCalls, 0);
    assert.equal(state.createCalls, 0);
    assert.equal(fixture.order.fulfilmentStatus, "ready");
  }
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

test("order fulfilment distinguishes all-cancelled and mixed cancelled shipments", () => {
  assert.deepEqual(
    summarizeShipmentProgress(
      [
        { bookingState: "cancelled", tracking: { status: "unknown" } },
        { bookingState: "cancelled", tracking: { status: "unknown" } },
      ],
      2
    ),
    {
      orderStatus: "processing",
      fulfilmentStatus: "shipment_cancelled",
    }
  );
  assert.deepEqual(
    summarizeShipmentProgress(
      [
        { bookingState: "cancelled", tracking: { status: "unknown" } },
        { bookingState: "booked", tracking: { status: "in_transit" } },
      ],
      2
    ),
    {
      orderStatus: "processing",
      fulfilmentStatus: "partially_shipped",
    }
  );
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
    mismatchFields: ["quantity"],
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

test("admin rejection evidence preserves history and payment/inventory, then requires pickup reverification", async () => {
  const fixture = makeFixture();
  const { provider, state } = makeProvider({ id: "delhivery" });
  state.nextCreateResponse = {
    outcome: "rejected",
    failureCode: "CLIENT_WAREHOUSE_NOT_FOUND",
    awb: null,
    providerDiagnostic: {
      httpStatus: 200,
      response: {
        success: false,
        upload_wbn: null,
        packages: [],
        rmk: "ClientWarehouse matching query does not exist",
        error: true,
        package_count: 1,
        prepaid_count: 1,
      },
    },
  };
  provider.validateShipmentInput = () => {};
  provider.validateRateEstimateInput = () => {};
  const service = makeService(fixture, provider);
  const originalPayment = {
    status: fixture.order.paymentStatus,
    capturedAt: fixture.order.paymentCapturedAt,
    paymentId: fixture.order.razorpayPaymentId,
    inventoryStatus: fixture.order.inventoryStatus,
    reservationId: fixture.order.inventoryReservation,
  };
  const [unresolved] = await service.generateShipments(
    fixture.order._id,
    objectId("a")
  );
  assert.equal(unresolved.bookingState, "booking_unknown");
  assert.equal(unresolved.attempts[0].result, "booking_rejected");
  assert.equal(unresolved.attempts[0].retryable, false);
  assert.ok(
    (await fixture.repository.getWarehouse(unresolved.warehouse.warehouseId))
      .delhiveryPickupLocationReviewRequiredAt
  );
  const blockedPreview = await service.getShipmentReadinessPreview(
    fixture.order._id
  );
  assert.equal(blockedPreview.bookingEnabled, false);
  assert.equal(blockedPreview.payloadReady, false);
  assert.equal(blockedPreview.rateEstimateReady, true);
  assert.equal(
    blockedPreview.bookingBlockers.some((blocker) =>
      blocker.includes("Rate-estimation inputs")
    ),
    false
  );
  assert.ok(
    blockedPreview.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "SHIPMENT_BOOKING_OUTCOME_UNRESOLVED"
    )
  );
  await assert.rejects(
    service.generateShipments(fixture.order._id, objectId("a")),
    { code: "SHIPMENT_BOOKING_OUTCOME_UNRESOLVED" }
  );
  assert.equal(state.createCalls, 1);

  const requestedAt = unresolved.attempts[0].requestedAt.toISOString();
  const evidence = {
    uploadId: "UPL15318878819825959106",
    providerOrderReference: unresolved.providerOrderReference,
    bookingAttemptRequestedAt: requestedAt,
    successCount: 0,
    failedCount: 1,
    providerFailureCode: "CLIENT_WAREHOUSE_NOT_FOUND",
    failedUploadReportVerified: true,
    noShipmentCreatedConfirmed: true,
  };
  await assert.rejects(
    service.confirmProviderRejection(
      fixture.order._id,
      unresolved._id,
      { ...evidence, providerOrderReference: "another-order" },
      objectId("a")
    ),
    { code: "SHIPMENT_REJECTION_EVIDENCE_MISMATCH" }
  );
  const reconciled = await service.confirmProviderRejection(
    fixture.order._id,
    unresolved._id,
    evidence,
    objectId("a")
  );
  assert.equal(reconciled.bookingState, "booking_failed");
  assert.equal(reconciled.attempts.length, 2);
  assert.equal(reconciled.attempts[0].status, "unknown");
  assert.equal(
    reconciled.attempts[1].result,
    "booking_rejection_confirmed"
  );
  assert.equal(reconciled.attempts[1].rejectionEvidence.uploadId, evidence.uploadId);
  assert.deepEqual(
    {
      status: fixture.order.paymentStatus,
      capturedAt: fixture.order.paymentCapturedAt,
      paymentId: fixture.order.razorpayPaymentId,
      inventoryStatus: fixture.order.inventoryStatus,
      reservationId: fixture.order.inventoryReservation,
    },
    originalPayment
  );
  const warehouse = await fixture.repository.getWarehouse(
    unresolved.warehouse.warehouseId
  );
  assert.equal(
    warehouse.delhiveryPickupLocationReviewReason,
    "CLIENT_WAREHOUSE_NOT_FOUND"
  );
  let preview = await service.getShipmentReadinessPreview(fixture.order._id);
  assert.equal(preview.bookingEnabled, false);
  assert.equal(preview.warehouseReady, false);
  assert.equal(preview.diagnostics.some(
    (diagnostic) =>
      diagnostic.code === "SHIPMENT_BOOKING_OUTCOME_UNRESOLVED"
  ), false);

  applyPickupLocationVerification(
    warehouse,
    { delhiveryPickupLocationVerified: true },
    warehouse.delhiveryPickupLocationName,
    objectId("a"),
    new Date("2026-12-22T00:00:00.000Z")
  );
  await fixture.repository.saveWarehouse(warehouse);
  preview = await service.getShipmentReadinessPreview(fixture.order._id);
  assert.equal(preview.bookingEnabled, true);

  const retried = await service.retryShipment(
    fixture.order._id,
    unresolved._id
  );
  assert.equal(retried.bookingState, "booked");
  assert.equal(state.createCalls, 2);
  assert.deepEqual(
    {
      status: fixture.order.paymentStatus,
      capturedAt: fixture.order.paymentCapturedAt,
      paymentId: fixture.order.razorpayPaymentId,
      inventoryStatus: fixture.order.inventoryStatus,
      reservationId: fixture.order.inventoryReservation,
    },
    originalPayment
  );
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

test("confirmed cancellation reconciliation is idempotent and cannot reopen the shipment", async () => {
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
  assert.equal(reconciled.bookingState, "cancelled");
  assert.equal(state.reconcileCalls, 1);

  await assert.rejects(
    service.reconcileShipment(fixture.order._id, shipment._id),
    { code: "SHIPMENT_NOT_AMBIGUOUS" }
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
      {
        operation: "reconcile",
        reconciliationTarget: "booking",
        result: "booking_rejection_confirmed",
        status: "succeeded",
        requestedAt: new Date(),
        finishedAt: new Date(),
        idempotencyKey: "a".repeat(64),
        retryable: true,
        rejectionEvidence: {
          type: "delhivery_failed_upload_report",
          uploadId: "UPL15318878819825959106",
          providerOrderReference: "dlv_verified-reference",
          bookingAttemptRequestedAt: new Date(),
          successCount: 0,
          failedCount: 1,
          providerFailureCode: "CLIENT_WAREHOUSE_NOT_FOUND",
          failedUploadReportVerified: true,
          noShipmentCreatedConfirmed: true,
          verifiedBy: fixture.order.user,
          verifiedAt: new Date(),
        },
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
      pickupScheduling: false,
    },
  ]);
});
