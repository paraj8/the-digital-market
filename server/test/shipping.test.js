const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getShippingConfig,
  getServiceabilityEvidenceTtlMinutes,
  getDelhiveryRuntimeConfig,
  isShippingCheckoutEnabled,
} = require("../src/modules/shipping/shipping_config");
const {
  buildVerificationFingerprint,
} = require("../src/modules/shipping/measurement_verification");
const {
  buildPackingPolicyFingerprint,
} = require("../src/modules/shipping/shipping_packing_policy");
const {
  buildPackagingProfileFingerprint,
} = require("../src/modules/shipping/shipping_packaging_profile_verification");
const {
  buildWarehouseAllocationPreview,
} = require("../src/modules/shipping/warehouse_allocation_preview");
const {
  selectCourier,
} = require("../src/modules/shipping/courier_selection_service");
const {
  assertShippingQuoteFresh,
  createShippingService,
  buildSafePackagePlan,
  checkProviderServiceability,
  getProviderRates,
  prepareShippingInput,
  resolveShippingQuotePricing,
} = require("../src/modules/shipping/shipping_service");
const {
  assertCheckoutItemsMatchQuote,
  assertNoClientTotals,
  buildOrderShippingQuoteSnapshot,
} = require("../src/modules/orders/order_services/order_creation_service");
const {
  calculateOrderTotal,
} = require("../src/modules/orders/order_services/order_calculation_service");
const {
  toPaise,
  getRazorpayPaymentExpectation,
  providerPaymentMatchesOrder,
} = require("../src/modules/razorpay/razorpay_amount");
const {
  createDelhiveryAdapter,
  createDefaultExpressContract,
} = require("../src/modules/shipping/providers/delhivery/delhivery_adapter");
const {
  mapReconciliationResponse,
  mapTrackingResponse,
  buildDelhiveryShipmentRequest,
} = require("../src/modules/shipping/providers/delhivery/delhivery_mapper");
const {
  normalizeIndianPinCode,
  normalizeAddressPinCode,
} = require("../src/modules/shipping/serviceability_evidence");
const ShippingQuote = require("../src/modules/shipping/shipping_quote_model");
const Order = require("../src/modules/orders/order_model");
const delhiveryRateFixtures = require("./fixtures/delhivery_rate_responses.json");
const {
  validateShippingRequest,
  validatePinCodeServiceabilityRequest,
  validatePinCodeTransitEstimateRequest,
} = require("../src/modules/shipping/shipping_validation");
const {
  parseArguments,
  redact,
  runDiagnostics,
} = require("../src/scripts/delhivery_readonly_diagnostic");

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
  weightUnit: "kg",
  length: 40,
  width: 20,
  height: 10,
};
product.shippingMeasurementVerification = {
  status: "verified",
  source: "product",
  fingerprint: buildVerificationFingerprint({
    productId: product._id,
    source: "product",
    measurements: {
      weight: product.weight,
      length: product.length,
      width: product.width,
      height: product.height,
    },
    weightUnit: product.weightUnit,
  }),
};

const verifyVariantMeasurements = (variantProduct, variant) => {
  variant.weightUnit = "kg";
  variant.shippingMeasurementVerification = {
    status: "verified",
    source: "variant",
    fingerprint: buildVerificationFingerprint({
      productId: variantProduct._id,
      variantId: variant._id,
      source: "variant",
      measurements: {
        weight: variant.weight,
        length: variant.length,
        width: variant.width,
        height: variant.height,
      },
      weightUnit: variant.weightUnit,
    }),
  };
  return variant;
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

const makeShippingProfile = (overrides = {}) => {
  const profile = {
    id: "111111111111111111111111",
    _id: "111111111111111111111111",
    code: "DEFAULT",
    name: "Default parcel",
    type: "courier_bag",
    geometry: "flexible_bag",
    revision: 1,
    warehouseIds: [warehouseA._id],
    internalDimensionsCm: {
      lengthCm: 48,
      widthCm: 28,
      heightCm: 18,
    },
    externalDimensionsCm: {
      lengthCm: 50,
      widthCm: 30,
      heightCm: 20,
    },
    emptyPackagingWeightKg: 0.08,
    maxPayloadWeightKg: 10,
    compatiblePackingClasses: [],
    flexibleBagConstraints: {
      usableOpeningWidthCm: 25,
      usableBagLengthCm: 45,
      sealingAllowanceCm: 2,
      maximumFillThicknessCm: 15,
      maximumGirthCm: 110,
      externalDimensionAllowanceCm: {
        lengthCm: 0,
        widthCm: 0,
        heightCm: 0,
      },
    },
    allowSingleItemPacking: true,
    rotationPolicy: "fixed",
    stackingAllowed: true,
    isActive: true,
    isDefault: true,
    ...overrides,
  };
  profile.verifiedRevision = profile.revision;
  profile.verificationFingerprint =
    buildPackagingProfileFingerprint(profile);
  return profile;
};

const buildVerifiedPlan = (allocations, config, overrides = {}) => {
  const warehouseIds = [
    ...new Set(
      allocations.map((allocation) => String(allocation.warehouseId))
    ),
  ];
  const profile = makeShippingProfile({
    warehouseIds,
    ...overrides,
  });
  return buildSafePackagePlan(allocations, config, [profile]);
};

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
  packagingProfiles: [makeShippingProfile()],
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

test("PIN normalization accepts numeric, string, lean, and hydrated address snapshots", () => {
  assert.equal(normalizeIndianPinCode(816108), "816108");
  assert.equal(normalizeAddressPinCode({ postalCode: " 816108 " }), "816108");
  assert.equal(normalizeAddressPinCode({ postalCode: 816108 }), "816108");
  assert.equal(normalizeAddressPinCode({ pincode: "816108" }), "816108");

  const hydratedQuote = ShippingQuote.hydrate({
    destination: { postalCode: 816108 },
    allocations: [
      {
        warehouse: { postalCode: 361001 },
      },
    ],
  });
  assert.equal(
    normalizeAddressPinCode(hydratedQuote.destination),
    "816108"
  );
  assert.equal(
    normalizeAddressPinCode(hydratedQuote.allocations[0].warehouse),
    "361001"
  );

  for (const invalidPin of [
    undefined,
    null,
    "",
    "12345",
    "1234567",
    "12AB56",
    12345,
    12.5,
  ]) {
    assert.throws(
      () => normalizeIndianPinCode(invalidPin),
      { code: "SHIPPING_PIN_INVALID" }
    );
  }
});

test("Delhivery shipment builder validates and normalizes both destination and origin PINs", () => {
  const input = {
    destination: {
      fullName: "Test Customer",
      phone: "5550100",
      addressLine1: "1 Test Road",
      city: "Destination City",
      state: "Destination State",
      country: "India",
      postalCode: 816108,
    },
    warehouse: {
      warehouseName: "Jamnagar",
      contactPerson: "Warehouse Contact",
      phone: "5550101",
      addressLine1: "10 Depot Road",
      city: "Jamnagar",
      state: "Gujarat",
      country: "India",
      postalCode: "361001",
      pickupLocationName: "Jamnagar",
    },
    providerOrderReference: "dlv_test_reference",
    packages: [
      {
        actualWeightKg: 0.149,
        lengthCm: 18,
        widthCm: 16,
        heightCm: 4,
      },
    ],
    declaredAmount: 238.07,
    quantity: 1,
    productsDescription: "Test product",
    paymentMode: "prepaid",
  };
  const request = buildDelhiveryShipmentRequest(input);
  const payload = JSON.parse(
    new URLSearchParams(request.data).get("data")
  );
  assert.equal(payload.shipments[0].pin, 816108);
  assert.equal(payload.shipments[0].return_pin, 361001);

  const mismappedRateInput = {
    warehouse: { postalCode: "816108" },
    destination: { postalCode: "816108" },
    shippingMode: "S",
    shipmentStatus: "Delivered",
    paymentMode: "prepaid",
    packages: [{ chargeableWeightKg: 0.2304 }],
  };
  assert.equal(mismappedRateInput.origin?.postalCode, undefined);
  assert.throws(
    () =>
      createDefaultExpressContract({
        rateCurrency: "INR",
      }).buildRateEstimateRequest(mismappedRateInput),
    { code: "SHIPPING_PIN_INVALID" }
  );

  assert.throws(
    () =>
      buildDelhiveryShipmentRequest({
        ...input,
        destination: { ...input.destination, postalCode: "12AB56" },
      }),
    { code: "SHIPPING_PIN_INVALID" }
  );
  assert.throws(
    () =>
      buildDelhiveryShipmentRequest({
        ...input,
        warehouse: { ...input.warehouse, postalCode: undefined },
      }),
    { code: "SHIPPING_PIN_INVALID" }
  );
});

test("public PIN serviceability validation accepts only a valid PIN code", () => {
  assert.deepEqual(
    validatePinCodeServiceabilityRequest({ pinCode: "700012" }),
    { pinCode: "700012" }
  );
  assert.throws(
    () => validatePinCodeServiceabilityRequest({ pinCode: "070012" }),
    { code: "SHIPPING_PIN_INVALID" }
  );
  assert.throws(
    () =>
      validatePinCodeServiceabilityRequest({
        pinCode: "700012",
        weight: 10,
      }),
    { code: "SHIPPING_REQUEST_INVALID" }
  );
});

test("PIN transit estimate validation accepts only server-resolvable product or cart context", () => {
  const validProduct = {
    pinCode: "700012",
    productId: "aaaaaaaaaaaaaaaaaaaaaaaa",
    variantId: "eeeeeeeeeeeeeeeeeeeeeeee",
    quantity: 2,
  };
  assert.deepEqual(
    validatePinCodeTransitEstimateRequest(validProduct, "product"),
    {
      pinCode: "700012",
      selection: {
        mode: "product",
        productId: validProduct.productId,
        variantId: validProduct.variantId,
        quantity: 2,
      },
    }
  );
  assert.deepEqual(
    validatePinCodeTransitEstimateRequest(
      { pinCode: "700012" },
      "cart"
    ),
    { pinCode: "700012", selection: { mode: "cart" } }
  );
  for (const invalid of [
    { ...validProduct, weight: 5 },
    { ...validProduct, variantId: "not-an-id" },
    { ...validProduct, quantity: 0 },
    { pinCode: "700012", productId: validProduct.productId },
  ]) {
    assert.throws(
      () => validatePinCodeTransitEstimateRequest(invalid, "product"),
      { code: "SHIPPING_REQUEST_INVALID" }
    );
  }
});

test("public PIN serviceability uses only a configured Delhivery provider", async () => {
  let providerInput;
  const service = createShippingService({
    providers: [
      {
        id: "delhivery",
        getCapabilities: () => ({ serviceability: true }),
        serviceability: async (input) => {
          providerInput = input;
          return {
            serviceable: true,
            pinCode: "700012",
            reason: null,
          };
        },
      },
    ],
  });
  assert.deepEqual(
    await service.checkPinCodeServiceability("700012"),
    {
      providerId: "delhivery",
      serviceable: true,
      pinCode: "700012",
      reason: null,
    }
  );
  assert.deepEqual(providerInput, {
    destination: { postalCode: "700012" },
  });

  const unavailableService = createShippingService({
    providers: [
      {
        id: "delhivery",
        getCapabilities: () => ({ serviceability: false }),
      },
    ],
  });
  await assert.rejects(
    unavailableService.checkPinCodeServiceability("700012"),
    { code: "SHIPPING_SERVICEABILITY_UNAVAILABLE" }
  );
});

const createTransitEstimateTestContext = ({
  items = [
    {
      orderItemIndex: 0,
      product: { ...product },
      productId: product._id,
      variantId: null,
      quantity: 1,
    },
  ],
  inventoryRows = [
    {
      product: product._id,
      variantId: null,
      warehouse: warehouseA._id,
      quantity: 5,
      reservedQuantity: 0,
      isActive: true,
    },
  ],
  warehouses = [warehouseA],
} = {}) => ({ items, inventoryRows, warehouses });

const makeTransitProvider = ({
  expectedTatModes = ["S"],
  serviceable = true,
  prepaidSupported = true,
  expectedTat = async () => ({ tatDays: 6 }),
} = {}) => ({
  id: "delhivery",
  getCapabilities: () => ({
    serviceability: true,
    expectedTat: true,
    expectedTatModes,
  }),
  async serviceability() {
    return {
      serviceable,
      prepaidSupported,
      pinCode: "700012",
      reason: null,
    };
  },
  expectedTat,
});

test("PIN transit estimates use selected variant quantity and the resolved warehouse origin", async () => {
  const variantId = "eeeeeeeeeeeeeeeeeeeeeeee";
  const selectedProduct = {
    ...product,
    variants: [{ _id: variantId, isActive: true }],
  };
  let contextRequest;
  let tatInput;
  const service = createShippingService({
    providers: [
      makeTransitProvider({
        expectedTat: async (input) => {
          tatInput = input;
          return { tatDays: 6 };
        },
      }),
    ],
    transitContextLoader: async (_userId, selection) => {
      contextRequest = selection;
      return createTransitEstimateTestContext({
        items: [{
          orderItemIndex: 0,
          product: selectedProduct,
          productId: product._id,
          variantId,
          quantity: 3,
        }],
        inventoryRows: [{
          product: product._id,
          variantId,
          warehouse: warehouseA._id,
          quantity: 5,
          reservedQuantity: 0,
          isActive: true,
        }],
      });
    },
  });

  const result = await service.checkPinCodeTransitEstimate(
    "700012",
    {
      mode: "product",
      productId: product._id,
      variantId,
      quantity: 3,
    }
  );
  assert.equal(contextRequest.variantId, variantId);
  assert.equal(contextRequest.quantity, 3);
  assert.equal(tatInput.origin.postalCode, warehouseA.postalCode);
  assert.equal(tatInput.destination.postalCode, "700012");
  assert.equal(tatInput.transportMode, "S");
  assert.deepEqual(result.estimates, [{
    warehouseId: "location-1",
    warehouseName: "Fulfilment location 1",
    status: "available",
    transportMode: "S",
    shippingMethod: "Surface",
    tatDays: 6,
  }]);
});

test("PIN transit estimate failure does not alter successful serviceability", async () => {
  const service = createShippingService({
    providers: [
      makeTransitProvider({
        expectedTat: async () => {
          throw Object.assign(new Error("provider unavailable"), {
            code: "SHIPPING_PROVIDER_UNAVAILABLE",
          });
        },
      }),
    ],
    transitContextLoader: async () =>
      createTransitEstimateTestContext(),
  });

  const serviceability = await service.checkPinCodeServiceability("700012");
  const transit = await service.checkPinCodeTransitEstimate(
    "700012",
    { mode: "product", productId: product._id, quantity: 1 }
  );
  assert.equal(serviceability.serviceable, true);
  assert.equal(transit.status, "unavailable");
  assert.equal(transit.estimates[0].reason, "provider_unavailable");
});

test("PIN transit estimates are skipped when prepaid serviceability fails", async () => {
  let tatCalls = 0;
  const service = createShippingService({
    providers: [
      makeTransitProvider({
        serviceable: false,
        prepaidSupported: false,
        expectedTat: async () => {
          tatCalls += 1;
          return { tatDays: 6 };
        },
      }),
    ],
    transitContextLoader: async () =>
      createTransitEstimateTestContext(),
  });

  const result = await service.checkPinCodeTransitEstimate(
    "700012",
    { mode: "product", productId: product._id, quantity: 1 }
  );
  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "serviceability_unavailable");
  assert.equal(tatCalls, 0);
});

test("PIN transit estimates are omitted for digital-only selections", async () => {
  let tatCalls = 0;
  const service = createShippingService({
    providers: [
      makeTransitProvider({
        expectedTat: async () => {
          tatCalls += 1;
          return { tatDays: 6 };
        },
      }),
    ],
    transitContextLoader: async () =>
      createTransitEstimateTestContext({
        items: [{
          orderItemIndex: 0,
          product: {
            ...product,
            isDigital: true,
            shippingRequired: false,
          },
          productId: product._id,
          variantId: null,
          quantity: 1,
        }],
        inventoryRows: [],
        warehouses: [],
      }),
  });

  const result = await service.checkPinCodeTransitEstimate(
    "700012",
    { mode: "product", productId: product._id, quantity: 1 }
  );
  assert.equal(result.reason, "no_physical_shipment");
  assert.equal(tatCalls, 0);
});

test("PIN transit estimate returns serviceability without an unreliable warehouse origin", async () => {
  let tatCalls = 0;
  const service = createShippingService({
    providers: [
      makeTransitProvider({
        expectedTat: async () => {
          tatCalls += 1;
          return { tatDays: 6 };
        },
      }),
    ],
    transitContextLoader: async () =>
      createTransitEstimateTestContext({
        warehouses: [{ ...warehouseA, postalCode: "invalid" }],
      }),
  });

  const result = await service.checkPinCodeTransitEstimate(
    "700012",
    { mode: "product", productId: product._id, quantity: 1 }
  );
  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "warehouse_origin_unavailable");
  assert.equal(
    result.estimates[0].reason,
    "warehouse_origin_unavailable"
  );
  assert.equal(tatCalls, 0);
});

test("PIN transit estimates expose only enabled Surface mode and reject malformed durations", async () => {
  let unsupportedCalls = 0;
  const unsupportedService = createShippingService({
    providers: [
      makeTransitProvider({
        expectedTatModes: ["E"],
        expectedTat: async () => {
          unsupportedCalls += 1;
          return { tatDays: 6 };
        },
      }),
    ],
    transitContextLoader: async () =>
      createTransitEstimateTestContext(),
  });
  const unsupported = await unsupportedService.checkPinCodeTransitEstimate(
    "700012",
    { mode: "product", productId: product._id, quantity: 1 }
  );
  assert.equal(unsupported.reason, "shipping_mode_unavailable");
  assert.equal(unsupportedCalls, 0);

  const malformedService = createShippingService({
    providers: [
      makeTransitProvider({
        expectedTat: async () => ({ tatDays: 0 }),
      }),
    ],
    transitContextLoader: async () =>
      createTransitEstimateTestContext(),
  });
  const malformed = await malformedService.checkPinCodeTransitEstimate(
    "700012",
    { mode: "product", productId: product._id, quantity: 1 }
  );
  assert.equal(malformed.status, "unavailable");
  assert.equal(
    malformed.estimates[0].reason,
    "provider_response_invalid"
  );
});

test("PIN transit estimates remain separate for multi-warehouse allocations", async () => {
  const service = createShippingService({
    providers: [
      makeTransitProvider({
        expectedTat: async ({ origin }) => ({
          tatDays: origin.postalCode === warehouseA.postalCode ? 3 : 6,
        }),
      }),
    ],
    transitContextLoader: async () =>
      createTransitEstimateTestContext({
        items: [{
          orderItemIndex: 0,
          product: { ...product },
          productId: product._id,
          variantId: null,
          quantity: 4,
        }],
        inventoryRows: [
          {
            product: product._id,
            variantId: null,
            warehouse: warehouseA._id,
            quantity: 2,
            reservedQuantity: 0,
            isActive: true,
          },
          {
            product: product._id,
            variantId: null,
            warehouse: warehouseB._id,
            quantity: 2,
            reservedQuantity: 0,
            isActive: true,
          },
        ],
        warehouses: [warehouseA, warehouseB],
      }),
  });

  const result = await service.checkPinCodeTransitEstimate(
    "700012",
    { mode: "cart" },
    "ffffffffffffffffffffffff"
  );
  assert.equal(result.status, "available");
  assert.deepEqual(
    result.estimates.map(({ warehouseId, tatDays }) => ({
      warehouseId,
      tatDays,
    })),
    [
      { warehouseId: "location-1", tatDays: 3 },
      { warehouseId: "location-2", tatDays: 6 },
    ]
  );
});

test("package planning prioritizes variant shipping measurements and quantity", () => {
  const variantId = "eeeeeeeeeeeeeeeeeeeeeeee";
  const variant = verifyVariantMeasurements(
    product,
    {
      _id: variantId,
      weight: 1.25,
      length: 12,
      width: 8,
      height: 5,
      isActive: true,
    }
  );
  const variantProduct = {
    ...product,
    variants: [variant],
  };
  const plan = buildVerifiedPlan(
    [{
      ...allocation(warehouseA, 2),
      product: variantProduct,
      variantId,
    }],
    config
  );
  assert.equal(plan.packages.length, 1);
  assert.equal(plan.packages[0].actualWeightKg, 2.58);
  assert.deepEqual(
    [
      plan.packages[0].lengthCm,
      plan.packages[0].widthCm,
      plan.packages[0].heightCm,
    ],
    [12, 16, 5]
  );
});

test("package planning requires explicit verification before using product fallback for variants", () => {
  const variantId = "ffffffffffffffffffffffff";
  const legacyVariant = {
    _id: variantId,
    isActive: true,
    shippingMeasurementVerification: {
      status: "verified",
      source: "product_fallback",
      fingerprint: buildVerificationFingerprint({
        productId: product._id,
        variantId,
        source: "product_fallback",
        measurements: {
          weight: product.weight,
          length: product.length,
          width: product.width,
          height: product.height,
        },
        weightUnit: product.weightUnit,
      }),
    },
  };
  const variantProduct = {
    ...product,
    variants: [legacyVariant],
  };
  const plan = buildVerifiedPlan(
    [{
      ...allocation(warehouseA, 1),
      product: variantProduct,
      variantId,
    }],
    config
  );
  assert.equal(plan.packages[0].actualWeightKg, 2.08);
  assert.equal(plan.packages[0].lengthCm, 40);
  assert.throws(
    () =>
      buildVerifiedPlan(
        [
          {
            ...allocation(warehouseA, 1),
            product: {
              ...product,
              variants: [{ _id: "abababababababababababab", isActive: true }],
            },
            variantId: "abababababababababababab",
          },
        ],
        config
      ),
    { code: "MEASUREMENTS_UNVERIFIED" }
  );
});

test("package planning validates measurements and calculates gross and volumetric weight", () => {
  const plan = buildVerifiedPlan([allocation(warehouseA, 1)], config);
  assert.equal(plan.packages.length, 1);
  assert.equal(plan.packages[0].actualWeightKg, 2.08);
  assert.deepEqual(
    [
      plan.packages[0].lengthCm,
      plan.packages[0].widthCm,
      plan.packages[0].heightCm,
    ],
    [40, 20, 10]
  );
  assert.equal(plan.packages[0].volumetricWeightKg, 1.6);
  assert.equal(plan.packages[0].chargeableWeightKg, 2.08);
  assert.match(plan.packingNote, /Bounded deterministic/);

  assert.throws(
    () =>
      buildVerifiedPlan(
        [
          {
            ...allocation(warehouseA, 1),
            product: { ...product, height: 0 },
          },
        ],
        config
      ),
    { code: "MEASUREMENTS_INVALID" }
  );
});

test("package planning splits allocations at verified carrier limits and enforces the cap", () => {
  const plan = buildVerifiedPlan(
    [allocation(warehouseA, 2), allocation(warehouseB, 1)],
    config
  );
  assert.equal(plan.packages.length, 3);
  assert.deepEqual(
    plan.packages.map((packageItem) => packageItem.warehouseId),
    [warehouseA._id, warehouseA._id, warehouseB._id]
  );
  assert.deepEqual(
    plan.packages.map((packageItem) => packageItem.quantity),
    [1, 1, 1]
  );
  assert.throws(
    () =>
      buildVerifiedPlan(
        [
          allocation(warehouseA, 1),
          allocation(warehouseA, 1),
          allocation(warehouseA, 1),
          allocation(warehouseB, 1),
          allocation(warehouseB, 1),
        ],
        { ...config, maxPackagesPerShipment: 4 }
      ),
    { code: "PACKAGE_LIMIT" }
  );
  assert.throws(
    () =>
      buildVerifiedPlan([allocation(warehouseA, 1)], {
        ...config,
        maxPackageLengthCm: 30,
      }),
    { code: "NO_GEOMETRIC_FIT" }
  );
  const weightSplit = buildVerifiedPlan(
    [allocation(warehouseA, 2)],
    {
      ...config,
      maxPackageWeightKg: 4.1,
    }
  );
  assert.equal(weightSplit.packages.length, 2);
  assert.deepEqual(
    weightSplit.packages.map((packageItem) => packageItem.quantity),
    [1, 1]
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
  const quoteConfig = {
    ...config,
    dimensionOverheadCm: 1,
    packagingWeightOverheadKg: 0.05,
  };
  const preparedInput = prepareShippingInput(baseContext, quoteConfig);
  const fingerprint = preparedInput.inputFingerprint;
  const savedQuote = {
    _id: quoteId,
    user: userId,
    request,
    status: "quoted",
    boundOrder: null,
    customerShippingCharge: 0,
    packagePlan: preparedInput.packagePlan,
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
      configLoader: () => ({
        ...config,
        dimensionOverheadCm: 1,
        packagingWeightOverheadKg: 0.05,
      }),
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

  const secondProductId = "cccccccccccccccccccccccc";
  const orderedItems = [
      { product: { _id: product._id }, variantId: null, quantity: 1 },
      { product: { _id: secondProductId }, variantId: null, quantity: 1 },
  ];
  assertCheckoutItemsMatchQuote(orderedItems, [
      { productId: product._id, variantId: null, quantity: 1 },
      { productId: secondProductId, variantId: null, quantity: 1 },
  ]);
  assert.throws(
      () =>
        assertCheckoutItemsMatchQuote(orderedItems, [
          { productId: secondProductId, variantId: null, quantity: 1 },
          { productId: product._id, variantId: null, quantity: 1 },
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

test("legacy orders can record shipping absorbed by the business without relabeling it free", async () => {
  const order = new Order({
    user: "ffffffffffffffffffffffff",
    shippingAddress: "dddddddddddddddddddddddd",
    items: [
      {
        product: "aaaaaaaaaaaaaaaaaaaaaaaa",
        title: "Chargeable shipping product",
        sku: "CHARGEABLE-1",
        price: 10,
        quantity: 1,
        subtotal: 10,
        shippingChargeType: "charge",
      },
    ],
    subtotal: 10,
    totalAmount: 10,
    shippingMethod: "included",
    shippingCharge: 0,
    customerShippingCharge: 0,
  });
  await order.validate();
  assert.equal(order.items[0].shippingChargeType, "charge");
  assert.equal(order.shippingMethod, "included");
  assert.equal(order.totalAmount, 10);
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
  assert.equal(quote.quotedCourierCost.amount, null);
  assert.equal(quote.quotedCourierCost.currency, null);
  assert.equal(quote.pricingPolicy.policy, "configured_free");
  assert.equal(quote.quoteOnly, true);
  assert.equal(quote.reservationCreated, false);
  assert.equal(savedQuote.customerShippingCharge, 0);
  assert.equal(savedQuote.status, "quoted");
  assert.equal(
    new Date(quote.expiresAt).getTime(),
    new Date("2026-01-01T00:15:00.000Z").getTime()
  );
});

test("chargeable shipping quote passes through an injected estimate and snapshots the variant package", async () => {
  const context = makeContext();
  const variantId = "eeeeeeeeeeeeeeeeeeeeeeee";
  const variant = verifyVariantMeasurements(product, {
    _id: variantId,
    weight: 1.25,
    length: 12,
    width: 8,
    height: 5,
    isActive: true,
  });
  context.items[0].product = {
    ...product,
    shippingChargeType: "charge",
    variants: [variant],
  };
  context.items[0].variantId = variantId;
  context.inventoryRows[0].variantId = variantId;
  let savedQuote;
  const provider = makeProvider({
    id: "mock-shipping-provider",
    cost: 125.25,
    eta: 3,
  });
  const service = createShippingService({
    providers: [provider],
    contextLoader: async () => context,
    configLoader: () => ({
      ...config,
      dimensionOverheadCm: 1,
      packagingWeightOverheadKg: 0.05,
    }),
    checkoutEnabled: () => true,
    quoteStore: {
      create: async (document) => {
        savedQuote = {
          ...document,
          _id: "eeeeeeeeeeeeeeeeeeeeeeee",
        };
        return savedQuote;
      },
    },
    now: () => new Date("2026-01-01T00:00:00.000Z"),
  });
  const quote = await service.createQuote(
    "ffffffffffffffffffffffff",
    { addressId: "dddddddddddddddddddddddd", mode: "cart" }
  );
  assert.equal(quote.selectedCourier, "mock-shipping-provider");
  assert.equal(quote.customerShippingCharge, 125.25);
  assert.deepEqual(quote.quotedCourierCost, {
    amount: 125.25,
    currency: "INR",
  });
  assert.deepEqual(quote.pricingPolicy, {
    policy: "courier_estimate_pass_through",
    version: 2,
    markupPaise: 0,
    carrierTaxTreatment: "unknown",
  });
  assert.equal(quote.packagePlan.packages.length, 1);
  assert.equal(quote.packagePlan.packages[0].variantId, variantId);
  assert.equal(quote.packagePlan.packages[0].actualWeightKg, 1.33);
  assert.equal(savedQuote.allocations[0].shippingChargeType, "charge");

  const pricing = resolveShippingQuotePricing(savedQuote);
  assert.equal(pricing.customerShippingCharge, 125.25);
  const totals = calculateOrderTotal({
    subtotal: 500,
    discount: 50,
    shippingCharge: pricing.customerShippingCharge,
  });
  assert.deepEqual(totals, {
    tax: 0,
    totalAmount: 575.25,
  });
  assert.equal(toPaise(totals.totalAmount), 57525);
  const snapshot = buildOrderShippingQuoteSnapshot(savedQuote, pricing);
  assert.equal(snapshot.customerShippingCharge, 125.25);
  assert.equal(snapshot.quotedCourierCost.amount, 125.25);
  assert.equal(snapshot.packages[0].variantId, variantId);
  assert.equal(snapshot.packageRateEstimates.length, 1);
  assert.equal(snapshot.packageRateEstimates[0].estimatedCostPaise, 12525);
  const order = new Order({
    user: "ffffffffffffffffffffffff",
    shippingAddress: "dddddddddddddddddddddddd",
    shippingQuote: savedQuote._id,
    shippingQuoteSnapshot: snapshot,
    shippingMethod: pricing.shippingMethod,
    customerShippingCharge: pricing.customerShippingCharge,
    shippingCharge: pricing.customerShippingCharge,
    subtotal: 500,
    totalAmount: totals.totalAmount,
  });
  await order.validate();
  assert.equal(order.shippingQuoteSnapshot.customerShippingCharge, 125.25);
  assert.deepEqual(
    getRazorpayPaymentExpectation({
      totalAmount: order.totalAmount,
    }),
    {
      amountPaise: 57525,
      currency: "INR",
      orderTotalPaise: 57525,
      matchesOrderTotal: true,
    }
  );

  const tamperedQuote = {
    ...savedQuote,
    customerShippingCharge: 0,
  };
  assert.throws(
    () => resolveShippingQuotePricing(tamperedQuote),
    { code: "SHIPPING_QUOTE_INVALID" }
  );
});

test("captured Delhivery rate flows through package planning, quote pricing and Razorpay amount", async () => {
  const context = makeContext();
  const measuredProduct = {
    ...product,
    weight: 0.25,
    length: 5,
    width: 5,
    height: 5,
    shippingChargeType: "charge",
    packagingType: "envelope",
    shippingClass: "light",
  };
  measuredProduct.shippingMeasurementVerification = {
    status: "verified",
    source: "product",
    fingerprint: buildVerificationFingerprint({
      productId: measuredProduct._id,
      source: "product",
      measurements: {
        weight: measuredProduct.weight,
        length: measuredProduct.length,
        width: measuredProduct.width,
        height: measuredProduct.height,
      },
      weightUnit: measuredProduct.weightUnit,
    }),
  };
  context.items[0].product = measuredProduct;
  const freeShippingProduct = {
    ...product,
    _id: "abababababababababababab",
    title: "Free-shipping item",
    shippingChargeType: "free",
    packagingType: "envelope",
    shippingClass: "light",
  };
  freeShippingProduct.shippingMeasurementVerification = {
    status: "verified",
    source: "product",
    fingerprint: buildVerificationFingerprint({
      productId: freeShippingProduct._id,
      source: "product",
      measurements: {
        weight: freeShippingProduct.weight,
        length: freeShippingProduct.length,
        width: freeShippingProduct.width,
        height: freeShippingProduct.height,
      },
      weightUnit: freeShippingProduct.weightUnit,
    }),
  };
  context.items.push({
    ...context.items[0],
    orderItemIndex: 1,
    product: freeShippingProduct,
    productId: freeShippingProduct._id,
  });
  context.inventoryRows.push({
    ...context.inventoryRows[0],
    product: freeShippingProduct._id,
    quantity: 5,
  });
  context.packagingProfiles = [
    makeShippingProfile({ emptyPackagingWeightKg: 0.000001 }),
  ];

  const env = {
    DELHIVERY_EXPRESS_API_ENV: "staging",
    DELHIVERY_EXPRESS_STAGING_BASE_URL:
      "https://staging-express.delhivery.com",
    DELHIVERY_EXPRESS_STAGING_TOKEN: "fixture-token",
    DELHIVERY_RATE_CONTRACT_VERIFIED: "true",
    DELHIVERY_RATE_CURRENCY: "INR",
  };
  const requestedWeights = [];
  const adapter = createDelhiveryAdapter({
    env,
    httpClient: async (options) => {
      requestedWeights.push(options.params.cgm);
      const fixture = delhiveryRateFixtures.reduce((closest, candidate) =>
        Math.abs(candidate.chargeableWeightGrams - options.params.cgm) <
        Math.abs(closest.chargeableWeightGrams - options.params.cgm)
          ? candidate
          : closest
      );
      assert.ok(fixture);
      return {
        data: fixture.response.map((rate) => ({
          ...rate,
          charged_weight: options.params.cgm,
        })),
      };
    },
  });
  const provider = {
    ...makeProvider({ id: "delhivery" }),
    id: "delhivery",
    getCapabilities: adapter.getCapabilities,
    serviceability: async () => ({ serviceable: true }),
    rateEstimate: adapter.rateEstimate,
  };
  let savedQuote;
  const service = createShippingService({
    providers: [provider],
    contextLoader: async () => context,
    configLoader: () => ({
      ...config,
      packagingWeightOverheadKg: 0,
      dimensionOverheadCm: 0,
    }),
    checkoutEnabled: () => true,
    quoteStore: {
      create: async (document) => {
        savedQuote = { ...document, _id: "eeeeeeeeeeeeeeeeeeeeeeee" };
        return savedQuote;
      },
    },
    now: () => new Date("2026-01-01T00:00:00.000Z"),
  });
  const quote = await service.createQuote(
    "ffffffffffffffffffffffff",
    { addressId: "dddddddddddddddddddddddd", mode: "cart" }
  );
  assert.equal(quote.packagePlan.packages.length, 2);
  assert.equal(
    quote.packagePlan.packages.filter(
      (packageItem) => packageItem.shippingChargeType === "charge"
    ).length,
    1
  );
  assert.equal(quote.packagePlan.packages[0].chargeableWeightKg, 0.250001);
  assert.deepEqual(requestedWeights.sort((a, b) => a - b), [251, 2001]);
  assert.equal(quote.customerShippingCharge, 65.98);
  assert.deepEqual(quote.quotedCourierCost, {
    amount: 271.44,
    currency: "INR",
  });
  assert.equal(savedQuote.packageRateEstimates.length, 2);
  assert.deepEqual(
    savedQuote.packageRateEstimates.map(
      (estimate) => estimate.customerShippingChargePaise
    ),
    [6598, 0]
  );

  const totals = calculateOrderTotal({
    subtotal: 100,
    discount: 0,
    shippingCharge: quote.customerShippingCharge,
  });
  assert.equal(toPaise(totals.totalAmount), 16598);
  assert.equal(
    getRazorpayPaymentExpectation({
      totalAmount: totals.totalAmount,
    }).amountPaise,
    16598
  );
  assert.equal(savedQuote.customerShippingCharge, 65.98);
});

test("chargeable quotes reject invalid rates and independently price each package", async () => {
  const createQuote = async ({
    provider,
    quantity = 1,
    splitWarehouses = false,
  } = {}) => {
    const context = makeContext();
    context.items[0].product.shippingChargeType = "charge";
    context.items[0].quantity = quantity;
    context.inventoryRows[0].quantity = 10;
    if (splitWarehouses) {
      context.inventoryRows[0].quantity = 1;
      context.inventoryRows[0].reservedQuantity = 0;
      context.inventoryRows.push({
        ...context.inventoryRows[0],
        warehouse: warehouseB._id,
        quantity: 1,
      });
      context.warehouses.push(warehouseB);
      context.packagingProfiles = [
        makeShippingProfile({
          warehouseIds: [warehouseA._id, warehouseB._id],
        }),
      ];
      context.packagingProfiles = [
        makeShippingProfile({
          warehouseIds: [warehouseA._id, warehouseB._id],
        }),
      ];
    }
    return createShippingService({
      providers: provider ? [provider] : [],
      contextLoader: async () => context,
      configLoader: () => config,
      checkoutEnabled: () => true,
      quoteStore: { create: async (document) => document },
    }).createQuote("ffffffffffffffffffffffff", {
      addressId: "dddddddddddddddddddddddd",
      mode: "cart",
    });
  };

  await assert.rejects(
    () =>
      createQuote({
        provider: {
          ...makeProvider({ id: "malformed", cost: 1.005 }),
        },
      }),
    { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
  );
  await assert.rejects(
    () =>
      createQuote({
        provider: makeProvider({
          id: "unavailable",
          serviceable: false,
        }),
      }),
    { code: "NO_ELIGIBLE_PROVIDER" }
  );
  await assert.rejects(
    () =>
      createQuote({
        provider: {
          ...makeProvider({ id: "provider-failure" }),
          rateEstimate: async () => {
            throw new Error("mock provider failure");
          },
        },
      }),
    { code: "SHIPPING_PROVIDER_UNAVAILABLE" }
  );

  const quantityQuote = await createQuote({
    provider: makeProvider({ id: "quantity-row" }),
    quantity: 2,
  });
  assert.equal(quantityQuote.packagePlan.packages.length, 2);
  assert.deepEqual(
    quantityQuote.packagePlan.packages.map((packageItem) => packageItem.quantity),
    [1, 1]
  );

  let packageRateCalls = 0;
  const multiplePackageQuote = await createQuote({
    provider: {
      ...makeProvider({ id: "multiple-chargeable-packages" }),
      rateEstimate: async () => {
        packageRateCalls += 1;
        return { estimatedCost: 10.01, currency: "INR" };
      },
    },
    quantity: 2,
    splitWarehouses: true,
  });
  assert.equal(multiplePackageQuote.packagePlan.packages.length, 2);
  assert.equal(packageRateCalls, 2);
  assert.equal(multiplePackageQuote.customerShippingCharge, 20.02);
});

test("equivalent verified profiles generate one package candidate and one provider request", async () => {
  const context = makeContext();
  context.items[0].product.shippingChargeType = "charge";
  context.inventoryRows[0].quantity = 5;
  context.packagingProfiles = [
    makeShippingProfile(),
    makeShippingProfile({
      id: "222222222222222222222222",
      _id: "222222222222222222222222",
      code: "EQUIVALENT",
      name: "Equivalent parcel",
      isDefault: false,
    }),
  ];
  let serviceabilityCalls = 0;
  let rateCalls = 0;
  const provider = {
    ...makeProvider({ id: "deduplicated-profiles" }),
    serviceability: async () => {
      serviceabilityCalls += 1;
      return { serviceable: true };
    },
    rateEstimate: async () => {
      rateCalls += 1;
      return { estimatedCost: 10, currency: "INR" };
    },
  };
  const quote = await createShippingService({
    providers: [provider],
    contextLoader: async () => context,
    configLoader: () => config,
    checkoutEnabled: () => true,
    quoteStore: { create: async (document) => document },
  }).createQuote("ffffffffffffffffffffffff", {
    addressId: "dddddddddddddddddddddddd",
    mode: "cart",
  });

  assert.equal(quote.packagePlan.packages.length, 1);
  assert.equal(serviceabilityCalls, 1);
  assert.equal(rateCalls, 1);
});

test("identical provider requests share one cached serviceability and rate call", async () => {
  let serviceabilityCalls = 0;
  let rateCalls = 0;
  const provider = {
    ...makeProvider({ id: "cached-provider" }),
    serviceability: async () => {
      serviceabilityCalls += 1;
      return { serviceable: true };
    },
    rateEstimate: async () => {
      rateCalls += 1;
      return { estimatedCost: 10, currency: "INR" };
    },
  };
  const group = {
    warehouseId: warehouseA._id,
    warehouseName: warehouseA.name,
    warehouseCode: warehouseA.code,
    warehouse: warehouseA,
    packages: [{
      packageNumber: 1,
      actualWeightKg: 0.25,
      volumetricWeightKg: 0.064,
      chargeableWeightKg: 0.25,
      lengthCm: 10,
      widthCm: 8,
      heightCm: 4,
    }],
  };
  const destination = {
    postalCode: "400001",
    city: "City C",
    state: "State C",
    country: "India",
  };
  const cache = new Map();
  await getProviderRates(
    [provider],
    [group],
    destination,
    5000,
    cache
  );
  await getProviderRates(
    [provider],
    [group],
    destination,
    5000,
    cache
  );
  assert.equal(serviceabilityCalls, 1);
  assert.equal(rateCalls, 1);
});

test("a failed package rate blocks the full quote and free-only carts remain unrated", async () => {
  const context = makeContext();
  context.items[0].product.shippingChargeType = "charge";
  context.items[0].quantity = 2;
  const provider = {
    ...makeProvider({ id: "package-rate-failure" }),
    rateEstimate: async (request) => {
      if (request.origin.postalCode === warehouseB.postalCode) {
        throw new Error("package rate unavailable");
      }
      return { estimatedCost: 12.34, currency: "INR" };
    },
  };
  context.inventoryRows[0].quantity = 1;
  context.inventoryRows[0].reservedQuantity = 0;
  context.inventoryRows.push({
    ...context.inventoryRows[0],
    warehouse: warehouseB._id,
    quantity: 1,
  });
  context.warehouses.push(warehouseB);
  context.packagingProfiles = [
    makeShippingProfile({
      warehouseIds: [warehouseA._id, warehouseB._id],
    }),
  ];
  await assert.rejects(
    () =>
      createShippingService({
        providers: [provider],
        contextLoader: async () => context,
        configLoader: () => config,
        checkoutEnabled: () => true,
        quoteStore: { create: async (document) => document },
      }).createQuote("ffffffffffffffffffffffff", {
        addressId: "dddddddddddddddddddddddd",
        mode: "cart",
      }),
    { code: "SHIPPING_PROVIDER_UNAVAILABLE" }
  );

  const freeContext = makeContext();
  const freeProvider = {
    ...makeProvider({ id: "not-called-for-free-cart" }),
    rateEstimate: async () => {
      throw new Error("free-only carts must not request a rate");
    },
  };
  freeContext.items[0].product.shippingChargeType = "free";
  const freeQuote = await createShippingService({
    providers: [freeProvider],
    contextLoader: async () => freeContext,
    configLoader: () => config,
    checkoutEnabled: () => true,
    quoteStore: { create: async (document) => document },
  }).createQuote("ffffffffffffffffffffffff", {
    addressId: "dddddddddddddddddddddddd",
    mode: "cart",
  });
  assert.equal(freeQuote.shippingMethod, "free");
  assert.equal(freeQuote.customerShippingCharge, 0);
});

test("zero courier rates remain distinct from unavailable estimates", async () => {
  const context = makeContext();
  context.items[0].product.shippingChargeType = "charge";
  const service = createShippingService({
    providers: [makeProvider({ id: "zero-rate", cost: 0 })],
    contextLoader: async () => context,
    configLoader: () => config,
    checkoutEnabled: () => true,
    quoteStore: { create: async (document) => document },
  });
  const quote = await service.createQuote(
    "ffffffffffffffffffffffff",
    { addressId: "dddddddddddddddddddddddd", mode: "cart" }
  );
  assert.equal(quote.customerShippingCharge, 0);
  assert.deepEqual(quote.quotedCourierCost, {
    amount: 0,
    currency: "INR",
  });
  assert.equal(
    quote.pricingPolicy.policy,
    "courier_estimate_pass_through"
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
    quotedCourierCost: { amount: null, currency: null },
    shippingMethod: "free",
    pricingPolicy: {
      policy: "configured_free",
      version: 1,
      markupPaise: 0,
      carrierTaxTreatment: "unknown",
    },
    inputFingerprint: "a".repeat(64),
    expiresAt: new Date("2026-01-01T00:15:00.000Z"),
  });
  await quote.validate();

  const chargeQuote = new ShippingQuote({
    user: "ffffffffffffffffffffffff",
    request: {
      addressId: "dddddddddddddddddddddddd",
      mode: "cart",
    },
    destination: makeContext().destination,
    packagePlan: {
      packingMethod: "one_ready_to_ship_unit_per_package",
      packingNote: "Simple package plan.",
      packages: [
        {
          packageNumber: 1,
          orderItemIndex: 0,
          productId: product._id,
          variantId: null,
          warehouseId: warehouseA._id,
          shippingChargeType: "charge",
          quantity: 1,
          actualWeightKg: 2.2,
          volumetricWeightKg: 1,
          chargeableWeightKg: 2.2,
          lengthCm: 41.5,
          widthCm: 21.5,
          heightCm: 11.5,
          volumeCm3: 10274.375,
        },
      ],
    },
    shippingMethod: "charge",
    pricingPolicy: {
      policy: "courier_estimate_pass_through",
      version: 1,
      markupPaise: 0,
      carrierTaxTreatment: "unknown",
    },
    customerShippingCharge: 125.25,
    quotedCourierCost: {
      amount: 125.25,
      currency: "INR",
    },
    inputFingerprint: "b".repeat(64),
    expiresAt: new Date("2026-01-01T00:15:00.000Z"),
  });
  await chargeQuote.validate();
  assert.equal(chargeQuote.customerShippingCharge, 125.25);

  const invalidPrecisionQuote = new ShippingQuote({
    ...chargeQuote.toObject(),
    customerShippingCharge: 1.005,
  });
  await assert.rejects(invalidPrecisionQuote.validate());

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

test("checkout quote uses the optimized controller and polybag stacking plan", async () => {
  const makeVerifiedProduct = (item) => {
    const policy = {
      consolidationMode: "compatible_class",
      combineWithOthers: true,
      requiresSeparatePackaging: false,
      compatibilityClass: "light",
      rotationPolicy: "fixed",
      stackingAllowed: true,
      maxStackLoadKg: 5,
      measurementBasis: "sellable_unit_excluding_outer_packaging",
    };
    policy.verification = {
      status: "verified",
      fingerprint: buildPackingPolicyFingerprint({
        policy,
        measurements: {
          weight: item.weight,
          length: item.length,
          width: item.width,
          height: item.height,
        },
      }),
    };
    const verified = {
      ...item,
      weightUnit: "kg",
      shippingChargeType: "charge",
      packingPolicy: policy,
      shippingMeasurementVerification: {
        status: "verified",
        source: "product",
        fingerprint: buildVerificationFingerprint({
          productId: item._id,
          source: "product",
          measurements: {
            weight: item.weight,
            length: item.length,
            width: item.width,
            height: item.height,
          },
          weightUnit: "kg",
        }),
      },
    };
    return verified;
  };

  const controller = makeVerifiedProduct({
    ...product,
    _id: "dddddddddddddddddddddddd",
    title: "Game controller",
    weight: 0.2,
    length: 10,
    width: 10,
    height: 10,
  });
  const polybag = makeVerifiedProduct({
    ...product,
    _id: "eeeeeeeeeeeeeeeeeeeeeeee",
    title: "Meesho 6x8 Transparent - Pack Of 100",
    weight: 0.099,
    length: 16,
    width: 14,
    height: 2,
  });
  const mismatchedProfile = {
    id: "profile-pack01",
    _id: "profile-pack01",
    code: "PACK01",
    name: "Verified carton",
    type: "courier_bag",
    geometry: "flexible_bag",
    revision: 1,
    verifiedRevision: 1,
    isActive: true,
    isDefault: true,
    warehouseIds: [warehouseA._id],
    compatiblePackingClasses: ["light"],
    allowSingleItemPacking: true,
    rotationPolicy: "fixed",
    stackingAllowed: true,
    internalDimensionsCm: {
      lengthCm: 55,
      widthCm: 55,
      heightCm: 55,
    },
    externalDimensionsCm: {
      lengthCm: 56,
      widthCm: 56,
      heightCm: 56,
    },
    emptyPackagingWeightKg: 0.05,
    maxPayloadWeightKg: 20,
    flexibleBagConstraints: {
      usableOpeningWidthCm: 55,
      usableBagLengthCm: 55,
      sealingAllowanceCm: 0,
      maximumFillThicknessCm: 55,
      maximumGirthCm: 200,
      externalDimensionAllowanceCm: {
        lengthCm: 2,
        widthCm: 2,
        heightCm: 2,
      },
    },
  };
  mismatchedProfile.verificationFingerprint =
    require("../src/modules/shipping/shipping_packaging_profile_service")
      .buildPackagingProfileFingerprint(mismatchedProfile);

  const context = makeContext();
  context.items = [
    {
      orderItemIndex: 0,
      product: controller,
      productId: controller._id,
      variantId: null,
      quantity: 1,
    },
    {
      orderItemIndex: 1,
      product: polybag,
      productId: polybag._id,
      variantId: null,
      quantity: 1,
    },
  ];
  context.inventoryRows = [
    {
      product: controller._id,
      variantId: null,
      warehouse: warehouseA._id,
      quantity: 5,
      reservedQuantity: 0,
      isActive: true,
    },
    {
      product: polybag._id,
      variantId: null,
      warehouse: warehouseA._id,
      quantity: 5,
      reservedQuantity: 0,
      isActive: true,
    },
  ];
  context.packagingProfiles = [mismatchedProfile];

  let requestedWeightKg = null;
  const provider = makeProvider({
    id: "delhivery",
    cost: 72.58,
  });
  provider.rateEstimate = async (providerInput) => {
    requestedWeightKg = Number(
      providerInput.packages?.[0]?.chargeableWeightKg
    );
    return {
      estimatedCost: 72.58,
      currency: "INR",
      estimatedDeliveryDays: null,
      historicalPerformance: null,
    };
  };
  let savedQuote;
  const service = createShippingService({
    providers: [provider],
    contextLoader: async () => context,
    configLoader: () => ({
      ...config,
      dimensionOverheadCm: 1,
      packagingWeightOverheadKg: 0.05,
    }),
    checkoutEnabled: () => true,
    quoteStore: {
      create: async (document) => {
        savedQuote = { ...document, _id: "eeeeeeeeeeeeeeeeeeeeeeee" };
        return savedQuote;
      },
    },
    now: () => new Date("2026-01-01T00:00:00.000Z"),
  });
  const quote = await service.createQuote(
    "ffffffffffffffffffffffff",
    { addressId: "dddddddddddddddddddddddd", mode: "cart" }
  );

  assert.equal(quote.packagePlan.packingPlanVersion, 3);
  assert.equal(quote.packagePlan.packages.length, 1);
  assert.deepEqual(
    [
      quote.packagePlan.packages[0].lengthCm,
      quote.packagePlan.packages[0].widthCm,
      quote.packagePlan.packages[0].heightCm,
    ],
    [18, 16, 14]
  );
  assert.equal(quote.packagePlan.packages[0].volumetricWeightKg, 4032 / 5000);
  assert.equal(quote.packagePlan.packages[0].chargeableWeightKg, 4032 / 5000);
  assert.equal(requestedWeightKg, 4032 / 5000);
  assert.equal(
    savedQuote.packagePlan.packages[0].packingStrategy,
    "verified_flexible_bag_envelope"
  );
  assert.equal(savedQuote.packagePlan.packages[0].placements.length, 2);
  assert.equal(savedQuote.packagePlan.packages[0].placements[1].zCm, 2);
});

test("Delhivery default serviceability uses the verified staging PIN contract", async () => {
  let requestOptions;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_STAGING_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: " Token test-token ",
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

test("Delhivery coalesces and caches PIN checks for five minutes", async () => {
  let now = 0;
  let requestCount = 0;
  let resolveResponse;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "test-token",
    },
    now: () => now,
    httpClient: async () => {
      requestCount += 1;
      return new Promise((resolve) => {
        resolveResponse = resolve;
      });
    },
  });
  const input = { destination: { postalCode: "700012" } };
  const first = adapter.serviceability(input);
  const duplicate = adapter.serviceability(input);
  assert.equal(requestCount, 1);
  resolveResponse({
    data: {
      delivery_codes: [
        {
          postal_code: {
            pin: 700012,
            pickup: "Y",
            pre_paid: "Y",
            cod: "N",
            is_oda: "N",
          },
        },
      ],
    },
  });
  const [firstResult, duplicateResult] = await Promise.all([
    first,
    duplicate,
  ]);
  assert.deepEqual(firstResult, duplicateResult);
  await adapter.serviceability(input);
  assert.equal(requestCount, 1);

  now += 5 * 60 * 1000 + 1;
  const refreshed = adapter.serviceability(input);
  assert.equal(requestCount, 2);
  resolveResponse({
    data: {
      delivery_codes: [
        {
          postal_code: {
            pin: 700012,
            pickup: "Y",
            pre_paid: "Y",
            cod: "N",
            is_oda: "N",
          },
        },
      ],
    },
  });
  await refreshed;
});

test("Delhivery enforces its configurable per-process PIN request budget", async () => {
  let now = 1000;
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "test-token",
      DELHIVERY_SERVICEABILITY_REQUEST_BUDGET: "1",
    },
    now: () => now,
    httpClient: async ({ params }) => {
      requestCount += 1;
      return {
        data: {
          delivery_codes: [
            {
              postal_code: {
                pin: Number(params.filter_codes),
                pickup: "Y",
                pre_paid: "Y",
                cod: "N",
                is_oda: "N",
              },
            },
          ],
        },
      };
    },
  });
  await adapter.serviceability({
    destination: { postalCode: "700012" },
  });
  await assert.rejects(
    adapter.serviceability({
      destination: { postalCode: "700013" },
    }),
    { code: "SHIPPING_PROVIDER_RATE_LIMITED" }
  );
  assert.equal(requestCount, 1);

  now += 5 * 60 * 1000;
  await adapter.serviceability({
    destination: { postalCode: "700013" },
  });
  assert.equal(requestCount, 2);
});

test("Delhivery documented TAT and rate builders require explicit verified inputs", () => {
  const contract = createDefaultExpressContract();
  assert.deepEqual(
    contract.buildExpectedTatRequest({
      origin: { postalCode: "122003" },
      destination: { postalCode: "136118" },
      transportMode: "S",
      expectedPickupDate: "2026-04-15 10:30",
    }),
    {
      method: "GET",
      path: "/api/dc/expected_tat",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      params: {
        origin_pin: "122003",
        destination_pin: "136118",
        mot: "S",
        expected_pickup_date: "2026-04-15 10:30",
      },
    }
  );
  assert.deepEqual(
    contract.buildRateEstimateRequest({
      origin: { postalCode: "110042" },
      destination: { postalCode: "110053" },
      shippingMode: "E",
      shipmentStatus: "Delivered",
      paymentMode: "prepaid",
      packages: [{ chargeableWeightKg: 0.75 }],
    }).params,
    {
      md: "E",
      ss: "Delivered",
      d_pin: "110053",
      o_pin: "110042",
      cgm: 750,
      pt: "Pre-paid",
    }
  );
  assert.throws(
    () =>
      contract.buildRateEstimateRequest({
        origin: { postalCode: "110042" },
        destination: { postalCode: "110053" },
        paymentMode: "prepaid",
        packages: [{ chargeableWeightKg: 0.75 }],
      }),
    { code: "DELHIVERY_RATE_CONTRACT_NOT_CONFIGURED" }
  );
  assert.equal(
    contract.buildRateEstimateRequest({
      origin: { postalCode: "110042" },
      destination: { postalCode: "110053" },
      shippingMode: "E",
      shipmentStatus: "Delivered",
      paymentMode: "prepaid",
      packages: [{ chargeableWeightKg: 0.7505 }],
    }).params.cgm,
    751
  );
  assert.throws(
    () =>
    contract.buildExpectedTatRequest({
      origin: { postalCode: "122003" },
      destination: { postalCode: "136118" },
      transportMode: "S",
      expectedPickupDate: "2026-02-31 10:30",
    }),
    { code: "DELHIVERY_TAT_PICKUP_DATE_INVALID" }
  );
});

test("Delhivery Expected TAT maps the verified response without deriving a delivery date", async () => {
  let requestOptions;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "production",
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
        "https://track.delhivery.com",
      DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "tat-test-token",
    },
    httpClient: async (options) => {
      requestOptions = options;
      return {
        status: 200,
        data: { success: true, msg: "", data: { tat: 6 } },
      };
    },
  });

  assert.deepEqual(
    await adapter.expectedTat({
      origin: { postalCode: "700012" },
      destination: { postalCode: "136118" },
      transportMode: "S",
    }),
    { tatDays: 6 }
  );
  assert.equal(requestOptions.method, "GET");
  assert.equal(
    requestOptions.url,
    "https://track.delhivery.com/api/dc/expected_tat"
  );
  assert.deepEqual(requestOptions.params, {
    origin_pin: "700012",
    destination_pin: "136118",
    mot: "S",
  });
  assert.equal(
    requestOptions.headers.Authorization,
    "Token tat-test-token"
  );
});

test("Delhivery Expected TAT rejects unsuccessful and malformed response payloads", async () => {
  const invalidResponses = [
    { success: false, msg: "unavailable", data: null },
    { success: true, data: {} },
    { success: true, data: { tat: "6" } },
    { success: true, data: { tat: -1 } },
  ];

  for (const data of invalidResponses) {
    const adapter = createDelhiveryAdapter({
      env: {
        DELHIVERY_EXPRESS_API_ENV: "production",
        DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
          "https://track.delhivery.com",
        DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "tat-test-token",
      },
      httpClient: async () => ({ status: 200, data }),
    });
    await assert.rejects(
      adapter.expectedTat({
        origin: { postalCode: "700012" },
        destination: { postalCode: "136118" },
        transportMode: "S",
      }),
      { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
    );
  }
});

test("Delhivery Expected TAT caches successful reads and enforces its request budget", async () => {
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "production",
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
        "https://track.delhivery.com",
      DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "tat-test-token",
      DELHIVERY_EXPECTED_TAT_REQUEST_BUDGET: "1",
    },
    httpClient: async () => {
      requestCount += 1;
      return {
        status: 200,
        data: { success: true, msg: "", data: { tat: 6 } },
      };
    },
  });
  const input = {
    origin: { postalCode: "700012" },
    destination: { postalCode: "136118" },
    transportMode: "S",
  };

  assert.deepEqual(await adapter.expectedTat(input), { tatDays: 6 });
  assert.deepEqual(await adapter.expectedTat(input), { tatDays: 6 });
  await assert.rejects(
    adapter.expectedTat({
      ...input,
      destination: { postalCode: "136117" },
    }),
    { code: "SHIPPING_PROVIDER_RATE_LIMITED" }
  );
  assert.equal(requestCount, 1);
});

test("Delhivery coalesces concurrent Expected TAT requests", async () => {
  let requestCount = 0;
  let resolveResponse;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "production",
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
        "https://track.delhivery.com",
      DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "tat-test-token",
    },
    httpClient: async () => {
      requestCount += 1;
      return new Promise((resolve) => {
        resolveResponse = resolve;
      });
    },
  });
  const input = {
    origin: { postalCode: "700012" },
    destination: { postalCode: "136118" },
    transportMode: "S",
  };
  const first = adapter.expectedTat(input);
  const duplicate = adapter.expectedTat(input);
  assert.equal(requestCount, 1);
  resolveResponse?.({
    status: 200,
    data: { success: true, msg: "", data: { tat: 6 } },
  });
  assert.deepEqual(await Promise.all([first, duplicate]), [
    { tatDays: 6 },
    { tatDays: 6 },
  ]);
});

test("Delhivery raw diagnostics are explicit, read-only, and redacted", async () => {
  let requestOptions;
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "production",
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
        "https://track.delhivery.com",
      DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "diagnostic-test-token",
      DELHIVERY_RATE_ESTIMATION_REQUEST_BUDGET: "1",
    },
    httpClient: async (options) => {
      requestCount += 1;
      requestOptions = options;
      return {
        status: 200,
        data: { data: "diagnostic response" },
      };
    },
  });
  assert.equal(adapter.getCapabilities().expectedTat, true);
  assert.deepEqual(
    await adapter.readOnlyDiagnostic("expectedTat", {
      origin: { postalCode: "122003" },
      destination: { postalCode: "136118" },
      transportMode: "S",
    }),
    {
      status: 200,
      data: { data: "diagnostic response" },
    }
  );
  assert.equal(requestOptions.method, "GET");
  assert.equal(
    requestOptions.url,
    "https://track.delhivery.com/api/dc/expected_tat"
  );
  assert.equal(
    requestOptions.headers.Authorization,
    "Token diagnostic-test-token"
  );
  const rateInput = {
    origin: { postalCode: "816108" },
    destination: { postalCode: "834001" },
    shippingMode: "S",
    shipmentStatus: "Delivered",
    paymentMode: "prepaid",
    packages: [{ chargeableWeightKg: 0.25 }],
  };
  assert.equal(adapter.getCapabilities().rateEstimation, false);
  const rateResponses = await Promise.all([
    adapter.readOnlyDiagnostic("rateEstimate", rateInput),
    adapter.readOnlyDiagnostic("rateEstimate", rateInput),
  ]);
  assert.deepEqual(rateResponses, [
    {
      status: 200,
      data: { data: "diagnostic response" },
    },
    {
      status: 200,
      data: { data: "diagnostic response" },
    },
  ]);
  assert.deepEqual(requestOptions.params, {
    md: "S",
    ss: "Delivered",
    d_pin: "834001",
    o_pin: "816108",
    cgm: 250,
    pt: "Pre-paid",
  });
  assert.equal(requestOptions.method, "GET");
  assert.equal(
    requestOptions.headers.Authorization,
    "Token diagnostic-test-token"
  );
  await adapter.readOnlyDiagnostic("rateEstimate", rateInput);
  assert.equal(requestCount, 2);
  await assert.rejects(
    adapter.readOnlyDiagnostic("rateEstimate", {
      ...rateInput,
      packages: [{ chargeableWeightKg: 0.5 }],
    }),
    { code: "SHIPPING_PROVIDER_RATE_LIMITED" }
  );
  assert.equal(requestCount, 2);
  await assert.rejects(adapter.rateEstimate(rateInput), {
    code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED",
  });
  assert.equal(requestCount, 2);
  await assert.rejects(
    adapter.readOnlyDiagnostic("createShipment", {}),
    { code: "SHIPPING_OPERATION_UNSUPPORTED" }
  );

  const safe = redact({
    apiToken: "must-not-be-revealed",
    note: "Authorization: Token must-not-be-revealed",
  });
  assert.equal(safe.apiToken, "[redacted]");
  assert.equal(safe.note.includes("must-not-be-revealed"), false);
  const safeCenters = redact({
    center: [{ cn: "private center", u: "private user" }],
  });
  assert.deepEqual(safeCenters.center, {
    count: 1,
    entries: "[redacted]",
  });
});

test("Delhivery diagnostics require explicit production and read-only inputs", async () => {
  const args = [
    "--execute-read-only",
    "--environment",
    "production",
    "--operations",
    "serviceability,expectedTat",
    "--pins",
    "834001,110001,400001,700001,560001,600001",
    "--origin-pin",
    "122003",
    "--destination-pin",
    "136118",
    "--transport-mode",
    "S",
  ];
  assert.deepEqual(parseArguments(args), {
    environment: "production",
    operations: ["serviceability", "expectedTat"],
    pins: [
      "834001",
      "110001",
      "400001",
      "700001",
      "560001",
      "600001",
    ],
    originPin: "122003",
    destinationPin: "136118",
    transportMode: "S",
  });
  assert.throws(
    () => parseArguments(args.slice(1)),
    /No request was made/
  );
  assert.throws(
    () =>
      parseArguments([
        ...args,
        "--environment",
        "staging",
      ]),
    /Duplicate option/
  );
  assert.throws(
    () =>
      parseArguments(
        args.map((value) =>
          value === "production" ? "staging" : value
        )
      ),
    /explicit --environment production/
  );
  assert.throws(
    () =>
      parseArguments([
        ...args,
        "--operations",
        "rateEstimate",
      ]),
    /Duplicate option/
  );
  assert.throws(
    () =>
      parseArguments([
        "--execute-read-only",
        "--environment",
        "production",
        "--operations",
        "rateEstimate",
      ]),
    /Rate diagnostics require Surface mode/
  );
  assert.deepEqual(
    parseArguments([
      "--execute-read-only",
      "--environment",
      "production",
      "--operations",
      "expectedTat",
      "--origin-pin",
      "122003",
      "--destination-pin",
      "136118",
      "--transport-mode",
      "S",
    ]),
    {
      environment: "production",
      operations: ["expectedTat"],
      originPin: "122003",
      destinationPin: "136118",
      transportMode: "S",
    }
  );

  const rateArgs = [
    "--execute-read-only",
    "--environment",
    "production",
    "--operations",
    "rateEstimate",
    "--origin-pin",
    "816108",
    "--destination-pin",
    "834001",
    "--transport-mode",
    "S",
    "--shipment-status",
    "Delivered",
    "--confirm-pre-shipment-status-verified",
    "--weights-grams",
    "250,500,1000,2000",
  ];
  assert.deepEqual(parseArguments(rateArgs), {
    environment: "production",
    operations: ["rateEstimate"],
    rateEstimate: {
      originPin: "816108",
      destinationPin: "834001",
      transportMode: "S",
      shipmentStatus: "Delivered",
      weightsGrams: [250, 500, 1000, 2000],
    },
  });
  assert.throws(
    () =>
      parseArguments(
        rateArgs.filter(
          (argument) =>
            argument !== "--confirm-pre-shipment-status-verified"
        )
      ),
    /pre-shipment status confirmation flag/
  );
  assert.throws(
    () =>
      parseArguments(
        rateArgs.map((argument) =>
          argument === "Delivered" ? "DTO" : argument
        )
      ),
    /ss=Delivered/
  );
  const diagnosticInputs = [];
  const originalLog = console.log;
  console.log = () => {};
  try {
    const failed = await runDiagnostics(
      parseArguments(rateArgs),
      {
        async readOnlyDiagnostic(operation, input) {
          diagnosticInputs.push({ operation, input });
          return { status: 200, data: { estimate: "synthetic response" } };
        },
      }
    );
    assert.equal(failed, false);
  } finally {
    console.log = originalLog;
  }
  assert.equal(diagnosticInputs.length, 4);
  assert.ok(
    diagnosticInputs.every(
      ({ operation, input }) =>
        operation === "rateEstimate" &&
        input.shippingMode === "S" &&
        input.shipmentStatus === "Delivered" &&
        input.paymentMode === "prepaid" &&
        input.packages.length === 1
    )
  );
  assert.deepEqual(
    diagnosticInputs.map(({ input }) => input.packages[0].chargeableWeightKg),
    [0.25, 0.5, 1, 2]
  );
});

test("Delhivery serviceability validates PINs before making a request", async () => {
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "test-token",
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
        DELHIVERY_EXPRESS_STAGING_TOKEN: "test-token",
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
        DELHIVERY_EXPRESS_STAGING_TOKEN: "test-token",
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
      DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "production-test-token",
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

test("Delhivery production enables verified TAT while keeping other operations blocked", async () => {
  const defaultContract = createDefaultExpressContract();
  for (const operation of [
    "createShipment",
    "reconcileShipment",
    "cancelShipment",
    "retrieveLabel",
    "trackShipment",
  ]) {
    assert.deepEqual(
      defaultContract.allowedEnvironmentsByOperation[operation],
      ["staging", "production"]
    );
  }

  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "production",
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
        "https://track.delhivery.com",
      DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "production-test-token",
    },
    httpClient: async () => {
      requestCount += 1;
    },
  });
  const capabilities = adapter.getCapabilities();
  assert.equal(capabilities.serviceability, true);
  assert.equal(capabilities.expectedTat, true);
  assert.deepEqual(capabilities.expectedTatModes, ["S"]);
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
    { code: "SHIPPING_OPERATION_UNSUPPORTED" }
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
      DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "production-test-token",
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
      DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "production-test-token",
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

test("Delhivery Express config requires an environment-scoped token and isolates staging", () => {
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
      DELHIVERY_EXPRESS_STAGING_TOKEN: "express-token",
    }).baseUrl,
    "https://staging-express.delhivery.com/"
  );

  assert.equal(
    getDelhiveryRuntimeConfig({
      DELHIVERY_EXPRESS_API_BASE_URL: "https://track.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "staging-token",
    }).baseUrl,
    "https://staging-express.delhivery.com/"
  );

  assert.equal(
    getDelhiveryRuntimeConfig({
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "  raw-express-token \t",
    }).apiToken,
    "raw-express-token"
  );

  assert.equal(
    getDelhiveryRuntimeConfig({
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: " \t Token raw-express-token \t",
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
      message: /DELHIVERY_EXPRESS_STAGING_TOKEN/,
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
          DELHIVERY_EXPRESS_STAGING_TOKEN: token,
        }),
      { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
    );
  }
  assert.throws(
    () =>
      getDelhiveryRuntimeConfig({
        DELHIVERY_EXPRESS_API_ENV: "staging",
        DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "production-only-token",
        DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
          "https://track.delhivery.com",
      }),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );
});

test("Delhivery selects only the credential and URL scoped to its environment", () => {
  const credentials = {
    DELHIVERY_EXPRESS_STAGING_TOKEN: "staging-only-test-token",
    DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "production-only-test-token",
    DELHIVERY_EXPRESS_STAGING_BASE_URL:
      "https://staging-express.delhivery.com",
    DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
      "https://track.delhivery.com",
  };
  assert.equal(
    getDelhiveryRuntimeConfig({
      ...credentials,
      DELHIVERY_EXPRESS_API_ENV: "staging",
    }).apiToken,
    "staging-only-test-token"
  );
  assert.equal(
    getDelhiveryRuntimeConfig({
      ...credentials,
      DELHIVERY_EXPRESS_API_ENV: "production",
    }).apiToken,
    "production-only-test-token"
  );
  assert.throws(
    () =>
      getDelhiveryRuntimeConfig({
        DELHIVERY_EXPRESS_API_ENV: "staging",
        DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "production-only-test-token",
      }),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );
});

test("Delhivery selects the URL configured for the selected environment", () => {
  const env = {
    DELHIVERY_EXPRESS_API_ENV: "staging",
    DELHIVERY_EXPRESS_STAGING_TOKEN: "staging-token",
    DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "production-token",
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
        DELHIVERY_EXPRESS_API_BASE_URL: "https://track.delhivery.com",
      }),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );
});

test("Delhivery production config requires the documented HTTPS host", () => {
  const productionEnv = {
    DELHIVERY_EXPRESS_API_ENV: "production",
    DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "raw-express-token",
  };
  assert.equal(
    getDelhiveryRuntimeConfig({
      ...productionEnv,
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL: "https://track.delhivery.com",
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
          DELHIVERY_EXPRESS_PRODUCTION_BASE_URL: baseUrl,
        }),
      { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
    );
  }
  assert.equal(
    getDelhiveryRuntimeConfig({
      ...productionEnv,
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
        "https://track.delhivery.com",
      DELHIVERY_EXPRESS_STAGING_BASE_URL:
        "https://staging-express.delhivery.com",
    }).baseUrl,
    "https://track.delhivery.com/"
  );
});

test("Delhivery HTTP timeouts are normalized", async () => {
  const env = {
    DELHIVERY_EXPRESS_STAGING_BASE_URL:
      "https://staging-express.delhivery.com",
    DELHIVERY_EXPRESS_API_ENV: "staging",
    DELHIVERY_EXPRESS_STAGING_TOKEN: "test-token",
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
    adapter.serviceability({
      destination: { postalCode: "700012" },
    }),
    { code: "SHIPPING_PROVIDER_TIMEOUT" }
  );
});

test("Delhivery authentication failures are normalized without provider details", async () => {
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_STAGING_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "server-only-test-token",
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
      DELHIVERY_EXPRESS_STAGING_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: rawToken,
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

test("Delhivery tracking prepares the documented request while polling remains disabled", async () => {
  const contract = createDefaultExpressContract();
  const request = contract.buildTrackingRequest({
    awb: "TEST-ONLY-WAYBILL",
  });
  assert.equal(request.method, "GET");
  assert.equal(
    request.path,
    "/api/v1/packages/json/"
  );
  assert.deepEqual(request.params, {
    waybill: "TEST-ONLY-WAYBILL",
  });

  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "test-token",
    },
    httpClient: async () => {
      requestCount += 1;
      return { data: {} };
    },
  });
  assert.equal(adapter.getCapabilities().tracking, false);

  await assert.rejects(
    adapter.trackShipment({ awb: "TEST-ONLY-WAYBILL" }),
    { code: "SHIPPING_OPERATION_UNSUPPORTED" }
  );
  assert.equal(requestCount, 0);
});

test("Delhivery tracking builder validates waybills before any carrier request", async () => {
  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "test-only-token",
    },
    httpClient: async () => {
      requestCount += 1;
    },
  });

  assert.throws(
    () => createDefaultExpressContract().buildTrackingRequest({ awb: " " }),
    { code: "SHIPPING_TRACKING_WAYBILL_INVALID" }
  );
  assert.equal(requestCount, 0);

  await assert.rejects(
    adapter.trackShipment({ awb: "TEST-ONLY-WAYBILL" }),
    { code: "SHIPPING_OPERATION_UNSUPPORTED" }
  );
  assert.equal(requestCount, 0);
});

test("Delhivery treats resolved redirect responses as sanitized errors", async () => {
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_STAGING_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "test-token",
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

  await assert.rejects(
    adapter.serviceability({
      destination: { postalCode: "700012" },
    }),
    (error) => {
      assert.equal(error.code, "SHIPPING_PROVIDER_REDIRECTED");
      assert.match(error.message, /HTTP 307/);
      assert.equal(error.message.includes("insecure.example.test"), false);
      assert.equal(error.message.includes("must-not-escape"), false);
      return true;
    }
  );
});

test("Delhivery shipment operations fail explicitly in this phase", async () => {
  const previousManual =
    process.env.DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED;
  const previousToken = process.env.DELHIVERY_EXPRESS_PRODUCTION_TOKEN;
  delete process.env.DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED;
  delete process.env.DELHIVERY_EXPRESS_PRODUCTION_TOKEN;
  let adapter;
  try {
    adapter = createDelhiveryAdapter();
    await assert.rejects(adapter.createShipment(), {
      code: "SHIPPING_OPERATION_UNSUPPORTED",
    });
  } finally {
    if (previousManual === undefined) {
      delete process.env.DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED;
    } else {
      process.env.DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED = previousManual;
    }
    if (previousToken === undefined) {
      delete process.env.DELHIVERY_EXPRESS_PRODUCTION_TOKEN;
    } else {
      process.env.DELHIVERY_EXPRESS_PRODUCTION_TOKEN = previousToken;
    }
  }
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
      DELHIVERY_EXPRESS_STAGING_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "server-only-test-token",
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
      outcome: "confirmed",
      shipmentReference: "provider-ref",
      awb: "provider-awb",
      actualCourierCost: null,
      providerDiagnostic: {
        httpStatus: null,
        response: {
          type: "object",
          fields: {
            reference: { type: "string" },
            awb: "provider-awb",
          },
        },
      },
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
    DELHIVERY_EXPRESS_STAGING_BASE_URL:
      "https://staging-express.delhivery.com",
    DELHIVERY_EXPRESS_API_ENV: "staging",
    DELHIVERY_EXPRESS_STAGING_TOKEN: "server-only-test-token",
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

test("Delhivery cancellation request is prepared and remains gated outside production manual-testing mode", async () => {
  const contract = createDefaultExpressContract();
  assert.deepEqual(contract.buildCancellationRequest({ awb: "TEST-WAYBILL" }), {
    method: "POST",
    path: "/api/p/edit",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    data: {
      waybill: "TEST-WAYBILL",
      cancellation: "true",
    },
  });
  assert.throws(
    () => contract.buildCancellationRequest({ awb: " " }),
    { code: "DELHIVERY_CANCELLATION_AWB_INVALID" }
  );
  assert.deepEqual(
    contract.mapCancellationResponse({ status: "cancelled" }),
    { outcome: "unrecognized" }
  );

  let requestCount = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "synthetic-token-for-test",
    },
    httpClient: async () => {
      requestCount += 1;
      return { data: {} };
    },
  });
  assert.equal(adapter.getCapabilities().cancellation, false);
  await assert.rejects(
    adapter.cancelShipment({ awb: "TEST-WAYBILL" }),
    { code: "SHIPPING_OPERATION_UNSUPPORTED" }
  );
  assert.equal(requestCount, 0);
});
