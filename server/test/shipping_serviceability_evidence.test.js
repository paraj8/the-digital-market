const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createShippingService,
  loadCheckoutContext,
} = require("../src/modules/shipping/shipping_service");
const {
  normalizeIndianPinCode,
  fingerprintAddress,
  fingerprintOrderItems,
  hasValidOrderServiceabilityEvidence,
  isPhysicalOrder,
} = require("../src/modules/shipping/serviceability_evidence");
const {
  assertServiceabilityEvidenceRequired,
} = require("../src/modules/orders/order_services/order_creation_service");
const {
  preparePaymentServiceabilityEvidence,
  assertServiceabilityEvidenceForSettlement,
} = require("../src/modules/orders/order_service");
const Address = require("../src/modules/address/address_model");
const Cart = require("../src/modules/carts/cart_model");

const userId = "111111111111111111111111";
const addressId = "222222222222222222222222";
const productId = "333333333333333333333333";
const warehouseId = "444444444444444444444444";
const evidenceId = "555555555555555555555555";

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
  quoteTtlMinutes: 10,
  providerTimeoutMs: 1000,
  serviceabilityEvidenceTtlMinutes: 5,
  scoringWeights: { cost: 0.6, eta: 0.4, performance: 0 },
};

const createContext = () => {
  const product = {
    _id: productId,
    title: "Test parcel",
    inventoryMode: "warehouse",
    shippingRequired: true,
    weight: 2,
    length: 40,
    width: 20,
    height: 10,
  };
  const warehouse = {
    _id: warehouseId,
    name: "Primary",
    code: "PRIMARY",
    contactPerson: "Warehouse contact",
    phone: "0000000000",
    email: "",
    addressLine1: "1 Warehouse Road",
    addressLine2: "",
    city: "Kolkata",
    state: "West Bengal",
    postalCode: "700001",
    country: "India",
    isActive: true,
  };
  return {
    request: { addressId, mode: "cart" },
    destination: {
      fullName: "Customer",
      phone: "0000000000",
      addressLine1: "1 Customer Road",
      addressLine2: "",
      landmark: "",
      city: "Kolkata",
      state: "West Bengal",
      country: "India",
      postalCode: "700012",
      addressType: "home",
    },
    items: [
      {
        orderItemIndex: 0,
        product,
        productId,
        variantId: null,
        quantity: 1,
      },
    ],
    inventoryRows: [
      {
        product: productId,
        variantId: null,
        warehouse: warehouseId,
        quantity: 5,
        reservedQuantity: 0,
        isActive: true,
      },
    ],
    warehouses: [warehouse],
  };
};

const createEvidenceStore = () => {
  const records = [];
  return {
    records,
    findOne(filter) {
      const record = records.find((candidate) =>
        Object.entries(filter).every(([key, value]) => {
          if (key === "expiresAt") {
            return candidate.expiresAt > value.$gt;
          }
          return String(candidate[key]) === String(value);
        })
      );
      return {
        session() {
          return this;
        },
        lean() {
          return Promise.resolve(record || null);
        },
      };
    },
    async create(input) {
      const record = {
        _id: evidenceId,
        ...input,
      };
      records.push(record);
      return record;
    },
    async findOneAndUpdate(filter, update) {
      const record = records.find((candidate) =>
        Object.entries(filter).every(([key, value]) => {
          if (key === "expiresAt") {
            return candidate.expiresAt > value.$gt;
          }
          return String(candidate[key]) === String(value);
        })
      );
      if (!record) {
        return null;
      }
      Object.assign(record, update.$set);
      return record;
    },
  };
};

const makeDelhiveryProvider = (onCall = () => {}) => ({
  id: "delhivery",
  getCapabilities: () => ({}),
  async serviceability(input) {
    onCall(input);
    return {
      provider: "Delhivery",
      serviceable: true,
      reason: null,
      pinCode: String(input.destination.postalCode),
      city: "Kolkata",
      district: "Kolkata",
      state: "West Bengal",
      prepaidSupported: true,
      codSupported: true,
      pickupSupported: true,
      outOfDeliveryArea: false,
      metadata: { centerCount: 0 },
    };
  },
  async rateEstimate() {
    throw new Error("Serviceability must not request carrier rates.");
  },
  async createShipment() {},
  async reconcileShipment() {},
  async cancelShipment() {},
  async retrieveLabel() {},
  async trackShipment() {},
});

test("Indian PIN validation trims whitespace and rejects malformed values", () => {
  assert.equal(normalizeIndianPinCode(" 700012 "), "700012");
  for (const value of ["", "  ", "70001", "070001", "70001A"]) {
    assert.throws(
      () => normalizeIndianPinCode(value),
      { code: "SHIPPING_PIN_INVALID" }
    );
  }
});

test("saved addresses trim and validate Indian PIN codes", async () => {
  const address = new Address({
    user: userId,
    fullName: "Customer",
    phone: "0000000000",
    addressLine1: "1 Customer Road",
    city: "Kolkata",
    state: "West Bengal",
    postalCode: " 700012 ",
  });
  assert.equal(address.postalCode, "700012");
  await address.validate();

  const invalidAddress = new Address({
    user: userId,
    fullName: "Customer",
    phone: "0000000000",
    addressLine1: "1 Customer Road",
    city: "Kolkata",
    state: "West Bengal",
    postalCode: "70001",
  });
  await assert.rejects(invalidAddress.validate(), (error) =>
    Boolean(error.errors?.postalCode)
  );
});

test("checkout requires evidence for physical items but preserves digital-only orders", () => {
  const physicalItems = [{ product: { shippingRequired: true } }];
  const digitalItems = [{ product: { shippingRequired: false } }];
  assert.throws(
    () => assertServiceabilityEvidenceRequired(physicalItems, null),
    { code: "SHIPPING_SERVICEABILITY_EVIDENCE_REQUIRED" }
  );
  assert.doesNotThrow(() =>
    assertServiceabilityEvidenceRequired(digitalItems, null)
  );
});

test("digital-only serviceability does not require Delhivery or shipping configuration", async () => {
  const context = createContext();
  context.items[0].product.shippingRequired = false;
  let providerCalls = 0;
  const service = createShippingService({
    providers: [makeDelhiveryProvider(() => { providerCalls += 1; })],
    contextLoader: async (_customerId, request) => ({
      ...context,
      request,
    }),
    configLoader: () => {
      throw new Error("Digital-only validation must not load shipping config.");
    },
  });
  const result = await service.checkServiceability(userId, {
    addressId,
    mode: "cart",
  });
  assert.equal(result.shippingRequired, false);
  assert.equal(result.serviceable, true);
  assert.equal(providerCalls, 0);
});

test("physical PIN serviceability does not load package-planning configuration", async () => {
  const context = createContext();
  let providerCalls = 0;
  const evidenceStore = createEvidenceStore();
  const service = createShippingService({
    providers: [
      makeDelhiveryProvider((input) => {
        providerCalls += 1;
        assert.equal(input.destination.postalCode, "700012");
      }),
    ],
    contextLoader: async (_customerId, request) => ({
      ...context,
      request,
    }),
    serviceabilityEvidenceStore: evidenceStore,
    configLoader: () => {
      throw new Error("PIN serviceability must not load package configuration.");
    },
    evidenceTtlLoader: () => 5,
    now: () => new Date("2025-01-01T00:00:00.000Z"),
  });

  const result = await service.checkServiceability(userId, {
    addressId,
    mode: "cart",
  });
  assert.equal(result.serviceable, true);
  assert.equal(providerCalls, 1);
  assert.ok(result.serviceabilityEvidenceId);
  assert.equal(evidenceStore.records.length, 1);
  assert.equal(evidenceStore.records[0].pinCode, "700012");
});

test("checkout context runs address and cart reads sequentially with one transaction session", async () => {
  const originalAddressFindOne = Address.findOne;
  const originalCartFind = Cart.find;
  const session = {};
  let addressResolved = false;

  try {
    Address.findOne = () => ({
      lean() {
        return {
          async session(receivedSession) {
            assert.equal(receivedSession, session);
            await Promise.resolve();
            addressResolved = true;
            return {
              fullName: "Customer",
              phone: "0000000000",
              addressLine1: "1 Customer Road",
              addressLine2: "",
              landmark: "",
              city: "Kolkata",
              state: "West Bengal",
              country: "India",
              postalCode: "700012",
              addressType: "home",
            };
          },
        };
      },
    });

    Cart.find = () => ({
      sort() {
        return this;
      },
      populate() {
        return this;
      },
      lean() {
        return {
          async session(receivedSession) {
            assert.equal(receivedSession, session);
            assert.equal(addressResolved, true);
            return [{
              product: {
                _id: productId,
                title: "Test parcel",
                inventoryMode: "legacy",
                shippingRequired: true,
                isActive: true,
                variants: [],
              },
              variantId: null,
              quantity: 1,
            }];
          },
        };
      },
    });

    const context = await loadCheckoutContext(
      userId,
      { addressId, mode: "cart" },
      { session }
    );
    assert.equal(context.destination.postalCode, "700012");
    assert.equal(context.items.length, 1);
  } finally {
    Address.findOne = originalAddressFindOne;
    Cart.find = originalCartFind;
  }
});

test("serviceability evidence is cached and bound to the current address and cart", async () => {
  let context = createContext();
  let providerCalls = 0;
  const evidenceStore = createEvidenceStore();
  const service = createShippingService({
    providers: [
      makeDelhiveryProvider((input) => {
        providerCalls += 1;
        assert.equal(input.destination.postalCode, "700012");
      }),
    ],
    contextLoader: async (_customerId, request) => ({
      ...context,
      request,
    }),
    serviceabilityEvidenceStore: evidenceStore,
    configLoader: () => config,
    evidenceTtlLoader: () => config.serviceabilityEvidenceTtlMinutes,
    now: () => new Date("2025-01-01T00:00:00.000Z"),
  });
  const request = { addressId, mode: "cart" };

  const first = await service.checkServiceability(userId, request);
  const second = await service.checkServiceability(userId, request);
  assert.equal(first.serviceable, true);
  assert.equal(first.serviceabilityEvidenceId, evidenceId);
  assert.equal(second.serviceabilityEvidenceId, evidenceId);
  assert.equal(providerCalls, 1);
  assert.equal(evidenceStore.records.length, 1);

  const validated = await service.validateServiceabilityEvidenceForOrder(
    userId,
    evidenceId,
    request,
    { session: {} }
  );
  assert.equal(validated.evidence._id, evidenceId);

  context = {
    ...context,
    destination: {
      ...context.destination,
      addressLine1: "2 Customer Road",
    },
  };
  await assert.rejects(
    service.validateServiceabilityEvidenceForOrder(
      userId,
      evidenceId,
      request,
      { session: {} }
    ),
    { code: "SHIPPING_SERVICEABILITY_EVIDENCE_MISMATCH" }
  );

  context = createContext();
  context.items = [
    { ...context.items[0], quantity: 2 },
  ];
  await assert.rejects(
    service.validateServiceabilityEvidenceForOrder(
      userId,
      evidenceId,
      request,
      { session: {} }
    ),
    { code: "SHIPPING_SERVICEABILITY_EVIDENCE_MISMATCH" }
  );

  context = createContext();
  context.items[0].product.weight = 3;
  await assert.rejects(
    service.validateServiceabilityEvidenceForOrder(
      userId,
      evidenceId,
      request,
      { session: {} }
    ),
    { code: "SHIPPING_SERVICEABILITY_EVIDENCE_MISMATCH" }
  );

  context = createContext();
  const bound = await service.bindServiceabilityEvidenceToOrder({
    userId,
    evidenceId,
    orderId: "666666666666666666666666",
    inputFingerprint:
      evidenceStore.records[0].inputFingerprint,
    session: {},
  });
  assert.equal(bound.status, "bound");
  assert.equal(
    String(bound.boundOrder),
    "666666666666666666666666"
  );
  await assert.rejects(
    service.validateServiceabilityEvidenceForOrder(
      userId,
      evidenceId,
      request,
      { session: {} }
    ),
    { code: "SHIPPING_SERVICEABILITY_EVIDENCE_INVALID" }
  );
});

test("unserviceable Delhivery results never issue checkout evidence", async () => {
  for (const failedField of [
    { prepaidSupported: false },
    { pickupSupported: false },
    { outOfDeliveryArea: true },
  ]) {
    const evidenceStore = createEvidenceStore();
    const provider = makeDelhiveryProvider();
    provider.serviceability = async () => ({
      provider: "Delhivery",
      serviceable: false,
      reason: "Not serviceable.",
      pinCode: "700012",
      prepaidSupported: failedField.prepaidSupported ?? true,
      codSupported: true,
      pickupSupported: failedField.pickupSupported ?? true,
      outOfDeliveryArea: failedField.outOfDeliveryArea ?? false,
      metadata: {},
    });
    const service = createShippingService({
      providers: [provider],
      contextLoader: async (_customerId, request) => ({
        ...createContext(),
        request,
      }),
      serviceabilityEvidenceStore: evidenceStore,
      configLoader: () => config,
      evidenceTtlLoader: () => config.serviceabilityEvidenceTtlMinutes,
    });
    const result = await service.checkServiceability(userId, {
      addressId,
      mode: "cart",
    });
    assert.equal(result.serviceable, false);
    assert.equal(result.serviceabilityEvidenceId, undefined);
    assert.equal(evidenceStore.records.length, 0);
  }
});

test("expired evidence is not reused and cannot be bound", async () => {
  let currentTime = new Date("2025-01-01T00:00:00.000Z");
  const evidenceStore = createEvidenceStore();
  let providerCalls = 0;
  const service = createShippingService({
    providers: [makeDelhiveryProvider(() => { providerCalls += 1; })],
    contextLoader: async (_customerId, request) => ({
      ...createContext(),
      request,
    }),
    serviceabilityEvidenceStore: evidenceStore,
    configLoader: () => config,
    evidenceTtlLoader: () => config.serviceabilityEvidenceTtlMinutes,
    now: () => currentTime,
  });
  const request = { addressId, mode: "cart" };
  await service.checkServiceability(userId, request);
  currentTime = new Date("2025-01-01T00:06:00.000Z");
  const refreshed = await service.checkServiceability(userId, request);
  assert.equal(refreshed.serviceable, true);
  assert.equal(providerCalls, 2);
  assert.equal(evidenceStore.records.length, 2);
  await assert.rejects(
    service.validateServiceabilityEvidenceForOrder(
      userId,
      evidenceId,
      request,
      { session: {} }
    ),
    { code: "SHIPPING_SERVICEABILITY_EVIDENCE_EXPIRED" }
  );
});

test("persisted order evidence is bound to customer, destination, items, and verification window", () => {
  const items = [
    {
      product: productId,
      variantId: null,
      quantity: 1,
      inventoryMode: "warehouse",
      shippingRequired: true,
    },
  ];
  const destination = createContext().destination;
  const verifiedAt = new Date("2025-01-01T00:00:00.000Z");
  const order = {
    user: userId,
    shippingAddress: addressId,
    shippingDestination: destination,
    items,
    shippingServiceabilityEvidence: {
      providerId: "delhivery",
      customerId: userId,
      addressId,
      pinCode: "700012",
      serviceable: true,
      prepaidSupported: true,
      pickupSupported: true,
      outOfDeliveryArea: false,
      addressFingerprint: fingerprintAddress(destination),
      orderItemsFingerprint: fingerprintOrderItems(items),
      verifiedAt,
      boundAt: new Date("2025-01-01T00:01:00.000Z"),
      expiresAt: new Date("2025-01-01T00:05:00.000Z"),
    },
  };
  assert.equal(isPhysicalOrder(order), true);
  assert.equal(hasValidOrderServiceabilityEvidence(order), true);
  assert.equal(
    hasValidOrderServiceabilityEvidence({
      ...order,
      shippingAddress: "666666666666666666666666",
    }),
    false
  );
  assert.equal(
    hasValidOrderServiceabilityEvidence({
      ...order,
      shippingServiceabilityEvidence: {
        ...order.shippingServiceabilityEvidence,
        boundAt: new Date("2025-01-01T00:06:00.000Z"),
      },
    }),
    false
  );
});

test("payment attempts require persisted physical-order evidence and preserve digital orders", () => {
  const items = [
    {
      product: productId,
      variantId: null,
      quantity: 1,
      inventoryMode: "warehouse",
      shippingRequired: true,
    },
  ];
  const destination = createContext().destination;
  const order = {
    user: userId,
    shippingAddress: addressId,
    shippingDestination: destination,
    items,
    paymentProcessing: false,
  };
  assert.throws(
    () => preparePaymentServiceabilityEvidence(order, null),
    { code: "SHIPPING_SERVICEABILITY_EVIDENCE_REQUIRED" }
  );
  assert.equal(order.paymentProcessing, false);

  const verifiedAt = new Date();
  const evidence = preparePaymentServiceabilityEvidence(order, {
    providerId: "delhivery",
    customerId: userId,
    addressId,
    pinCode: "700012",
    serviceable: true,
    prepaidSupported: true,
    pickupSupported: true,
    outOfDeliveryArea: false,
    addressFingerprint: fingerprintAddress(destination),
    orderItemsFingerprint: fingerprintOrderItems(items),
    verifiedAt,
    expiresAt: new Date(verifiedAt.getTime() + 60_000),
  });

  test("captured legacy physical orders without evidence are routed to reconciliation", () => {
    const order = {
      user: userId,
      shippingAddress: addressId,
      shippingDestination: createContext().destination,
      items: [
        {
          product: productId,
          quantity: 1,
          shippingRequired: true,
        },
      ],
    };
    assert.throws(
      () => assertServiceabilityEvidenceForSettlement(order),
      { code: "ORDER_SERVICEABILITY_EVIDENCE_MISSING" }
    );
    assert.doesNotThrow(() =>
      assertServiceabilityEvidenceForSettlement({
        ...order,
        items: order.items.map((item) => ({
          ...item,
          shippingRequired: false,
        })),
      })
    );
  });
  assert.ok(evidence.boundAt instanceof Date);
  assert.equal(
    hasValidOrderServiceabilityEvidence({
      ...order,
      shippingServiceabilityEvidence: evidence,
    }),
    true
  );

  assert.equal(
    preparePaymentServiceabilityEvidence(
      {
        ...order,
        items: [{ ...items[0], shippingRequired: false }],
      },
      null
    ),
    null
  );
});
