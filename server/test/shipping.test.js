const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getShippingConfig,
  getServiceabilityEvidenceTtlMinutes,
  getDelhiveryRuntimeConfig,
  isShippingCheckoutEnabled,
} = require("../src/modules/shipping/shipping_config");
const {
  buildPackagePlan,
} = require("../src/modules/shipping/package_planner");
const {
  buildWarehouseAllocationPreview,
} = require("../src/modules/shipping/warehouse_allocation_preview");
const {
  selectCourier,
} = require("../src/modules/shipping/courier_selection_service");
const {
  assertShippingQuoteFresh,
  createShippingService,
  checkProviderServiceability,
  prepareShippingInput,
} = require("../src/modules/shipping/shipping_service");
const {
  assertCheckoutItemsMatchQuote,
  assertNoClientTotals,
} = require("../src/modules/orders/order_services/order_creation_service");
const {
  toPaise,
  getRazorpayPaymentExpectation,
  providerPaymentMatchesOrder,
} = require("../src/modules/razorpay/razorpay_amount");
const {
  createDelhiveryAdapter,
} = require("../src/modules/shipping/providers/delhivery/delhivery_adapter");
const {
  mapReconciliationResponse,
  mapTrackingResponse,
} = require("../src/modules/shipping/providers/delhivery/delhivery_mapper");
const ShippingQuote = require("../src/modules/shipping/shipping_quote_model");
const Order = require("../src/modules/orders/order_model");
const {
  validateShippingRequest,
} = require("../src/modules/shipping/shipping_validation");

const config = {
  weightUnit: "kg",
  dimensionUnit: "cm",
  maxPackageWeightKg: 20,
  maxPackageLengthCm: 100,
  maxPackageWidthCm: 100,
  maxPackageHeightCm: 100,
  volumetricDivisorCm3PerKg: 5000,
  packagingWeightOverheadKg: 0.2,
  dimensionOverheadCm: 1.5,
  maxPackagesPerShipment: 4,
  quoteTtlMinutes: 15,
  providerTimeoutMs: 1000,
  scoringWeights: { cost: 0.6, eta: 0.4, performance: 0 },
};

const product = {
  _id: "aaaaaaaaaaaaaaaaaaaaaaaa",
  title: "Test parcel",
  inventoryMode: "warehouse",
  shippingRequired: true,
  weight: 2,
  length: 40,
  width: 20,
  height: 10,
};

const warehouseA = {
  _id: "bbbbbbbbbbbbbbbbbbbbbbbb",
  name: "North",
  code: "NORTH",
  contactPerson: "Warehouse contact",
  phone: "0000000000",
  email: "",
  addressLine1: "1 Warehouse Road",
  addressLine2: "",
  city: "City A",
  state: "State A",
  postalCode: "100001",
  country: "India",
  isActive: true,
};

const warehouseB = {
  ...warehouseA,
  _id: "cccccccccccccccccccccccc",
  name: "South",
  code: "SOUTH",
  postalCode: "600001",
};

const allocation = (warehouse, quantity) => ({
  orderItemIndex: 0,
  product,
  productId: product._id,
  variantId: null,
  warehouseId: warehouse._id,
  warehouseName: warehouse.name,
  warehouseCode: warehouse.code,
  quantity,
});

const makeProvider = ({
  id,
  serviceable = true,
  cost = 100,
  eta = 4,
  performance = null,
}) => ({
  id,
  getCapabilities: () => ({}),
  serviceability: async () => ({ serviceable }),
  rateEstimate: async () => ({
    estimatedCost: cost,
    currency: "INR",
    estimatedDeliveryDays: eta,
    historicalPerformance: performance,
  }),
  createShipment: async () => {},
  reconcileShipment: async () => {},
  cancelShipment: async () => {},
  retrieveLabel: async () => {},
  trackShipment: async () => {},
});

const makeContext = () => ({
  request: {
    addressId: "dddddddddddddddddddddddd",
    mode: "cart",
  },
  destination: {
    fullName: "Customer",
    phone: "0000000000",
    addressLine1: "1 Customer Road",
    addressLine2: "",
    landmark: "",
    city: "City C",
    state: "State C",
    country: "India",
    postalCode: "400001",
    addressType: "home",
  },
  items: [
    {
      orderItemIndex: 0,
      product: { ...product },
      productId: product._id,
      variantId: null,
      quantity: 1,
    },
  ],
  inventoryRows: [
    {
      product: product._id,
      variantId: null,
      warehouse: warehouseA._id,
      quantity: 5,
      reservedQuantity: 2,
      isActive: true,
    },
  ],
  warehouses: [warehouseA],
});

test("shipping configuration requires explicit package measurements and limits", () => {
  const env = {
    SHIPPING_WEIGHT_UNIT: "kg",
    SHIPPING_DIMENSION_UNIT: "cm",
    SHIPPING_MAX_PACKAGE_WEIGHT_KG: "20",
    SHIPPING_MAX_PACKAGE_LENGTH_CM: "100",
    SHIPPING_MAX_PACKAGE_WIDTH_CM: "80",
    SHIPPING_MAX_PACKAGE_HEIGHT_CM: "60",
    SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG: "5000",
    SHIPPING_PACKAGING_WEIGHT_OVERHEAD_KG: "0",
    SHIPPING_DIMENSION_OVERHEAD_CM: "0",
    SHIPPING_MAX_PACKAGES_PER_SHIPMENT: "10",
  };
  assert.equal(
    getShippingConfig(env).maxPackageWeightKg,
    20
  );
  assert.throws(
    () => getShippingConfig({ ...env, SHIPPING_WEIGHT_UNIT: undefined }),
    {
      code: "SHIPPING_CONFIGURATION_INVALID",
      message:
        "Shipping units must be configured as SHIPPING_WEIGHT_UNIT=kg and SHIPPING_DIMENSION_UNIT=cm.",
    }
  );
  assert.throws(
    () => getShippingConfig({ ...env, SHIPPING_DIMENSION_UNIT: undefined }),
    {
      code: "SHIPPING_CONFIGURATION_INVALID",
      message:
        "Shipping units must be configured as SHIPPING_WEIGHT_UNIT=kg and SHIPPING_DIMENSION_UNIT=cm.",
    }
  );
  assert.throws(
    () => getShippingConfig({ ...env, SHIPPING_DIMENSION_UNIT: "mm" }),
    {
      code: "SHIPPING_CONFIGURATION_INVALID",
      message:
        "Shipping units must be configured as SHIPPING_WEIGHT_UNIT=kg and SHIPPING_DIMENSION_UNIT=cm.",
    }
  );
  assert.throws(
    () =>
      getServiceabilityEvidenceTtlMinutes({
        SHIPPING_SERVICEABILITY_EVIDENCE_TTL_MINUTES: "0",
      }),
    { code: "SHIPPING_CONFIGURATION_INVALID" }
  );
  assert.equal(getServiceabilityEvidenceTtlMinutes({}), 5);
  assert.throws(
    () => getShippingConfig({ ...env, SHIPPING_MAX_PACKAGE_WEIGHT_KG: "" }),
    { code: "SHIPPING_CONFIGURATION_INVALID" }
  );
});

test("physical PIN serviceability does not load package-planning configuration", async () => {
  let providerCalls = 0;
  const provider = makeProvider({ id: "delhivery" });
  provider.serviceability = async (input) => {
    providerCalls += 1;
    return {
      serviceable: true,
      pinCode: input.destination.postalCode,
      prepaidSupported: true,
      pickupSupported: true,
      outOfDeliveryArea: false,
    };
  };
  const request = {
    addressId: "dddddddddddddddddddddddd",
    mode: "cart",
  };
  const service = createShippingService({
    providers: [provider],
    contextLoader: async (_userId, currentRequest) => ({
      ...makeContext(),
      request: currentRequest,
    }),
    serviceabilityEvidenceStore: {
      findOne: () => ({
        lean: async () => null,
        session() {
          return this;
        },
      }),
      create: async (input) => ({
        _id: "555555555555555555555555",
        ...input,
      }),
    },
    configLoader: () => {
      throw new Error("Package configuration must not be loaded.");
    },
  });

  const result =
    await service.checkServiceability("ffffffffffffffffffffffff", request);
  assert.equal(result.serviceable, true);
  assert.equal(providerCalls, 1);
});

test("shipping checkout rollout flag defaults off and requires an explicit boolean", () => {
  assert.equal(isShippingCheckoutEnabled({}), false);
  assert.equal(
    isShippingCheckoutEnabled({ SHIPPING_CHECKOUT_ENABLED: "true" }),
    true
  );
  assert.equal(
    isShippingCheckoutEnabled({ SHIPPING_CHECKOUT_ENABLED: "false" }),
    false
  );
  assert.throws(
    () => isShippingCheckoutEnabled({ SHIPPING_CHECKOUT_ENABLED: "yes" }),
    { code: "SHIPPING_CONFIGURATION_INVALID" }
  );
});

test("shipping request validation rejects client-supplied costs and allocations", () => {
  assert.deepEqual(
    validateShippingRequest({
      addressId: "dddddddddddddddddddddddd",
      mode: "cart",
    }),
    {
      addressId: "dddddddddddddddddddddddd",
      mode: "cart",
    }
  );
  assert.throws(
    () =>
      validateShippingRequest({
        addressId: "dddddddddddddddddddddddd",
        mode: "cart",
        warehouseId: "bbbbbbbbbbbbbbbbbbbbbbbb",
      }),
    { code: "SHIPPING_REQUEST_INVALID" }
  );
});

test("package planning prioritizes variant shipping measurements and quantity", () => {
  const variantId = "eeeeeeeeeeeeeeeeeeeeeeee";
  const variantProduct = {
    ...product,
    variants: [{
      _id: variantId,
      weight: 1.25,
      length: 12,
      width: 8,
      height: 5,
      isActive: true,
    }],
  };
  const plan = buildPackagePlan(
    [{
      ...allocation(warehouseA, 2),
      product: variantProduct,
      variantId,
    }],
    config
  );
  assert.equal(plan.packages.length, 2);
  assert.ok(plan.packages.every((packageItem) => packageItem.actualWeightKg === 1.45));
  assert.deepEqual(
    [plan.packages[0].lengthCm, plan.packages[0].widthCm, plan.packages[0].heightCm],
    [15, 11, 8]
  );
});

test("package planning falls back to product measurements for legacy variants", () => {
  const variantId = "ffffffffffffffffffffffff";
  const variantProduct = {
    ...product,
    variants: [{ _id: variantId, isActive: true }],
  };
  const plan = buildPackagePlan(
    [{
      ...allocation(warehouseA, 1),
      product: variantProduct,
      variantId,
    }],
    config
  );
  assert.equal(plan.packages[0].actualWeightKg, 2.2);
  assert.equal(plan.packages[0].lengthCm, 43);
});

test("package planning validates measurements and calculates gross and volumetric weight", () => {
  const plan = buildPackagePlan([allocation(warehouseA, 1)], config);
  assert.equal(plan.packages.length, 1);
  assert.equal(plan.packages[0].actualWeightKg, 2.2);
  assert.deepEqual(
    [
      plan.packages[0].lengthCm,
      plan.packages[0].widthCm,
      plan.packages[0].heightCm,
    ],
    [43, 23, 13]
  );
  assert.equal(plan.packages[0].volumetricWeightKg, 12857 / 5000);
  assert.equal(plan.packages[0].chargeableWeightKg, 12857 / 5000);
  assert.match(plan.packingNote, /does not optimize physical carton packing/);

  assert.throws(
    () =>
      buildPackagePlan(
        [
          {
            ...allocation(warehouseA, 1),
            product: { ...product, height: 0 },
          },
        ],
        config
      ),
    { code: "SHIPPING_MEASUREMENTS_REQUIRED" }
  );
});

test("package planning creates multiple packages across warehouse allocations and enforces the cap", () => {
  const plan = buildPackagePlan(
    [allocation(warehouseA, 2), allocation(warehouseB, 1)],
    config
  );
  assert.equal(plan.packages.length, 3);
  assert.deepEqual(
    plan.packages.map((packageItem) => packageItem.warehouseId),
    [warehouseA._id, warehouseA._id, warehouseB._id]
  );
  assert.throws(
    () =>
      buildPackagePlan(
        [allocation(warehouseA, 3), allocation(warehouseB, 2)],
        { ...config, maxPackagesPerShipment: 4 }
      ),
    { code: "SHIPPING_PACKAGE_COUNT_EXCEEDED" }
  );
  assert.throws(
    () =>
      buildPackagePlan([allocation(warehouseA, 1)], {
        ...config,
        maxPackageLengthCm: 30,
      }),
    { code: "SHIPPING_PACKAGE_LIMIT_EXCEEDED" }
  );
});

test("warehouse allocation preview excludes reserved stock and performs no writes", () => {
  const inventoryRows = [
    {
      product: product._id,
      variantId: null,
      warehouse: warehouseA._id,
      quantity: 5,
      reservedQuantity: 2,
      isActive: true,
    },
  ];
  const before = JSON.stringify(inventoryRows);
  const preview = buildWarehouseAllocationPreview({
    items: [{ ...makeContext().items[0], quantity: 3 }],
    inventoryRows,
    warehouses: [warehouseA],
  });
  assert.equal(preview.length, 1);
  assert.equal(preview[0].quantity, 3);
  assert.equal(preview[0].warehouseSnapshot.postalCode, "100001");
  assert.equal(JSON.stringify(inventoryRows), before);
  assert.throws(
    () =>
      buildWarehouseAllocationPreview({
        items: [{ ...makeContext().items[0], quantity: 4 }],
        inventoryRows,
        warehouses: [warehouseA],
      }),
    { code: "SHIPPING_INVENTORY_UNAVAILABLE" }
  );
});

test("courier scoring filters serviceability before selection and ties deterministically", () => {
  const selection = selectCourier(
    [
      {
        providerId: "zeta",
        serviceable: true,
        estimatedCost: 100,
        currency: "INR",
        estimatedDeliveryDays: 2,
      },
      {
        providerId: "alpha",
        serviceable: true,
        estimatedCost: 100,
        currency: "INR",
        estimatedDeliveryDays: 2,
      },
      {
        providerId: "cheapest-unserviceable",
        serviceable: false,
        estimatedCost: 1,
        currency: "INR",
        estimatedDeliveryDays: 1,
      },
    ],
    config.scoringWeights
  );
  assert.equal(selection.providerId, "alpha");
  assert.equal(
    selection.comparisons.find(
      (candidate) =>
        candidate.providerId === "cheapest-unserviceable"
    ).selected,
    false
  );
});

test("courier selection handles unavailable ETA and performance without arbitrary penalties", () => {
  const selection = selectCourier(
    [
      {
        providerId: "beta",
        serviceable: true,
        estimatedCost: 80,
        currency: "INR",
        estimatedDeliveryDays: null,
        historicalPerformance: null,
      },
      {
        providerId: "alpha",
        serviceable: true,
        estimatedCost: 120,
        currency: "INR",
        estimatedDeliveryDays: null,
        historicalPerformance: null,
      },
    ],
    { cost: 0.6, eta: 0.4, performance: 0.5 }
  );
  assert.equal(selection.providerId, "beta");
  assert.equal(selection.comparisons[0].score, 1);
  assert.equal(Number.isFinite(selection.comparisons[1].score), true);
});

test("courier selection reports when no provider is eligible", () => {
  assert.throws(
    () =>
      selectCourier(
        [
          {
            providerId: "delhivery",
            serviceable: false,
            reason: "Destination is not serviceable.",
          },
        ],
        config.scoringWeights
      ),
    { code: "NO_ELIGIBLE_PROVIDER" }
  );
});

test("serviceability failure is reported without making a quote or reservation", async () => {
  const results = await checkProviderServiceability(
    [makeProvider({ id: "delhivery", serviceable: false })],
    [
      {
        warehouse: warehouseA,
        packages: [{ warehouseId: warehouseA._id }],
      },
    ],
    { postalCode: "400001", country: "India" }
  );
  assert.equal(results.serviceable, false);
  assert.equal(results.providers[0].serviceable, false);
});

test("quote expiry and input fingerprint mismatches are rejected", () => {
  const quote = {
    expiresAt: new Date("2026-03-01T00:00:00.000Z"),
    inputFingerprint: "expected",
  };
  assert.throws(
    () =>
      assertShippingQuoteFresh(
        quote,
        "expected",
        new Date("2026-03-01T00:00:00.000Z")
      ),
    { code: "SHIPPING_QUOTE_EXPIRED" }
  );
  assert.throws(
    () =>
      assertShippingQuoteFresh(
        { ...quote, expiresAt: new Date("2026-03-02T00:00:00.000Z") },
        "changed",
        new Date("2026-03-01T00:00:00.000Z")
      ),
    { code: "SHIPPING_QUOTE_FINGERPRINT_MISMATCH" }
  );
});

test("pending order quote validation checks ownership, expiry, request and current cart fingerprint", async () => {
  const userId = "ffffffffffffffffffffffff";
  const quoteId = "eeeeeeeeeeeeeeeeeeeeeeee";
  const request = {
    addressId: "dddddddddddddddddddddddd",
    mode: "cart",
  };
  const now = new Date("2026-01-01T00:00:00.000Z");
  const baseContext = {
    ...makeContext(),
    request,
    userId,
  };
  const fingerprint =
    prepareShippingInput(baseContext, config).inputFingerprint;
  const savedQuote = {
    _id: quoteId,
    user: userId,
    request,
    status: "quoted",
    boundOrder: null,
    customerShippingCharge: 0,
    inputFingerprint: fingerprint,
    expiresAt: new Date("2026-01-01T00:10:00.000Z"),
  };
  const makeService = ({
    quote = savedQuote,
    context = makeContext(),
  } = {}) =>
    createShippingService({
      providers: [],
      contextLoader: async (_customerId, currentRequest) => ({
        ...context,
        request: currentRequest,
      }),
      configLoader: () => config,
      quoteStore: {
        findOne: async (filter) =>
          filter.user === quote.user && filter._id === quote._id
            ? quote
            : null,
      },
      now: () => now,
    });

  const valid = await makeService().validateQuoteForOrder(
    userId,
    quoteId,
    request,
    { session: {} }
  );
  assert.equal(valid.quote._id, quoteId);
  assert.equal(valid.inputFingerprint, fingerprint);

  await assert.rejects(
    makeService({
      quote: { ...savedQuote, expiresAt: new Date(now.getTime()) },
    }).validateQuoteForOrder(userId, quoteId, request, { session: {} }),
    { code: "SHIPPING_QUOTE_EXPIRED" }
  );
  await assert.rejects(
    makeService({
      quote: { ...savedQuote, user: "aaaaaaaaaaaaaaaaaaaaaaaa" },
    }).validateQuoteForOrder(userId, quoteId, request, { session: {} }),
    { code: "SHIPPING_QUOTE_NOT_FOUND" }
  );
  await assert.rejects(
    makeService().validateQuoteForOrder(
      userId,
      quoteId,
      { ...request, addressId: "aaaaaaaaaaaaaaaaaaaaaaaa" },
      { session: {} }
    ),
    { code: "SHIPPING_QUOTE_CHECKOUT_MISMATCH" }
  );
  await assert.rejects(
    makeService({
      context: {
        ...makeContext(),
        items: [
          {
            ...makeContext().items[0],
            quantity: 2,
          },
        ],
      },
    }).validateQuoteForOrder(userId, quoteId, request, { session: {} }),
    { code: "SHIPPING_QUOTE_FINGERPRINT_MISMATCH" }
  );
});

test("shipping quote can be bound to only one order", async () => {
  const now = new Date("2026-01-01T00:00:00.000Z");
  const quote = {
    _id: "eeeeeeeeeeeeeeeeeeeeeeee",
    user: "ffffffffffffffffffffffff",
    status: "quoted",
    boundOrder: null,
    inputFingerprint: "a".repeat(64),
    expiresAt: new Date("2026-01-01T00:10:00.000Z"),
  };
  const quoteStore = {
    findOne: async (filter) =>
      filter.user === quote.user && filter._id === quote._id
        ? quote
        : null,
    findOneAndUpdate: async (filter, update) => {
      if (
        filter.user !== quote.user ||
        filter._id !== quote._id ||
        quote.status !== "quoted" ||
        quote.boundOrder !== null ||
        filter.inputFingerprint !== quote.inputFingerprint ||
        quote.expiresAt.getTime() <= filter.expiresAt.$gt.getTime()
      ) {
        return null;
      }
      Object.assign(quote, update.$set);
      return quote;
    },
  };
  const service = createShippingService({
    providers: [],
    quoteStore,
    now: () => now,
  });
  const binding = {
    userId: quote.user,
    quoteId: quote._id,
    orderId: "aaaaaaaaaaaaaaaaaaaaaaaa",
    inputFingerprint: quote.inputFingerprint,
    session: {},
  };
  const boundQuote = await service.bindQuoteToOrder(binding);
  assert.equal(boundQuote.status, "used");
  assert.equal(boundQuote.boundOrder, binding.orderId);
  assert.equal(boundQuote.boundAt, now);
  await assert.rejects(
    service.bindQuoteToOrder({
      ...binding,
      orderId: "bbbbbbbbbbbbbbbbbbbbbbbb",
    }),
    { code: "SHIPPING_QUOTE_ALREADY_USED" }
  );
});

test("checkout order rejects client totals and requires item signatures to match a quote", () => {
  assertNoClientTotals({
    addressId: "dddddddddddddddddddddddd",
    shippingQuoteId: "eeeeeeeeeeeeeeeeeeeeeeee",
  });
  assert.throws(
    () => assertNoClientTotals({ shippingCharge: 0, totalAmount: 1 }),
    { code: "CLIENT_TOTALS_NOT_ALLOWED" }
  );

  const currentItems = [
    {
      product: { _id: product._id },
      variantId: null,
      quantity: 2,
    },
  ];
  assertCheckoutItemsMatchQuote(currentItems, [
    { productId: product._id, variantId: null, quantity: 2 },
  ]);
  assert.throws(
    () =>
      assertCheckoutItemsMatchQuote(currentItems, [
        {
          productId: product._id,
          variantId: "aaaaaaaaaaaaaaaaaaaaaaaa",
          quantity: 2,
        },
      ]),
    { code: "SHIPPING_QUOTE_CHECKOUT_MISMATCH" }
  );
  assert.throws(
    () =>
      assertCheckoutItemsMatchQuote(currentItems, [
        {
          productId: "bbbbbbbbbbbbbbbbbbbbbbbb",
          variantId: null,
          quantity: 2,
        },
      ]),
    { code: "SHIPPING_QUOTE_CHECKOUT_MISMATCH" }
  );
});

test("Razorpay payment amount snapshots preserve paise rounding and detect mutations", async () => {
  assert.equal(toPaise(12.345), 1235);
  assert.equal(toPaise(12.344), 1234);
  const order = {
    totalAmount: 12.35,
    paymentAmountPaise: 1235,
    paymentCurrency: "INR",
    razorpayOrderId: "order_saved",
  };
  assert.deepEqual(getRazorpayPaymentExpectation(order), {
    amountPaise: 1235,
    currency: "INR",
    orderTotalPaise: 1235,
    matchesOrderTotal: true,
  });
  assert.equal(
    providerPaymentMatchesOrder(order, {
      amount: 1235,
      currency: "INR",
      orderId: "order_saved",
    }),
    true
  );
  assert.equal(
    providerPaymentMatchesOrder(
      { ...order, totalAmount: 12.34 },
      { amount: 1235, currency: "INR", orderId: "order_saved" }
    ),
    false
  );
  const lockedOrder = new Order({
    user: "ffffffffffffffffffffffff",
    shippingAddress: "dddddddddddddddddddddddd",
    subtotal: 10,
    totalAmount: 10,
    razorpayOrderId: "order_saved",
    paymentAmountLockedAt: new Date(),
  });
  lockedOrder.totalAmount = 11;
  await assert.rejects(
    lockedOrder.validate(),
    { code: "ORDER_PAYMENT_AMOUNT_LOCKED" }
  );
  const originalExists = Order.exists;
  try {
    Order.exists = async () => ({ _id: "aaaaaaaaaaaaaaaaaaaaaaaa" });
    await assert.rejects(
      Order.findOneAndUpdate(
        { _id: "aaaaaaaaaaaaaaaaaaaaaaaa" },
        { $set: { totalAmount: 12 } }
      ).exec(),
      { code: "ORDER_PAYMENT_AMOUNT_LOCKED" }
    );
  } finally {
    Order.exists = originalExists;
  }
});

test("historical orders remain valid without shipping quote or payment snapshots", () => {
  const historicalOrder = new Order({
    user: "ffffffffffffffffffffffff",
    shippingAddress: "dddddddddddddddddddddddd",
    subtotal: 10,
    totalAmount: 10,
  });
  assert.equal(historicalOrder.shippingDestination, null);
  assert.equal(historicalOrder.shippingQuote, null);
  assert.equal(historicalOrder.customerShippingCharge, 0);
  assert.equal(historicalOrder.paymentAmountPaise, null);
  assert.equal(historicalOrder.paymentCurrency, null);
  assert.equal(historicalOrder.paymentAmountLockedAt, null);
  assert.equal(historicalOrder.paymentCaptureStatus, "unknown");
  assert.equal(historicalOrder.paymentCapturedAt, null);
});

test("free-shipping quote keeps customer charge at zero and creates no reservation", async () => {
  let savedQuote;
  const service = createShippingService({
    providers: [makeProvider({ id: "delhivery", cost: 125, eta: 3 })],
    contextLoader: async () => makeContext(),
    configLoader: () => config,
    quoteStore: {
      create: async (document) => {
        savedQuote = document;
        return { ...document, _id: "eeeeeeeeeeeeeeeeeeeeeeee" };
      },
    },
    now: () => new Date("2026-01-01T00:00:00.000Z"),
  });
  const quote = await service.createQuote(
    "ffffffffffffffffffffffff",
    { addressId: "dddddddddddddddddddddddd", mode: "cart" }
  );
  assert.equal(quote.selectedCourier, null);
  assert.equal(quote.customerShippingCharge, 0);
  assert.equal(quote.quotedCourierCost.amount, 0);
  assert.equal(quote.quoteOnly, true);
  assert.equal(quote.reservationCreated, false);
  assert.equal(savedQuote.customerShippingCharge, 0);
  assert.equal(savedQuote.status, "quoted");
  assert.equal(
    new Date(quote.expiresAt).getTime(),
    new Date("2026-01-01T00:15:00.000Z").getTime()
  );
});

test("chargeable shipping fails closed when no verified customer rate is configured", async () => {
  const context = makeContext();
  context.items[0].product.shippingChargeType = "charge";
  context.items[0].product.shippingRequired = true;
  const service = createShippingService({
    providers: [makeProvider({ id: "delhivery", cost: 125, eta: 3 })],
    contextLoader: async () => context,
    configLoader: () => config,
  });
  await assert.rejects(
    () =>
      service.createQuote(
        "ffffffffffffffffffffffff",
        { addressId: "dddddddddddddddddddddddd", mode: "cart" }
      ),
    (error) =>
      error.code === "SHIPPING_CUSTOMER_RATE_NOT_CONFIGURED"
  );
});

test("shipping quote schema validates snapshots and exposes expiry indexes", async () => {
  const quote = new ShippingQuote({
    user: "ffffffffffffffffffffffff",
    request: {
      addressId: "dddddddddddddddddddddddd",
      mode: "cart",
    },
    destination: makeContext().destination,
    packagePlan: {
      packingMethod: "one_ready_to_ship_unit_per_package",
      packingNote: "Simple package plan.",
      packages: [],
    },
    customerShippingCharge: 0,
    quotedCourierCost: { amount: 0, currency: "INR" },
    inputFingerprint: "a".repeat(64),
    expiresAt: new Date("2026-01-01T00:15:00.000Z"),
  });
  await quote.validate();
  assert.ok(
    ShippingQuote.schema.indexes().some(
      ([index]) => index.user === 1 && index.createdAt === -1
    )
  );
  assert.ok(
    ShippingQuote.schema.indexes().some(
      ([index]) => index.expiresAt === 1 && index.status === 1
    )
  );
  assert.ok(
    ShippingQuote.schema.indexes().some(
      ([index]) => index.boundOrder === 1
    )
  );
});

test("free-shipping quote revalidation remains valid without a carrier quote", async () => {
  let savedQuote;
  const service = createShippingService({
    providers: [],
    contextLoader: async () => makeContext(),
    configLoader: () => config,
    quoteStore: {
      create: async (document) => {
        savedQuote = {
          ...document,
          _id: "eeeeeeeeeeeeeeeeeeeeeeee",
        };
        return savedQuote;
      },
      findOne: async () => savedQuote,
    },
    now: () => new Date("2026-01-01T00:00:00.000Z"),
  });
  const quote = await service.createQuote(
    "ffffffffffffffffffffffff",
    { addressId: "dddddddddddddddddddddddd", mode: "cart" }
  );
  assert.equal(quote.selectedCourier, null);
  const revalidated = await service.revalidateQuote(
    "ffffffffffffffffffffffff",
    "eeeeeeeeeeeeeeeeeeeeeeee"
  );
  assert.equal(revalidated.quote.customerShippingCharge, 0);
});

test("Delhivery default serviceability uses the verified staging PIN contract", async () => {
  let requestOptions;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_STAGING_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_TOKEN: " Token test-token ",
      DELHIVERY_EXPRESS_USERNAME: "account-username",
    },
    httpClient: async (options) => {
      requestOptions = options;
      return {
        data: {
          delivery_codes: [
            {
              postal_code: {
                city: "Kolkata",
                district: "Kolkata",
                state_code: "WB",
                pin: 700012,
                pickup: "Y",
                pre_paid: "Y",
                cod: "Y",
                is_oda: "N",
                center: [],
              },
            },
          ],
        },
      };
    },
  });
  assert.equal(adapter.getCapabilities().serviceability, true);
  assert.equal(adapter.getCapabilities().shipmentCreation, false);
  assert.deepEqual(
    await adapter.serviceability({
      destination: { postalCode: "700012" },
    }),
    {
      serviceable: true,
      reason: null,
      pinCode: "700012",
      city: "Kolkata",
      district: "Kolkata",
      state: "WB",
      prepaidSupported: true,
      codSupported: true,
      pickupSupported: true,
      outOfDeliveryArea: false,
      provider: "delhivery",
      metadata: { deliveryCodeCount: 1, centerCount: 0 },
    }
  );
  assert.equal(requestOptions.method, "GET");
  assert.equal(
    requestOptions.url,
    "https://staging-express.delhivery.com/c/api/pin-codes/json/"
  );
  assert.deepEqual(requestOptions.params, { filter_codes: "700012" });
  assert.equal(
    requestOptions.headers.Authorization,
    "Token test-token"
  );
  assert.equal(requestOptions.maxRedirects, 0);
});

test("Delhivery serviceability validates PINs before making a request", async () => {
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_TOKEN: "test-token",
    },
    httpClient: async () => {
      requestCount += 1;
    },
  });
  for (const postalCode of ["012345", "12345", "12AB56", "1234567"]) {
    await assert.rejects(
      adapter.serviceability({
        destination: { postalCode },
      }),
      { code: "SHIPPING_PIN_INVALID" }
    );
  }
  assert.equal(requestCount, 0);
});

test("Delhivery empty and malformed PIN responses fail safely", async () => {
  const createAdapter = (data) =>
    createDelhiveryAdapter({
      env: {
        DELHIVERY_EXPRESS_API_ENV: "staging",
        DELHIVERY_EXPRESS_TOKEN: "test-token",
      },
      httpClient: async () => ({ data }),
    });

  assert.deepEqual(
    await createAdapter({ delivery_codes: [] }).serviceability({
      destination: { postalCode: "700012" },
    }),
    {
      serviceable: false,
      reason: "Delhivery returned no serviceability record for this PIN.",
      pinCode: "700012",
      city: null,
      district: null,
      state: null,
      prepaidSupported: null,
      codSupported: null,
      pickupSupported: null,
      outOfDeliveryArea: null,
      provider: "delhivery",
      metadata: { deliveryCodeCount: 0 },
    }
  );

  await assert.rejects(
    createAdapter({
      delivery_codes: [{}],
    }).serviceability({ destination: { postalCode: "700012" } }),
    { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
  );
  await assert.rejects(
    createAdapter({
      delivery_codes: [
        {
          postal_code: {
            pin: 700013,
            pickup: "Y",
            pre_paid: "Y",
            cod: "N",
            is_oda: "N",
          },
        },
      ],
    }).serviceability({ destination: { postalCode: "700012" } }),
    { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
  );
  await assert.rejects(
    createAdapter({
      delivery_codes: [
        {
          postal_code: {
            pin: 700012,
            pickup: "Y",
            pre_paid: "unknown",
            cod: "N",
            is_oda: "N",
          },
        },
      ],
    }).serviceability({ destination: { postalCode: "700012" } }),
    { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
  );
  await assert.rejects(
    createAdapter({}).serviceability({
      destination: { postalCode: "700012" },
    }),
    { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
  );
});

test("Delhivery serviceability requires prepaid, pickup, and non-ODA eligibility", async () => {
  const postalCode = {
    city: "Kolkata",
    district: "Kolkata",
    state_code: "WB",
    pin: 700012,
    pickup: "Y",
    pre_paid: "Y",
    cod: "N",
    is_oda: "N",
    center: [],
  };
  const getResult = async (overrides) =>
    createDelhiveryAdapter({
      env: {
        DELHIVERY_EXPRESS_API_ENV: "staging",
        DELHIVERY_EXPRESS_TOKEN: "test-token",
      },
      httpClient: async () => ({
        data: {
          delivery_codes: [
            { postal_code: { ...postalCode, ...overrides } },
          ],
        },
      }),
    }).serviceability({ destination: { postalCode: "700012" } });

  const prepaidUnsupported = await getResult({ pre_paid: "N" });
  assert.equal(prepaidUnsupported.serviceable, false);
  assert.equal(prepaidUnsupported.prepaidSupported, false);

  const pickupUnsupported = await getResult({ pickup: "N" });
  assert.equal(pickupUnsupported.serviceable, false);
  assert.equal(pickupUnsupported.pickupSupported, false);

  const oda = await getResult({ is_oda: "Y" });
  assert.equal(oda.serviceable, false);
  assert.equal(oda.outOfDeliveryArea, true);

  const prepaidOnlyStore = await getResult({ cod: "N" });
  assert.equal(prepaidOnlyStore.serviceable, true);
  assert.equal(prepaidOnlyStore.codSupported, false);
});

test("provider-independent serviceability keeps normalized Delhivery details", async () => {
  const provider = makeProvider({ id: "delhivery" });
  provider.serviceability = async () => ({
    serviceable: true,
    reason: null,
    pinCode: "700012",
    city: "Kolkata",
    district: "Kolkata",
    state: "WB",
    prepaidSupported: true,
    codSupported: true,
    pickupSupported: true,
    outOfDeliveryArea: false,
    provider: "delhivery",
    metadata: { deliveryCodeCount: 1, centerCount: 0 },
  });
  const result = await checkProviderServiceability(
    [provider],
    [{ warehouse: warehouseA, packages: [] }],
    { postalCode: "700012" }
  );
  assert.equal(result.providers[0].serviceable, true);
  assert.equal(result.providers[0].pinCode, "700012");
  assert.equal(result.providers[0].prepaidSupported, true);
  assert.equal(result.providers[0].outOfDeliveryArea, false);
  assert.equal(result.providers[0].checks[0].provider, "delhivery");
});

test("Delhivery production serviceability uses its configured URL and Token authentication", async () => {
  let requestOptions;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "production",
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
        "https://track.delhivery.com",
      DELHIVERY_EXPRESS_STAGING_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_TOKEN: "production-test-token",
    },
    httpClient: async (options) => {
      requestOptions = options;
      return {
        data: {
          delivery_codes: [
            {
              postal_code: {
                city: "Kolkata",
                district: "Kolkata",
                state_code: "WB",
                pin: 700012,
                pickup: "Y",
                pre_paid: "Y",
                cod: "Y",
                is_oda: "N",
                center: [],
              },
            },
          ],
        },
      };
    },
  });
  assert.equal(adapter.getCapabilities().serviceability, true);
  assert.equal(
    adapter.getCapabilities().shipmentCreation,
    false
  );
  const result = await adapter.serviceability({
    destination: { postalCode: "700012" },
  });
  assert.equal(result.serviceable, true);
  assert.equal(requestOptions.method, "GET");
  assert.equal(
    requestOptions.url,
    "https://track.delhivery.com/c/api/pin-codes/json/"
  );
  assert.deepEqual(requestOptions.params, { filter_codes: "700012" });
  assert.equal(
    requestOptions.headers.Authorization,
    "Token production-test-token"
  );
  assert.equal(requestOptions.maxRedirects, 0);
});

test("Delhivery production keeps every non-serviceability operation blocked", async () => {
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "production",
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
        "https://track.delhivery.com",
      DELHIVERY_EXPRESS_TOKEN: "production-test-token",
    },
    httpClient: async () => {
      requestCount += 1;
    },
  });
  const capabilities = adapter.getCapabilities();
  assert.equal(capabilities.serviceability, true);
  assert.equal(capabilities.rateEstimation, false);
  assert.equal(capabilities.shipmentCreation, false);
  assert.equal(capabilities.shipmentReconciliation, false);
  assert.equal(capabilities.cancellation, false);
  assert.equal(capabilities.labelRetrieval, false);
  assert.equal(capabilities.tracking, false);

  await assert.rejects(
    adapter.rateEstimate({}),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );
  await assert.rejects(
    adapter.trackShipment({ awb: "TEST-WAYBILL" }),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );
  await assert.rejects(adapter.createShipment({}), {
    code: "SHIPPING_OPERATION_UNSUPPORTED",
  });
  assert.equal(requestCount, 0);
});

test("Delhivery operation-specific permissions deny operations without an environment entry", async () => {
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "production",
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
        "https://track.delhivery.com",
      DELHIVERY_EXPRESS_TOKEN: "production-test-token",
    },
    contract: {
      verified: true,
      allowedEnvironmentsByOperation: {
        serviceability: ["staging", "production"],
      },
      buildRateEstimateRequest: () => ({ method: "GET", path: "/" }),
      mapRateEstimateResponse: () => ({
        estimatedCost: 1,
        currency: "INR",
      }),
    },
    httpClient: async () => {
      requestCount += 1;
    },
  });
  assert.equal(adapter.getCapabilities().rateEstimation, false);
  await assert.rejects(adapter.rateEstimate({}), {
    code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED",
  });
  assert.equal(requestCount, 0);
});

test("Delhivery invalid production configuration never falls back to staging", async () => {
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "production",
      DELHIVERY_EXPRESS_STAGING_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_TOKEN: "production-test-token",
    },
    httpClient: async () => {
      requestCount += 1;
    },
  });
  assert.equal(adapter.getCapabilities().serviceability, false);
  await assert.rejects(
    adapter.serviceability({
      destination: { postalCode: "700012" },
    }),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );
  assert.equal(requestCount, 0);
});

test("Delhivery Express config requires its token and pins the documented staging host", () => {
  assert.throws(
    () =>
      getDelhiveryRuntimeConfig({
        DELHIVERY_API_ENV: "staging",
        DELHIVERY_API_TOKEN: "legacy-token",
      }),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );

  assert.equal(
    getDelhiveryRuntimeConfig({
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_TOKEN: "express-token",
    }).baseUrl,
    "https://staging-express.delhivery.com/"
  );

  assert.throws(
    () =>
      getDelhiveryRuntimeConfig({
        DELHIVERY_EXPRESS_API_BASE_URL: "https://api.example.test",
        DELHIVERY_EXPRESS_API_ENV: "staging",
        DELHIVERY_EXPRESS_TOKEN: "express-token",
      }),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );

  assert.equal(
    getDelhiveryRuntimeConfig({
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_TOKEN: "  raw-express-token \t",
    }).apiToken,
    "raw-express-token"
  );

  assert.equal(
    getDelhiveryRuntimeConfig({
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_TOKEN: " \t Token raw-express-token \t",
    }).apiToken,
    "raw-express-token"
  );
  assert.throws(
    () =>
      getDelhiveryRuntimeConfig({
        DELHIVERY_EXPRESS_API_ENV: "staging",
      }),
    {
      code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED",
      message: /DELHIVERY_EXPRESS_TOKEN/,
    }
  );
  for (const token of [
    "",
    " \t ",
    " Token ",
    "Token Token nested-prefix-token",
    "token\ninjected-token",
  ]) {
    assert.throws(
      () =>
        getDelhiveryRuntimeConfig({
          DELHIVERY_EXPRESS_API_ENV: "staging",
          DELHIVERY_EXPRESS_TOKEN: token,
        }),
      { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
    );
  }
});

test("Delhivery selects the URL configured for the selected environment", () => {
  const env = {
    DELHIVERY_EXPRESS_API_ENV: "staging",
    DELHIVERY_EXPRESS_TOKEN: "express-token",
    DELHIVERY_EXPRESS_STAGING_BASE_URL:
      "https://staging-express.delhivery.com",
    DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
      "https://track.delhivery.com",
  };
  assert.equal(
    getDelhiveryRuntimeConfig(env).baseUrl,
    "https://staging-express.delhivery.com/"
  );
  assert.equal(
    getDelhiveryRuntimeConfig({
      ...env,
      DELHIVERY_EXPRESS_API_ENV: "production",
    }).baseUrl,
    "https://track.delhivery.com/"
  );
  assert.throws(
    () =>
      getDelhiveryRuntimeConfig({
        ...env,
        DELHIVERY_EXPRESS_API_ENV: "staging",
        DELHIVERY_EXPRESS_STAGING_BASE_URL:
          "https://track.delhivery.com",
      }),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );
  assert.throws(
    () =>
      getDelhiveryRuntimeConfig({
        ...env,
        DELHIVERY_EXPRESS_API_ENV: "production",
        DELHIVERY_EXPRESS_PRODUCTION_BASE_URL: undefined,
      }),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );
});

test("Delhivery production config requires the documented HTTPS host", () => {
  const productionEnv = {
    DELHIVERY_EXPRESS_API_ENV: "production",
    DELHIVERY_EXPRESS_TOKEN: "raw-express-token",
  };
  assert.equal(
    getDelhiveryRuntimeConfig({
      ...productionEnv,
      DELHIVERY_EXPRESS_API_BASE_URL: "https://track.delhivery.com",
    }).baseUrl,
    "https://track.delhivery.com/"
  );
  for (const baseUrl of [
    "https://api.example.test",
    "http://track.delhivery.com",
    "https://staging-express.delhivery.com",
    "https://user:password@track.delhivery.com",
    "https://track.delhivery.com/?",
    "https://track.delhivery.com/#",
    "https://track.delhivery.com/api",
  ]) {
    assert.throws(
      () =>
        getDelhiveryRuntimeConfig({
          ...productionEnv,
          DELHIVERY_EXPRESS_API_BASE_URL: baseUrl,
        }),
      { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
    );
  }
  assert.throws(
    () =>
      getDelhiveryRuntimeConfig({
        ...productionEnv,
        DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
          "https://track.delhivery.com",
        DELHIVERY_EXPRESS_API_BASE_URL:
          "https://staging-express.delhivery.com",
      }),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );
});

test("Delhivery HTTP timeouts are normalized", async () => {
  const env = {
    DELHIVERY_EXPRESS_API_BASE_URL:
      "https://staging-express.delhivery.com",
    DELHIVERY_EXPRESS_API_ENV: "staging",
    DELHIVERY_EXPRESS_TOKEN: "test-token",
    SHIPPING_PROVIDER_TIMEOUT_MS: "1000",
  };
  const contract = {
    verified: true,
    buildServiceabilityRequest: () => ({
      method: "POST",
      path: ".",
    }),
    buildRateEstimateRequest: () => ({
      method: "POST",
      path: ".",
    }),
    mapServiceabilityResponse: () => ({ serviceable: true }),
    mapRateEstimateResponse: () => ({
      estimatedCost: 10,
      currency: "INR",
    }),
  };
  const adapter = createDelhiveryAdapter({
    env,
    contract,
    httpClient: async () => {
      const error = new Error("timeout");
      error.code = "ECONNABORTED";
      throw error;
    },
  });
  await assert.rejects(
    adapter.serviceability({}),
    { code: "SHIPPING_PROVIDER_TIMEOUT" }
  );
});

test("Delhivery authentication failures are normalized without provider details", async () => {
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_TOKEN: "server-only-test-token",
      DELHIVERY_EXPRESS_USERNAME: "account-username",
    },
    contract: {
      verified: true,
      buildServiceabilityRequest: () => ({
        method: "GET",
        path: "/c/api/pin-codes/json/",
        params: { filter_codes: "816108" },
      }),
      mapServiceabilityResponse: () => ({ serviceable: true }),
    },
    httpClient: async (options) => {
      requestCount += 1;
      assert.equal(
        options.headers.Authorization,
        "Token server-only-test-token"
      );
      assert.equal(
        options.url,
        "https://staging-express.delhivery.com/c/api/pin-codes/json/"
      );
      assert.deepEqual(options.params, { filter_codes: "816108" });
      assert.equal(options.maxRedirects, 0);
      const error = new Error("provider details must not escape");
      error.response = {
        status: 401,
        data: { detail: "server-only-test-token" },
      };
      throw error;
    },
  });
  await assert.rejects(
    adapter.serviceability({ destination: { postalCode: "816108" } }),
    (error) => {
      assert.equal(error.code, "SHIPPING_PROVIDER_AUTH_FAILED");
      assert.equal(error.message.includes("server-only-test-token"), false);
      return true;
    }
  );
  assert.equal(requestCount, 1);
});

test("Delhivery redirects are sanitized and never followed or retried", async () => {
  const rawToken = "server-only-test-token";
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_TOKEN: rawToken,
    },
    contract: {
      verified: true,
      buildServiceabilityRequest: () => ({
        method: "GET",
        path: "/c/api/pin-codes/json/",
        params: { filter_codes: "700012" },
      }),
      mapServiceabilityResponse: () => ({ serviceable: true }),
    },
    httpClient: async (options) => {
      requestCount += 1;
      assert.equal(options.maxRedirects, 0);
      const error = new Error(`request failed with ${rawToken}`);
      error.config = {
        headers: { Authorization: `Token ${rawToken}` },
        url: `${options.url}?credential=${rawToken}`,
      };
      error.response = {
        status: 302,
        headers: {
          location:
            "https://redirect.example.test/new-path?credential=redirect-secret",
        },
      };
      throw error;
    },
  });

  await assert.rejects(
    adapter.serviceability({ destination: { postalCode: "700012" } }),
    (error) => {
      assert.equal(error.code, "SHIPPING_PROVIDER_REDIRECTED");
      assert.equal(error.statusCode, 502);
      assert.match(error.message, /HTTP 302/);
      assert.match(error.message, /redirect\.example\.test/);
      assert.equal(error.message.includes(rawToken), false);
      assert.equal(error.message.includes("redirect-secret"), false);
      assert.equal(error.message.includes("credential"), false);
      assert.equal(error.message.includes("/new-path"), false);
      assert.equal(error.config, undefined);
      assert.equal(error.response, undefined);
      return true;
    }
  );
  assert.equal(requestCount, 1);
});

test("Delhivery tracking uses the documented staging waybill request and rejects unknown response schemas", async () => {
  let requestOptions;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_TOKEN: "test-token",
    },
    httpClient: async (options) => {
      requestOptions = options;
      return { data: {} };
    },
  });

  await assert.rejects(
    adapter.trackShipment({ awb: "TEST-ONLY-WAYBILL" }),
    (error) => {
      assert.equal(error.code, "SHIPPING_PROVIDER_RESPONSE_UNSUPPORTED");
      assert.match(error.message, /response mapping is unsupported/i);
      return true;
    }
  );
  assert.equal(requestOptions.method, "GET");
  assert.equal(
    requestOptions.url,
    "https://staging-express.delhivery.com/api/v1/packages/json/"
  );
  assert.deepEqual(requestOptions.params, {
    waybill: "TEST-ONLY-WAYBILL",
  });
  assert.equal(
    requestOptions.headers.Authorization,
    "Token test-token"
  );
  assert.equal(requestOptions.maxRedirects, 0);
});

test("Delhivery tracking requires a waybill and redacts provider authentication failures", async () => {
  let requestCount = 0;
  const rawToken = "test-only-token";
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_TOKEN: rawToken,
    },
    httpClient: async () => {
      requestCount += 1;
      const error = new Error(rawToken);
      error.response = {
        status: 401,
        data: { detail: rawToken },
      };
      throw error;
    },
  });

  await assert.rejects(
    adapter.trackShipment({ awb: " " }),
    { code: "SHIPPING_TRACKING_WAYBILL_INVALID" }
  );
  assert.equal(requestCount, 0);

  await assert.rejects(
    adapter.trackShipment({ awb: "TEST-ONLY-WAYBILL" }),
    (error) => {
      assert.equal(error.code, "SHIPPING_PROVIDER_AUTH_FAILED");
      assert.equal(error.message.includes(rawToken), false);
      return true;
    }
  );
  assert.equal(requestCount, 1);
});

test("Delhivery treats resolved redirect responses as sanitized errors", async () => {
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_TOKEN: "test-token",
    },
    contract: {
      verified: true,
      buildServiceabilityRequest: () => ({
        method: "GET",
        path: "/c/api/pin-codes/json/",
      }),
      mapServiceabilityResponse: () => ({ serviceable: true }),
    },
    httpClient: async () => ({
      status: 307,
      headers: {
        location: "http://insecure.example.test/?token=must-not-escape",
      },
    }),
  });

  await assert.rejects(adapter.serviceability({}), (error) => {
    assert.equal(error.code, "SHIPPING_PROVIDER_REDIRECTED");
    assert.match(error.message, /HTTP 307/);
    assert.equal(error.message.includes("insecure.example.test"), false);
    assert.equal(error.message.includes("must-not-escape"), false);
    return true;
  });
});

test("Delhivery shipment operations fail explicitly in this phase", async () => {
  const adapter = createDelhiveryAdapter();
  await assert.rejects(adapter.createShipment(), {
    code: "SHIPPING_OPERATION_UNSUPPORTED",
  });
  await assert.rejects(adapter.verifyTrackingWebhook(), {
    code: "SHIPPING_OPERATION_UNSUPPORTED",
  });
  assert.equal(adapter.getCapabilities().trackingWebhookVerification, false);
});

test("Delhivery mapper preserves invalid timestamps from an injected normalized fixture", () => {
  const contract = {
    mapTrackingResponse: () => ({
      status: "in_transit",
      events: [
        {
          status: "in_transit",
          occurredAt: "not-a-provider-timestamp",
        },
        {
          status: "picked_up",
          occurredAt: null,
        },
      ],
    }),
  };
  const result = mapTrackingResponse({}, contract);
  assert.equal(result.events[0].occurredAt, null);
  assert.equal(result.events[0].timestampIssue, "invalid");
  assert.equal(result.events[1].occurredAt, null);
  assert.equal(result.events[1].timestampIssue, "missing");
});

test("Delhivery adapter uses only injected verified shipment mappings", async () => {
  let requestOptions;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_TOKEN: "server-only-test-token",
      SHIPPING_PROVIDER_TIMEOUT_MS: "1000",
    },
    contract: {
      verified: true,
      buildShipmentRequest: (input, settings) => {
        assert.equal(input.idempotencyKey, "stable-reference");
        assert.equal(settings.environment, "staging");
        assert.equal(settings.apiToken, undefined);
        return {
          method: "POST",
          path: ".",
          headers: { authorization: "Bearer unexpected" },
        };
      },
      mapShipmentResponse: (response) => ({
        shipmentReference: response.reference,
        awb: response.awb,
      }),
    },
    httpClient: async (options) => {
      requestOptions = options;
      return {
        data: { reference: "provider-ref", awb: "provider-awb" },
      };
    },
  });
  assert.equal(adapter.getCapabilities().shipmentCreation, true);
  assert.equal(adapter.getCapabilities().tracking, false);
  assert.deepEqual(
    await adapter.createShipment({
      idempotencyKey: "stable-reference",
    }),
    {
      shipmentReference: "provider-ref",
      awb: "provider-awb",
      actualCourierCost: null,
    }
  );
  assert.equal(
    requestOptions.url,
    "https://staging-express.delhivery.com/"
  );
  assert.equal(
    requestOptions.headers.Authorization,
    "Token server-only-test-token"
  );
  assert.equal(requestOptions.timeout, 1000);
});

test("Delhivery cancellation reconciliation requires an explicit verified capability", () => {
  const env = {
    DELHIVERY_EXPRESS_API_BASE_URL:
      "https://staging-express.delhivery.com",
    DELHIVERY_EXPRESS_API_ENV: "staging",
    DELHIVERY_EXPRESS_TOKEN: "server-only-test-token",
  };
  const reconciliationContract = {
    verified: true,
    supportsCancellationReconciliation: true,
    buildReconciliationRequest: () => ({ method: "POST", path: "." }),
    mapReconciliationResponse: (response) => response,
  };
  const configuredAdapter = createDelhiveryAdapter({
    env,
    contract: reconciliationContract,
    httpClient: async () => ({ data: { status: "cancelled" } }),
  });
  const bookingOnlyAdapter = createDelhiveryAdapter({
    env,
    contract: {
      ...reconciliationContract,
      supportsCancellationReconciliation: false,
    },
    httpClient: async () => ({ data: { status: "cancelled" } }),
  });

  assert.equal(
    configuredAdapter.getCapabilities().cancellationReconciliation,
    true
  );
  assert.equal(
    bookingOnlyAdapter.getCapabilities().cancellationReconciliation,
    false
  );
  assert.deepEqual(
    mapReconciliationResponse({ status: "active" }, reconciliationContract),
    { status: "active", shipmentReference: null, awb: null }
  );
  assert.throws(
    () =>
      mapReconciliationResponse(
        { status: "cancelled", providerPayload: "not normalized" },
        {
          ...reconciliationContract,
          mapReconciliationResponse: () => ({ status: "still_unknown" }),
        }
      ),
    { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
  );
});
