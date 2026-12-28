const test = require("node:test");
const assert = require("node:assert/strict");
const {
  inspectShippingConfiguration,
} = require("../src/modules/shipping/shipping_config");
const {
  checkTransactionReadiness,
  createShippingReadinessService,
  normalizeConsolidationPreviewInput,
  normalizeCalculatorInput,
} = require("../src/modules/shipping/shipping_readiness_service");
const {
  toDelhiveryChargeableGrams,
} = require("../src/modules/shipping/providers/delhivery/delhivery_adapter");

const configuredEnv = {
  SHIPPING_WEIGHT_UNIT: "kg",
  SHIPPING_DIMENSION_UNIT: "cm",
  SHIPPING_MAX_PACKAGE_WEIGHT_KG: "10",
  SHIPPING_MAX_PACKAGE_LENGTH_CM: "100",
  SHIPPING_MAX_PACKAGE_WIDTH_CM: "100",
  SHIPPING_MAX_PACKAGE_HEIGHT_CM: "100",
  SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG: "5000",
  SHIPPING_PACKAGING_WEIGHT_OVERHEAD_KG: "0.1",
  SHIPPING_DIMENSION_OVERHEAD_CM: "1",
  SHIPPING_MAX_PACKAGES_PER_SHIPMENT: "5",
  SHIPPING_CHECKOUT_ENABLED: "false",
  DELHIVERY_EXPRESS_API_ENV: "production",
  DELHIVERY_EXPRESS_PRODUCTION_BASE_URL: "https://track.delhivery.com",
  DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "synthetic-test-secret",
};

const buildPrivileges = (databaseName = "store") => [
  {
    resource: { db: databaseName, collection: "" },
    actions: ["createCollection"],
  },
  {
    resource: {
      db: databaseName,
      collection: "productshippingmeasurementaudits",
    },
    actions: ["insert"],
  },
  {
    resource: { db: databaseName, collection: "products" },
    actions: ["update"],
  },
];

const createConnection = ({
  topology = "replica_set",
  privileges = buildPrivileges(),
  privilegeCheckFails = false,
} = {}) => {
  const commands = [];
  return {
    readyState: 1,
    db: {
      databaseName: "store",
      admin: () => ({
        command: async (command) => {
          commands.push(Object.keys(command)[0]);
          if (command.hello) {
            return topology === "standalone"
              ? { logicalSessionTimeoutMinutes: null }
              : topology === "sharded"
                ? {
                    msg: "isdbgrid",
                    logicalSessionTimeoutMinutes: 30,
                    maxWireVersion: 17,
                  }
                : {
                    setName: "synthetic-rs",
                    logicalSessionTimeoutMinutes: 30,
                    maxWireVersion: 17,
                  };
          }
          if (command.connectionStatus) {
            if (privilegeCheckFails) throw new Error("not authorized");
            return {
              authInfo: {
                authenticatedUserPrivileges: privileges,
              },
            };
          }
          throw new Error("Unexpected command.");
        },
      }),
    },
    commands,
  };
};

const createService = (overrides = {}) => {
  let warehouseReadCount = 0;
  const service = createShippingReadinessService({
    env: configuredEnv,
    connection: createConnection(),
    ProductModel: { collection: { name: "products" } },
    WarehouseModel: {
      find: () => ({
        sort() {
          return this;
        },
        async lean() {
          warehouseReadCount += 1;
          return [
            {
              _id: "warehouse-1",
              name: "North warehouse",
              code: "NORTH",
              postalCode: " 700012 ",
              isActive: true,
            },
          ];
        },
      }),
    },
    AuditModel: {
      collection: { name: "productshippingmeasurementaudits" },
    },
    ProfileModel: {
      find: () => ({
        select() {
          return this;
        },
        async lean() {
          return [];
        },
      }),
    },
    auditService: {
      async getMeasurementReadinessSummary() {
        return {
          totalPhysicalProducts: 4,
          verifiedProducts: 2,
          totalVariants: 3,
          verifiedVariants: 1,
          totalMeasurements: 7,
          verifiedMeasurements: 3,
          unverifiedMeasurements: 4,
          staleVerifications: 1,
          invalidMeasurements: 2,
          measurementsExceedingPackageLimits: 0,
          productsBlockedFromQuotePlanning: 3,
          packageLimitsAvailable: true,
        };
      },
    },
    providerFactory: () => ({
      getCapabilities: () => ({
        serviceability: true,
        rateEstimation: false,
        expectedTat: true,
        expectedTatModes: ["S"],
        shipmentCreation: false,
        shipmentReconciliation: false,
        cancellation: false,
        labelRetrieval: false,
        tracking: false,
      }),
    }),
    ...overrides,
  });
  return { service, getWarehouseReadCount: () => warehouseReadCount };
};

test("shipping configuration diagnostics distinguish missing and invalid settings", () => {
  const missing = inspectShippingConfiguration({});
  assert.equal(missing.packagePlanning.ready, false);
  assert.equal(missing.packagePlanning.blockers[0].status, "missing");
  assert.equal(
    missing.packageSettings.find(
      (setting) => setting.envName === "SHIPPING_MAX_PACKAGE_WEIGHT_KG"
    ).unit,
    "kg"
  );
  assert.equal(missing.checkoutActivation.enabled, false);

  const configured = inspectShippingConfiguration(configuredEnv);
  assert.equal(configured.packagePlanning.ready, true);
  assert.equal(configured.checkoutActivation.status, "configured");
  assert.equal(configured.checkoutActivation.enabled, false);

  const invalid = inspectShippingConfiguration({
    ...configuredEnv,
    SHIPPING_MAX_PACKAGE_WEIGHT_KG: "not-a-number",
    SHIPPING_WEIGHT_UNIT: "g",
  });
  assert.equal(
    invalid.packageSettings.find(
      (setting) => setting.envName === "SHIPPING_MAX_PACKAGE_WEIGHT_KG"
    ).status,
    "invalid"
  );
  assert.equal(
    invalid.packageSettings.find(
      (setting) => setting.envName === "SHIPPING_WEIGHT_UNIT"
    ).status,
    "invalid"
  );
});

test("transaction readiness uses only topology and effective-privilege reads", async () => {
  const connection = createConnection();
  const result = await checkTransactionReadiness({
    connection,
    productCollection: "products",
    auditCollection: "productshippingmeasurementaudits",
  });
  assert.equal(result.status, "ready");
  assert.equal(result.transactionSupport.topology, "replica_set");
  assert.equal(result.permissions.checks.createAuditCollection, true);
  assert.deepEqual(connection.commands, ["hello", "connectionStatus"]);
});

test("transaction readiness recognizes effective any-database grants", async () => {
  const result = await checkTransactionReadiness({
    connection: createConnection({
      privileges: [
        {
          resource: { db: "", collection: "" },
          actions: ["createCollection", "insert", "update"],
        },
      ],
    }),
    productCollection: "products",
    auditCollection: "productshippingmeasurementaudits",
  });
  assert.equal(result.status, "ready");
});

test("transaction readiness reports unsupported topology and missing permissions", async () => {
  const standalone = await checkTransactionReadiness({
    connection: createConnection({ topology: "standalone" }),
    productCollection: "products",
    auditCollection: "productshippingmeasurementaudits",
  });
  assert.equal(standalone.transactionSupport.status, "unsupported");
  assert.equal(standalone.status, "blocked");

  const missingPermissions = await checkTransactionReadiness({
    connection: createConnection({
      privileges: [
        {
          resource: { db: "store", collection: "products" },
          actions: ["find"],
        },
      ],
    }),
    productCollection: "products",
    auditCollection: "productshippingmeasurementaudits",
  });
  assert.equal(missingPermissions.permissions.status, "missing");
  assert.equal(missingPermissions.status, "blocked");
});

test("shipping diagnostics report config, warehouse, provider, and measurement readiness without secrets", async () => {
  const { service, getWarehouseReadCount } = createService();
  const result = await service.getDiagnostics();
  const serialized = JSON.stringify(result);
  assert.equal(result.configuration.packagePlanning.ready, true);
  assert.equal(result.configuration.checkoutActivation.enabled, false);
  assert.equal(result.warehouseOrigins.origins[0].pinCode, "700012");
  assert.equal(
    result.warehouseOrigins.origins[0].pickupLocation.status,
    "missing"
  );
  assert.equal(result.provider.supportedModes[0].status, "configured");
  assert.equal(result.provider.supportedModes[1].status, "awaiting_carrier_confirmation");
  assert.equal(
    result.provider.rateEstimationStatus,
    "awaiting_carrier_confirmation"
  );
  assert.equal(result.measurementReadiness.productsBlockedFromQuotePlanning, 3);
  assert.equal(result.transactions.status, "ready");
  assert.equal(serialized.includes("synthetic-test-secret"), false);
  assert.equal(getWarehouseReadCount(), 1);
});

test("shipping diagnostics do not accept a generic Delhivery credential fallback", async () => {
  const { service } = createService({
    env: {
      ...configuredEnv,
      DELHIVERY_EXPRESS_PRODUCTION_TOKEN: undefined,
      DELHIVERY_EXPRESS_TOKEN: "legacy-test-token",
    },
  });
  const result = await service.getDiagnostics();

  assert.equal(result.provider.runtime.status, "missing");
  assert.equal(
    JSON.stringify(result).includes("legacy-test-token"),
    false
  );
});

test("shipping readiness distinguishes an unverified registered pickup location", async () => {
  const { service } = createService({
    WarehouseModel: {
      find: () => ({
        sort() {
          return this;
        },
        async lean() {
          return [
            {
              _id: "warehouse-1",
              name: "North warehouse",
              code: "NORTH",
              postalCode: "700012",
              isActive: true,
              delhiveryPickupLocationName: "Exact Registered Name",
              delhiveryPickupLocationVerifiedAt: null,
              delhiveryPickupLocationVerifiedBy: null,
            },
          ];
        },
      }),
    },
  });
  const readiness = await service.getDiagnostics();
  assert.deepEqual(readiness.warehouseOrigins.origins[0].pickupLocation, {
    name: "Exact Registered Name",
    status: "unverified",
  });
});

test("package preview uses the verified profile planner and reports a hypothetical single-package cgm", () => {
  const { service } = createService();
  const singlePackage = service.previewPackage({
    weightGrams: 250,
    lengthCm: 10,
    widthCm: 8,
    heightCm: 4,
    quantity: 1,
  });
  assert.equal(singlePackage.ready, true);
  assert.equal(singlePackage.previewOnly, true);
  assert.equal(singlePackage.productionPlannerUsed, true);
  assert.equal(singlePackage.hypotheticalProfile, true);
  assert.equal(singlePackage.packagePreview.actualWeightKgPerPackage, 0.35);
  assert.equal(
    singlePackage.packagePreview.volumetricWeightKgPerPackage,
    0.144
  );
  assert.equal(singlePackage.packagePreview.chargeableWeightKgPerPackage, 0.35);
  assert.equal(singlePackage.packagePreview.packageCount, 1);
  assert.equal(singlePackage.delhiveryCgm.value, 350);
  assert.equal(singlePackage.delhiveryCgm.rateEstimationEnabled, false);

  const quantityPackage = service.previewPackage({
    weightGrams: 250,
    lengthCm: 10,
    widthCm: 8,
    heightCm: 4,
    quantity: 2,
  });
  assert.equal(quantityPackage.packagePreview.packageCount, 2);
  assert.equal(
    quantityPackage.packagePreview.actualWeightKgPerPackage,
    0.35
  );
  assert.equal(quantityPackage.delhiveryCgm.value, null);
});

test("package preview reports missing configuration instead of inventing estimates", () => {
  const { service } = createService({ env: {} });
  const result = service.previewPackage({
    weightGrams: 250,
    lengthCm: 10,
    widthCm: 8,
    heightCm: 4,
    quantity: 1,
  });
  assert.equal(result.ready, false);
  assert.equal(result.packagePreview, null);
  assert.ok(
    result.blockers.some(
      (blocker) => blocker.envName === "SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG"
    )
  );
});

const consolidationInput = (overrides = {}) => ({
  items: [
    {
      name: "Synthetic polybag pack",
      sku: "SYN-POLY-25",
      warehouseId: "warehouse-a",
      quantity: 1,
      weightGrams: 250,
      lengthCm: 20,
      widthCm: 15,
      heightCm: 2,
      consolidationMode: "compatible_class",
      compatibilityClass: "polybag",
      rotationPolicy: "fixed",
      stackingAllowed: false,
      maxStackLoadGrams: 0,
      measurementConfirmed: true,
      packingRulesConfirmed: true,
    },
  ],
  profiles: [
    {
      code: "SYN-BOX",
      name: "Synthetic box",
      type: "carton",
      warehouseIds: ["warehouse-a"],
      internalDimensionsCm: {
        lengthCm: 22,
        widthCm: 17,
        heightCm: 5,
      },
      externalDimensionsCm: {
        lengthCm: 24,
        widthCm: 19,
        heightCm: 7,
      },
      emptyPackagingWeightGrams: 80,
      maxPayloadWeightGrams: 1000,
      compatiblePackingClasses: ["polybag"],
      allowSingleItemPacking: true,
      rotationPolicy: "fixed",
      stackingAllowed: false,
      active: true,
      verificationConfirmed: true,
      isDefault: true,
    },
  ],
  ...overrides,
});

test("consolidation preview compares strategies through the backend without side effects", () => {
  const { service } = createService();
  const result = service.previewConsolidation(consolidationInput());

  assert.equal(result.previewOnly, true);
  assert.equal(result.productionPlannerUsed, false);
  assert.equal(result.persistentWritesPerformed, false);
  assert.equal(result.courierRequestsMade, false);
  assert.equal(result.pricesGenerated, false);
  assert.equal(result.individualStrategy.packageCount, 1);
  assert.equal(result.consolidatedStrategy.packages[0].actualWeightKg, 0.33);
  assert.equal(
    result.consolidatedStrategy.packages[0].packagingTareWeightKg,
    0.08
  );
  assert.equal(result.consolidatedStrategy.packages[0].lengthCm, 24);
});

test("consolidation preview surfaces missing carrier configuration without invented estimates", () => {
  const { service } = createService({ env: {} });
  const result = service.previewConsolidation(consolidationInput());

  assert.equal(result.configuration.packagePlanningReady, false);
  assert.equal(result.individualStrategy.ready, false);
  assert.ok(result.configuration.blockers.length > 0);
  assert.equal(
    result.consolidatedStrategy.packages[0].volumetricWeightKg,
    null
  );
  assert.equal(
    result.consolidatedStrategy.packages[0].chargeableWeightKg,
    null
  );
});

test("consolidation preview blocks unverified synthetic measurements and profiles", () => {
  const { service } = createService();
  const input = consolidationInput();
  input.items[0].measurementConfirmed = false;
  input.profiles[0].verificationConfirmed = false;
  const result = service.previewConsolidation(input);

  assert.ok(
    result.consolidatedStrategy.blockers.some(
      (blocker) => blocker.code === "MEASUREMENTS_UNVERIFIED"
    )
  );
  assert.equal(result.individualStrategy.ready, false);
  assert.ok(result.consolidatedStrategy.unpacked.length > 0);
});

test("consolidation preview rejects unsupported input fields", () => {
  assert.throws(
    () =>
      normalizeConsolidationPreviewInput({
        items: [],
        profiles: [],
        shippingPrice: 1,
      }),
    { code: "SHIPPING_CONSOLIDATION_PREVIEW_INVALID" }
  );
});

test("calculator validates synthetic inputs and Delhivery's gram boundary", () => {
  assert.throws(
    () => normalizeCalculatorInput({ weightGrams: 0 }),
    { code: "SHIPPING_CALCULATOR_INPUT_INVALID" }
  );
  assert.throws(
    () =>
      normalizeCalculatorInput({
        weightGrams: 250,
        lengthCm: 1,
        widthCm: 1,
        heightCm: 1,
        quantity: 1,
        productId: "untrusted",
      }),
    { code: "SHIPPING_CALCULATOR_INPUT_INVALID" }
  );
  assert.equal(toDelhiveryChargeableGrams(0.25), 250);
  assert.equal(toDelhiveryChargeableGrams(0.2505), 251);
});
