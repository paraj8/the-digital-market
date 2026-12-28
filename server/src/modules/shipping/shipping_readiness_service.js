const mongoose = require("mongoose");
const Product = require("../products/products_model");
const Warehouse = require("../warehouses/warehouse_model");
const measurementAuditService = require("./shipping_measurement_audit_service");
const {
  getDelhiveryRuntimeConfig,
  getPackagePlanningConfig,
  inspectShippingConfiguration,
} = require("./shipping_config");
const {
  normalizeAddressPinCode,
} = require("./serviceability_evidence");
const {
  buildConsolidatedPackagePlan,
} = require("./consolidation_planner");
const {
  buildSafePackagePlan,
} = require("./shipping_service");
const {
  buildPackagingProfileFingerprint,
} = require("./shipping_packaging_profile_verification");
const {
  normalizeCompatibilityClass,
} = require("./shipping_packing_policy");
const {
  buildVerificationFingerprint,
} = require("./measurement_verification");
const {
  createDelhiveryAdapter,
  toDelhiveryChargeableGrams,
} = require("./providers/delhivery/delhivery_adapter");
const ProductShippingMeasurementAudit = require(
  "./shipping_measurement_audit_model"
);
const ShippingPackagingProfile = require(
  "./shipping_packaging_profile_model"
);

const createReadinessError = (message, statusCode, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

const normalizeCalculatorInput = (input) => {
  const allowedFields = new Set([
    "weightGrams",
    "lengthCm",
    "widthCm",
    "heightCm",
    "quantity",
  ]);
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((field) => !allowedFields.has(field))
  ) {
    throw createReadinessError(
      "Calculator input contains unsupported fields.",
      400,
      "SHIPPING_CALCULATOR_INPUT_INVALID"
    );
  }

  const { weightGrams, lengthCm, widthCm, heightCm, quantity } = input;
  if (
    !Number.isInteger(weightGrams) ||
    weightGrams <= 0 ||
    !Number.isInteger(quantity) ||
    quantity <= 0
  ) {
    throw createReadinessError(
      "Weight must be positive whole grams and quantity must be a positive whole number.",
      400,
      "SHIPPING_CALCULATOR_INPUT_INVALID"
    );
  }
  if (
    [lengthCm, widthCm, heightCm].some(
      (dimension) =>
        typeof dimension !== "number" ||
        !Number.isFinite(dimension) ||
        dimension <= 0
    )
  ) {
    throw createReadinessError(
      "All dimensions must be positive finite centimetre values.",
      400,
      "SHIPPING_CALCULATOR_INPUT_INVALID"
    );
  }
  return { weightGrams, lengthCm, widthCm, heightCm, quantity };
};

const supportsResource = (resource, databaseName, collectionName) => {
  const databaseMatches =
    resource?.db === databaseName || resource?.db === "";
  const collectionMatches =
    resource?.collection === "" ||
    resource?.collection === collectionName;
  return databaseMatches && collectionMatches;
};

const checkTransactionReadiness = async ({
  connection,
  productCollection,
  auditCollection,
}) => {
  if (connection?.readyState !== 1 || !connection.db) {
    return {
      status: "unknown",
      transactionSupport: {
        status: "unknown",
        reason: "The application MongoDB connection is not ready.",
      },
      permissions: {
        status: "unknown",
        reason: "Effective role permissions cannot be checked while disconnected.",
        checks: null,
      },
    };
  }

  let hello;
  try {
    hello = await connection.db.admin().command({ hello: 1 });
  } catch {
    return {
      status: "unknown",
      transactionSupport: {
        status: "unknown",
        reason: "MongoDB topology could not be confirmed with a read-only hello command.",
      },
      permissions: {
        status: "unknown",
        reason: "Effective role permissions were not checked.",
        checks: null,
      },
    };
  }

  const isReplicaSet = typeof hello.setName === "string" && hello.setName.length > 0;
  const isSharded = hello.msg === "isdbgrid";
  const hasLogicalSessions = hello.logicalSessionTimeoutMinutes != null;
  const topologySupportsTransactions = isReplicaSet || isSharded;
  const minimumWireVersion = isSharded ? 8 : 7;
  const wireVersionKnown = Number.isInteger(hello.maxWireVersion);
  const wireVersionSupported =
    wireVersionKnown && hello.maxWireVersion >= minimumWireVersion;
  const transactionSupported =
    hasLogicalSessions &&
    topologySupportsTransactions &&
    wireVersionSupported;
  const transactionSupportKnown =
    !hasLogicalSessions ||
    !topologySupportsTransactions ||
    wireVersionKnown;
  const transactionSupport = {
    status: transactionSupported
      ? "supported"
      : transactionSupportKnown
        ? "unsupported"
        : "unknown",
    topology: isReplicaSet
      ? "replica_set"
      : isSharded
        ? "sharded"
        : "standalone_or_unknown",
    logicalSessionsSupported: hasLogicalSessions,
    maxWireVersion: wireVersionKnown ? hello.maxWireVersion : null,
    reason: transactionSupported
      ? "Read-only topology metadata confirms a transaction-capable replica set or sharded deployment."
      : transactionSupportKnown
        ? "MongoDB transactions require logical sessions, a transaction-capable topology, and a supporting server wire version."
        : "MongoDB transaction support could not be fully confirmed from read-only topology metadata.",
  };

  let permissions;
  try {
    const connectionStatus = await connection.db
      .admin()
      .command({ connectionStatus: 1, showPrivileges: true });
    const privileges =
      connectionStatus.authInfo?.authenticatedUserPrivileges;
    if (!Array.isArray(privileges)) {
      permissions = {
        status: "unknown",
        reason:
          "MongoDB did not provide effective privileges; no write probe was run.",
        checks: null,
      };
    } else {
      const hasAction = (action, collectionName) =>
        privileges.some(
          (privilege) =>
            supportsResource(
              privilege.resource,
              connection.db.databaseName,
              collectionName
            ) &&
            (privilege.actions?.includes(action) ||
              privilege.actions?.includes("anyAction"))
        );
      const checks = {
        createAuditCollection: hasAction("createCollection", ""),
        insertAuditEntry: hasAction("insert", auditCollection),
        updateProductMeasurements: hasAction("update", productCollection),
      };
      const allRequired = Object.values(checks).every(Boolean);
      permissions = {
        status: allRequired ? "verified" : "missing",
        checks,
        reason: allRequired
          ? "Read-only effective-privilege metadata includes the audit and product write actions."
          : "The effective application role is missing one or more actions required to create the audit collection, insert audit entries, or update product measurements.",
      };
    }
  } catch {
    permissions = {
      status: "unknown",
      reason:
        "Effective role privileges could not be read; no write probe was run.",
      checks: null,
    };
  }

  const status =
    transactionSupport.status === "unsupported" ||
    permissions.status === "missing"
      ? "blocked"
      : transactionSupport.status === "supported" &&
          permissions.status === "verified"
        ? "ready"
        : "unknown";
  return { status, transactionSupport, permissions };
};

const normalizeConsolidationPreviewInput = (input) => {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some(
      (field) => !["items", "profiles"].includes(field)
    ) ||
    !Array.isArray(input.items) ||
    input.items.length < 1 ||
    input.items.length > 30 ||
    !Array.isArray(input.profiles) ||
    input.profiles.length > 20
  ) {
    throw createReadinessError(
      "Consolidation preview requires 1-30 items and at most 20 synthetic profiles.",
      400,
      "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
    );
  }
  const positiveNumber = (value, label, integer = false) => {
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value <= 0 ||
      (integer && !Number.isInteger(value))
    ) {
      throw createReadinessError(
        `${label} must be a positive ${integer ? "whole number" : "number"}.`,
        400,
        "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
      );
    }
    return value;
  };
  const normalizePreviewClass = (value, label) => {
    try {
      return normalizeCompatibilityClass(value);
    } catch (error) {
      throw createReadinessError(
        `${label} is invalid: ${error.message}`,
        400,
        "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
      );
    }
  };
  const requiredText = (value, label, maxLength = 100) => {
    if (
      typeof value !== "string" ||
      !value.trim() ||
      value.trim().length > maxLength
    ) {
      throw createReadinessError(
        `${label} is required.`,
        400,
        "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
      );
    }
    return value.trim();
  };
  const allowedRotations = ["fixed", "base", "any_orthogonal"];
  const items = input.items.map((item, index) => {
    const allowed = new Set([
      "name",
      "sku",
      "productId",
      "variantId",
      "warehouseId",
      "quantity",
      "weightGrams",
      "lengthCm",
      "widthCm",
      "heightCm",
      "consolidationMode",
      "compatibilityClass",
      "rotationPolicy",
      "stackingAllowed",
      "maxStackLoadGrams",
      "measurementConfirmed",
      "packingRulesConfirmed",
    ]);
    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      Object.keys(item).some((field) => !allowed.has(field))
    ) {
      throw createReadinessError(
        `Synthetic item ${index + 1} contains unsupported fields.`,
        400,
        "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
      );
    }
    if (!["separate", "compatible_class"].includes(item.consolidationMode)) {
      throw createReadinessError(
        `Synthetic item ${index + 1} has an invalid consolidation mode.`,
        400,
        "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
      );
    }
    if (!allowedRotations.includes(item.rotationPolicy)) {
      throw createReadinessError(
        `Synthetic item ${index + 1} has an invalid rotation policy.`,
        400,
        "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
      );
    }
    if (
      typeof item.stackingAllowed !== "boolean" ||
      typeof item.measurementConfirmed !== "boolean" ||
      typeof item.packingRulesConfirmed !== "boolean"
    ) {
      throw createReadinessError(
        `Synthetic item ${index + 1} requires explicit verification choices.`,
        400,
        "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
      );
    }
    const compatibilityClass =
      item.consolidationMode === "compatible_class"
        ? normalizePreviewClass(
            item.compatibilityClass,
            `Synthetic item ${index + 1} compatibility class`
          )
        : null;
    if (
      item.consolidationMode === "compatible_class" &&
      !compatibilityClass
    ) {
      throw createReadinessError(
        `Synthetic item ${index + 1} requires a compatibility class.`,
        400,
        "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
      );
    }
    const maxStackLoadKg = item.stackingAllowed
      ? positiveNumber(
          item.maxStackLoadGrams,
          `Synthetic item ${index + 1} maximum stack load`
        ) / 1000
      : null;
    return {
      name: String(item.name || `Synthetic item ${index + 1}`).trim(),
      sku: String(item.sku || `SYN-${index + 1}`).trim(),
      productId: String(item.productId || `synthetic-product-${index + 1}`),
      variantId: item.variantId ? String(item.variantId) : null,
      warehouseId: requiredText(
        item.warehouseId,
        `Synthetic item ${index + 1} warehouse`
      ),
      quantity: positiveNumber(
        item.quantity,
        `Synthetic item ${index + 1} quantity`,
        true
      ),
      weightKg:
        positiveNumber(
          item.weightGrams,
          `Synthetic item ${index + 1} weight`
        ) / 1000,
      lengthCm: positiveNumber(
        item.lengthCm,
        `Synthetic item ${index + 1} length`
      ),
      widthCm: positiveNumber(
        item.widthCm,
        `Synthetic item ${index + 1} width`
      ),
      heightCm: positiveNumber(
        item.heightCm,
        `Synthetic item ${index + 1} height`
      ),
      packingPolicy: {
        consolidationMode: item.consolidationMode,
        compatibilityClass,
        rotationPolicy: item.rotationPolicy,
        stackingAllowed: item.stackingAllowed,
        maxStackLoadKg,
      },
      measurementVerified: item.measurementConfirmed,
      packingPolicyVerified: item.packingRulesConfirmed,
    };
  });
  const profiles = input.profiles.map((profile, index) => {
    const allowed = new Set([
      "code",
      "name",
      "type",
      "warehouseIds",
      "internalDimensionsCm",
      "externalDimensionsCm",
      "emptyPackagingWeightGrams",
      "maxPayloadWeightGrams",
      "compatiblePackingClasses",
      "allowSingleItemPacking",
      "rotationPolicy",
      "stackingAllowed",
      "active",
      "verificationConfirmed",
      "isDefault",
    ]);
    if (
      !profile ||
      typeof profile !== "object" ||
      Array.isArray(profile) ||
      Object.keys(profile).some((field) => !allowed.has(field))
    ) {
      throw createReadinessError(
        `Synthetic profile ${index + 1} contains unsupported fields.`,
        400,
        "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
      );
    }
    if (
      !["carton", "courier_bag", "other"].includes(profile.type) ||
      !allowedRotations.includes(profile.rotationPolicy) ||
      !Array.isArray(profile.warehouseIds) ||
      profile.warehouseIds.length === 0 ||
      !Array.isArray(profile.compatiblePackingClasses) ||
      typeof profile.allowSingleItemPacking !== "boolean" ||
      typeof profile.stackingAllowed !== "boolean" ||
      typeof profile.active !== "boolean" ||
      typeof profile.verificationConfirmed !== "boolean" ||
      typeof profile.isDefault !== "boolean"
    ) {
      throw createReadinessError(
        `Synthetic profile ${index + 1} has invalid profile settings.`,
        400,
        "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
      );
    }
    const normalizeDimensions = (dimensions, label) => {
      if (!dimensions || typeof dimensions !== "object") {
        throw createReadinessError(
          `${label} are required.`,
          400,
          "SHIPPING_CONSOLIDATION_PREVIEW_INVALID"
        );
      }
      return {
        lengthCm: positiveNumber(dimensions.lengthCm, `${label} length`),
        widthCm: positiveNumber(dimensions.widthCm, `${label} width`),
        heightCm: positiveNumber(dimensions.heightCm, `${label} height`),
      };
    };
    const normalizedProfile = {
      id: `synthetic-profile-${index + 1}`,
      code: requiredText(profile.code, `Synthetic profile ${index + 1} code`),
      name: requiredText(profile.name, `Synthetic profile ${index + 1} name`),
      type: profile.type,
      geometry: "rigid",
      warehouseIds: [
        ...new Set(
          profile.warehouseIds.map((id) =>
            requiredText(id, `Synthetic profile ${index + 1} warehouse`)
          )
        ),
      ],
      internalDimensionsCm: normalizeDimensions(
        profile.internalDimensionsCm,
        `Synthetic profile ${index + 1} internal dimensions`
      ),
      externalDimensionsCm: normalizeDimensions(
        profile.externalDimensionsCm,
        `Synthetic profile ${index + 1} external dimensions`
      ),
      emptyPackagingWeightKg:
        positiveNumber(
          profile.emptyPackagingWeightGrams,
          `Synthetic profile ${index + 1} empty packaging weight`
        ) / 1000,
      maxPayloadWeightKg:
        positiveNumber(
          profile.maxPayloadWeightGrams,
          `Synthetic profile ${index + 1} payload limit`
        ) / 1000,
      compatiblePackingClasses: profile.compatiblePackingClasses.map(
        (value) =>
          normalizePreviewClass(
            value,
            `Synthetic profile ${index + 1} compatibility class`
          )
      ),
      allowSingleItemPacking: profile.allowSingleItemPacking,
      rotationPolicy: profile.rotationPolicy,
      stackingAllowed: profile.stackingAllowed,
      isActive: profile.active,
      isDefault: profile.isDefault,
      revision: 1,
    };
    if (profile.verificationConfirmed) {
      normalizedProfile.verifiedRevision = normalizedProfile.revision;
      normalizedProfile.verificationFingerprint =
        buildPackagingProfileFingerprint(normalizedProfile);
    }
    return normalizedProfile;
  });
  return { items, profiles };
};

const getProviderRuntimeStatus = (env) => {
  const rawEnvironment = String(
    env.DELHIVERY_EXPRESS_API_ENV || ""
  ).trim().toLowerCase();
  if (!rawEnvironment) {
    return {
      status: "missing",
      environment: null,
      reason:
        "A Delhivery environment, environment-specific HTTPS base URL, and token are required. Credential values are not returned.",
    };
  }
  if (!["staging", "production"].includes(rawEnvironment)) {
    return {
      status: "invalid",
      environment: null,
      reason:
        "DELHIVERY_EXPRESS_API_ENV must be staging or production. Credential values are not returned.",
    };
  }
  const urlName =
    rawEnvironment === "staging"
      ? "DELHIVERY_EXPRESS_STAGING_BASE_URL"
      : "DELHIVERY_EXPRESS_PRODUCTION_BASE_URL";
  const tokenName =
    rawEnvironment === "staging"
      ? "DELHIVERY_EXPRESS_STAGING_TOKEN"
      : "DELHIVERY_EXPRESS_PRODUCTION_TOKEN";
  const hasConfiguredUrl = Boolean(
    env[urlName] ||
      rawEnvironment === "staging"
  );
  const hasConfiguredToken = Boolean(env[tokenName]);
  if (!hasConfiguredUrl || !hasConfiguredToken) {
    return {
      status: "missing",
      environment: rawEnvironment,
      reason:
        "The selected Delhivery environment is missing its required base URL or token. Credential values are not returned.",
    };
  }
  try {
    const runtime = getDelhiveryRuntimeConfig(env);
    return {
      status: "configured",
      environment: runtime.environment,
      reason:
        "Delhivery runtime configuration passed validation. Credential values are not returned.",
    };
  } catch {
    return {
      status: "invalid",
      environment: rawEnvironment,
      reason:
        "Delhivery runtime settings are invalid. Credential values are not returned.",
    };
  }
};

const getTransportModes = (capabilities, providerRuntime) =>
  [
    { code: "S", name: "Surface" },
    { code: "E", name: "Express" },
    { code: "N", name: "Next Day Delivery" },
  ].map((mode) => {
    const expectedTatEnabled =
      providerRuntime.status === "configured" &&
      capabilities.expectedTat === true &&
      capabilities.expectedTatModes?.includes(mode.code);
    const status = expectedTatEnabled
      ? "configured"
      : mode.code === "S" && providerRuntime.status !== "configured"
        ? providerRuntime.status
        : "awaiting_carrier_confirmation";
    return {
      ...mode,
      status,
      enabled: expectedTatEnabled,
      reason: expectedTatEnabled
        ? "Expected TAT is enabled for this mode; delivery serviceability remains destination-specific."
        : mode.code === "S"
          ? "Surface is the only mode previously verified, but current runtime configuration does not enable its TAT capability."
          : "This mode has not been verified for the current Delhivery account and destination.",
    };
  });

const loadWarehouseOrigins = async (WarehouseModel) => {
  const warehouses = await WarehouseModel.find(
    {},
    {
      name: 1,
      code: 1,
      postalCode: 1,
      isActive: 1,
      delhiveryPickupLocationName: 1,
      delhiveryPickupLocationVerifiedAt: 1,
      delhiveryPickupLocationVerifiedBy: 1,
    }
  )
    .sort({ name: 1 })
    .lean();
  const origins = warehouses.map((warehouse) => {
    try {
      return {
        id: String(warehouse._id),
        name: warehouse.name,
        code: warehouse.code,
        active: warehouse.isActive !== false,
        pinCode: normalizeAddressPinCode(warehouse),
        status: "configured",
        pickupLocation: {
          name: warehouse.delhiveryPickupLocationName || null,
          status: !warehouse.delhiveryPickupLocationName
            ? "missing"
            : warehouse.delhiveryPickupLocationVerifiedAt &&
                warehouse.delhiveryPickupLocationVerifiedBy
              ? "verified"
              : "unverified",
        },
      };
    } catch {
      return {
        id: String(warehouse._id),
        name: warehouse.name,
        code: warehouse.code,
        active: warehouse.isActive !== false,
        pinCode: null,
        status: warehouse.postalCode ? "invalid" : "missing",
        pickupLocation: {
          name: warehouse.delhiveryPickupLocationName || null,
          status: !warehouse.delhiveryPickupLocationName
            ? "missing"
            : warehouse.delhiveryPickupLocationVerifiedAt &&
                warehouse.delhiveryPickupLocationVerifiedBy
              ? "verified"
              : "unverified",
        },
      };
    }
  });
  const activeOrigins = origins.filter((origin) => origin.active);
  const invalidOrigin = activeOrigins.some(
    (origin) => origin.status === "invalid"
  );
  return {
    status:
      activeOrigins.length === 0
        ? "missing"
        : invalidOrigin
          ? "invalid"
          : activeOrigins.some((origin) => origin.status === "missing")
            ? "missing"
            : "configured",
    activeCount: activeOrigins.length,
    origins,
    reason:
      activeOrigins.length === 0
        ? "At least one active warehouse with a valid origin PIN is required for shipment routing."
        : "Active warehouse PINs are used dynamically as fulfilment origins.",
  };
};

const createShippingReadinessService = ({
  env = process.env,
  connection = mongoose.connection,
  ProductModel = Product,
  WarehouseModel = Warehouse,
  AuditModel = ProductShippingMeasurementAudit,
  ProfileModel = ShippingPackagingProfile,
  auditService = measurementAuditService,
  providerFactory = createDelhiveryAdapter,
} = {}) => {
  const getDiagnostics = async () => {
    const configuration = inspectShippingConfiguration(env);
    const providerRuntime = getProviderRuntimeStatus(env);
    const provider = providerFactory({ env });
    const capabilities = provider.getCapabilities();
    const [measurementReadiness, warehouseOrigins, transactions, packagingProfiles, legacyProducts] =
      await Promise.all([
        auditService.getMeasurementReadinessSummary(),
        loadWarehouseOrigins(WarehouseModel),
        checkTransactionReadiness({
          connection,
          productCollection: ProductModel.collection.name,
          auditCollection: AuditModel.collection.name,
        }),
        connection.readyState === 1 &&
        typeof ProfileModel.find === "function"
          ? ProfileModel.find({ archivedAt: null })
              .select("isActive verificationFingerprint verifiedRevision revision")
              .lean()
          : Promise.resolve([]),
        connection.readyState === 1 &&
        typeof ProductModel.find === "function"
          ? ProductModel.find({
              "packingPolicy.consolidationMode":
                "compatible_class",
              "packingPolicy.compatibilityClass": {
                $nin: [null, ""],
              },
            })
              .select("_id")
              .lean()
          : Promise.resolve([]),
      ]);
    const legacyPackingRules =
      Array.isArray(legacyProducts) ? legacyProducts.length : 0;
    const rateEstimationStatus =
      providerRuntime.status === "configured" && capabilities.rateEstimation
      ? "configured"
      : providerRuntime.status === "configured"
        ? "awaiting_carrier_confirmation"
        : providerRuntime.status;

    const activePackagingProfiles = packagingProfiles.filter(
      (profile) =>
        profile.isActive === true &&
        Number(profile.verifiedRevision) === Number(profile.revision) &&
        typeof profile.verificationFingerprint === "string"
    ).length;
    const profilesRequiringAttention = packagingProfiles.filter(
      (profile) =>
        Number(profile.verifiedRevision) !== Number(profile.revision) ||
        typeof profile.verificationFingerprint !== "string"
    ).length;
    const readyWarehouses = warehouseOrigins.origins.filter(
      (origin) =>
        origin.active &&
        origin.status === "configured" &&
        origin.pickupLocation.status === "verified"
    ).length;
    const totalWarehouses = warehouseOrigins.origins.length;

    return {
      configuration,
      overview: {
        courierStatus: providerRuntime.status,
        courierEnvironment: providerRuntime.environment,
        totalWarehouses,
        readyWarehouses,
        totalPhysicalProducts: measurementReadiness.totalPhysicalProducts,
        shippingReadyProducts:
          measurementReadiness.totalPhysicalProducts -
          measurementReadiness.productsBlockedFromQuotePlanning,
        totalPackagingProfiles: packagingProfiles.length,
        activePackagingProfiles,
        productsRequiringAttention:
          measurementReadiness.productsBlockedFromQuotePlanning,
        profilesRequiringAttention,
        legacyPackingRules,
      },
      provider: {
        id: "delhivery",
        runtime: providerRuntime,
        capabilities: {
          serviceability: capabilities.serviceability === true,
          rateEstimation: capabilities.rateEstimation === true,
          expectedTat: capabilities.expectedTat === true,
          expectedTatModes: capabilities.expectedTatModes || [],
          shipmentCreation: capabilities.shipmentCreation === true,
          shipmentReconciliation:
            capabilities.shipmentReconciliation === true,
          cancellation: capabilities.cancellation === true,
          labelRetrieval: capabilities.labelRetrieval === true,
          tracking: capabilities.tracking === true,
        },
        rateEstimationStatus,
        rateEstimationReason: capabilities.rateEstimation
          ? "The configured provider capability supports rate estimation."
          : "Pre-shipment rate estimation remains disabled while the ss parameter semantics await carrier confirmation.",
        supportedModes: getTransportModes(capabilities, providerRuntime),
      },
      warehouseOrigins,
      measurementReadiness,
      transactions,
      readiness: {
        packagePlanningReady: configuration.packagePlanning.ready,
        transactionReady: transactions.status === "ready",
        measurementReady:
          measurementReadiness.totalPhysicalProducts > 0 &&
          measurementReadiness.productsBlockedFromQuotePlanning === 0,
        checkoutEnabled: configuration.checkoutActivation.enabled,
        checkoutActivationStatus: configuration.checkoutActivation.status,
        note:
          "These diagnostics do not enable checkout or contact the carrier.",
      },
    };
  };

  const previewPackage = (input) => {
    const normalized = normalizeCalculatorInput(input);
    const configuration = inspectShippingConfiguration(env);
    if (!configuration.packagePlanning.ready) {
      return {
        ready: false,
        blockers: configuration.packagePlanning.blockers,
        packagePreview: null,
        delhiveryCgm: null,
      };
    }

    const config = getPackagePlanningConfig(env);
    const productId = "000000000000000000000001";
    const weightKg = normalized.weightGrams / 1000;
    const measurements = {
      weight: weightKg,
      length: normalized.lengthCm,
      width: normalized.widthCm,
      height: normalized.heightCm,
    };
    const syntheticProduct = {
      _id: productId,
      title: "Synthetic shipping calculator input",
      isDigital: false,
      shippingRequired: true,
      weight: weightKg,
      weightUnit: "kg",
      length: normalized.lengthCm,
      width: normalized.widthCm,
      height: normalized.heightCm,
      shippingMeasurementVerification: {
        status: "verified",
        source: "product",
        fingerprint: buildVerificationFingerprint({
          productId,
          source: "product",
          measurements,
          weightUnit: "kg",
        }),
      },
    };
    const syntheticProfile = {
      id: "synthetic-verified-profile",
      _id: "synthetic-verified-profile",
      code: "SYNTHETIC",
      name: "Synthetic verified profile",
      type: "carton",
      geometry: "rigid",
      warehouseIds: ["synthetic-preview"],
      internalDimensionsCm: {
        lengthCm:
          normalized.lengthCm + 2 * config.dimensionOverheadCm,
        widthCm:
          normalized.widthCm + 2 * config.dimensionOverheadCm,
        heightCm:
          normalized.heightCm + 2 * config.dimensionOverheadCm,
      },
      externalDimensionsCm: {
        lengthCm:
          normalized.lengthCm + 2 * config.dimensionOverheadCm,
        widthCm:
          normalized.widthCm + 2 * config.dimensionOverheadCm,
        heightCm:
          normalized.heightCm + 2 * config.dimensionOverheadCm,
      },
      emptyPackagingWeightKg: config.packagingWeightOverheadKg,
      maxPayloadWeightKg:
        config.maxPackageWeightKg - config.packagingWeightOverheadKg,
      compatiblePackingClasses: [],
      allowSingleItemPacking: true,
      rotationPolicy: "fixed",
      stackingAllowed: false,
      isActive: true,
      isDefault: true,
      revision: 1,
      verifiedRevision: 1,
    };
    syntheticProfile.verificationFingerprint =
      buildPackagingProfileFingerprint(syntheticProfile);
    const packagePlan = buildSafePackagePlan(
      [
        {
          orderItemIndex: 0,
          product: syntheticProduct,
          productId,
          variantId: null,
          quantity: normalized.quantity,
          warehouseId: "synthetic-preview",
          warehouseName: "Synthetic preview",
          warehouseCode: "PREVIEW",
        },
      ],
      config,
      [syntheticProfile]
    );
    const firstPackage = packagePlan.packages[0];
    const packageCgmEstimates = packagePlan.packages.map((packageItem) => {
      try {
        return {
          packageNumber: packageItem.packageNumber,
          value: toDelhiveryChargeableGrams(
            packageItem.chargeableWeightKg
          ),
          status: "calculated",
          reason:
            "This physical package is converted independently using conservative whole-gram ceiling; no multi-piece request, courier request, or price calculation was made.",
        };
      } catch (error) {
        if (error?.code !== "DELHIVERY_RATE_WEIGHT_INVALID") throw error;
        return {
          packageNumber: packageItem.packageNumber,
          value: null,
          status: "unavailable",
          reason:
            "A positive safe-integer gram value could not be calculated from the package weight.",
        };
      }
    });
    const singlePackageCgm =
      packageCgmEstimates.length === 1
        ? packageCgmEstimates[0]
        : null;

    return {
      ready: true,
      blockers: [],
      previewOnly: true,
      productionPlannerUsed: true,
      hypotheticalProfile: true,
      packagePreview: {
        packingMethod: packagePlan.packingMethod,
        packageCount: packagePlan.packages.length,
        packages: packagePlan.packages.map((packageItem) => ({
          packageNumber: packageItem.packageNumber,
          quantity: packageItem.quantity,
          actualWeightKg: packageItem.actualWeightKg,
          volumetricWeightKg: packageItem.volumetricWeightKg,
          chargeableWeightKg: packageItem.chargeableWeightKg,
          lengthCm: packageItem.lengthCm,
          widthCm: packageItem.widthCm,
          heightCm: packageItem.heightCm,
        })),
        baseWeightKg: weightKg,
        packagingWeightOverheadKg:
          config.packagingWeightOverheadKg,
        dimensionOverheadCm: config.dimensionOverheadCm,
        actualWeightKgPerPackage: firstPackage.actualWeightKg,
        volumetricWeightKgPerPackage:
          firstPackage.volumetricWeightKg,
        chargeableWeightKgPerPackage:
          firstPackage.chargeableWeightKg,
        totalActualWeightKg: packagePlan.packages.reduce(
          (total, packageItem) => total + packageItem.actualWeightKg,
          0
        ),
        baseLengthCm: normalized.lengthCm,
        baseWidthCm: normalized.widthCm,
        baseHeightCm: normalized.heightCm,
        lengthCm: firstPackage.lengthCm,
        widthCm: firstPackage.widthCm,
        heightCm: firstPackage.heightCm,
        packingNote: packagePlan.packingNote,
      },
      delhiveryCgm: {
        status: packageCgmEstimates.every(
          (estimate) => estimate.status === "calculated"
        )
          ? "calculated"
          : "unavailable",
        value: singlePackageCgm?.value ?? null,
        unit: "g",
        reason:
          singlePackageCgm?.reason ||
          "Each physical package has its own independent rate request; no combined multi-piece weight is calculated.",
        packageEstimates: packageCgmEstimates,
        rateEstimationEnabled:
          getProviderRuntimeStatus(env).status === "configured" &&
          providerFactory({ env }).getCapabilities().rateEstimation === true,
      },
    };
  };

  const previewConsolidation = (input) => {
    const normalized = normalizeConsolidationPreviewInput(input);
    const configuration = inspectShippingConfiguration(env);
    const settingByName = new Map(
      configuration.packageSettings.map((setting) => [
        setting.envName,
        typeof setting.value === "number" ? setting.value : null,
      ])
    );
    const partialConfig = {
      weightUnit: env.SHIPPING_WEIGHT_UNIT,
      dimensionUnit: env.SHIPPING_DIMENSION_UNIT,
      maxPackageWeightKg: settingByName.get(
        "SHIPPING_MAX_PACKAGE_WEIGHT_KG"
      ),
      maxPackageLengthCm: settingByName.get(
        "SHIPPING_MAX_PACKAGE_LENGTH_CM"
      ),
      maxPackageWidthCm: settingByName.get(
        "SHIPPING_MAX_PACKAGE_WIDTH_CM"
      ),
      maxPackageHeightCm: settingByName.get(
        "SHIPPING_MAX_PACKAGE_HEIGHT_CM"
      ),
      volumetricDivisorCm3PerKg: settingByName.get(
        "SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG"
      ),
      maxPackagesPerShipment: settingByName.get(
        "SHIPPING_MAX_PACKAGES_PER_SHIPMENT"
      ),
    };
    const configurationBlockers =
      configuration.packagePlanning.blockers.map((setting) => ({
        code: `CONFIGURATION_${setting.envName}`,
        message: setting.reason,
      }));
    const consolidationConfigurationBlockers =
      configurationBlockers.filter(
        (blocker) =>
          ![
            "CONFIGURATION_SHIPPING_PACKAGING_WEIGHT_OVERHEAD_KG",
            "CONFIGURATION_SHIPPING_DIMENSION_OVERHEAD_CM",
          ].includes(blocker.code)
      );

    let individualStrategy;
    if (!configuration.packagePlanning.ready) {
      individualStrategy = {
        ready: false,
        packingMethod: "conservative_single_variant_row",
        packageCount: null,
        packages: [],
        blockers: configurationBlockers,
      };
    } else if (
      normalized.items.some((item) => !item.measurementVerified)
    ) {
      individualStrategy = {
        ready: false,
        packingMethod: "conservative_single_variant_row",
        packageCount: null,
        packages: [],
        blockers: [
          {
            code: "MEASUREMENTS_UNVERIFIED",
            message:
              "Synthetic measurements must be explicitly confirmed before the individual-package comparison.",
          },
        ],
      };
    } else {
      const allocations = normalized.items.map((item, index) => {
        const productId = `preview-product-${index + 1}`;
        const variantId = item.variantId || null;
        const measurements = {
          weight: item.weightKg,
          length: item.lengthCm,
          width: item.widthCm,
          height: item.heightCm,
        };
        const verificationContext = {
          productId,
          variantId,
          source: variantId ? "variant" : "product",
          measurements,
          weightUnit: "kg",
        };
        const verification = {
          status: "verified",
          source: verificationContext.source,
          fingerprint: buildVerificationFingerprint(verificationContext),
        };
        const product = {
          _id: productId,
          title: item.name,
          sku: item.sku,
          isDigital: false,
          shippingRequired: true,
          shippingChargeType: "free",
          weight: item.weightKg,
          weightUnit: "kg",
          length: item.lengthCm,
          width: item.widthCm,
          height: item.heightCm,
          shippingMeasurementVerification: variantId
            ? undefined
            : verification,
          variants: variantId
            ? [
                {
                  _id: variantId,
                  weight: item.weightKg,
                  weightUnit: "kg",
                  length: item.lengthCm,
                  width: item.widthCm,
                  height: item.heightCm,
                  shippingMeasurementVerification: verification,
                },
              ]
            : [],
        };
        return {
          orderItemIndex: index,
          product,
          productId,
          variantId,
          quantity: item.quantity,
          warehouseId: item.warehouseId,
          warehouseName: item.warehouseId,
          warehouseCode: item.warehouseId,
        };
      });
      try {
        const packagePlan = buildSafePackagePlan(
          allocations,
          getPackagePlanningConfig(env),
          normalized.profiles
        );
        individualStrategy = {
          ready: true,
          packingMethod: packagePlan.packingMethod,
          packageCount: packagePlan.packages.length,
          packages: packagePlan.packages.map((packageItem) => ({
            packageNumber: packageItem.packageNumber,
            orderItemIndex: packageItem.orderItemIndex,
            productId: packageItem.productId,
            variantId: packageItem.variantId,
            warehouseId: packageItem.warehouseId,
            quantity: packageItem.quantity,
            productPayloadWeightKg:
              normalized.items[packageItem.orderItemIndex].weightKg,
            packagingTareWeightKg:
              packageItem.actualWeightKg -
              normalized.items[packageItem.orderItemIndex].weightKg,
            actualWeightKg: packageItem.actualWeightKg,
            volumetricWeightKg: packageItem.volumetricWeightKg,
            chargeableWeightKg: packageItem.chargeableWeightKg,
            lengthCm: packageItem.lengthCm,
            widthCm: packageItem.widthCm,
            heightCm: packageItem.heightCm,
          })),
          blockers: [],
        };
      } catch (error) {
        if (!Number.isInteger(error?.statusCode)) throw error;
        individualStrategy = {
          ready: false,
          packingMethod: "conservative_single_variant_row",
          packageCount: null,
          packages: [],
          blockers: [
            {
              code: error.code || "INDIVIDUAL_PLANNER_BLOCKED",
              message: error.message,
            },
          ],
        };
      }
    }

    const allocations = normalized.items.map((item, index) => ({
      orderItemIndex: index,
      productId: item.productId,
      variantId: item.variantId,
      sku: item.sku,
      warehouseId: item.warehouseId,
      measurements: {
        weightKg: item.weightKg,
        lengthCm: item.lengthCm,
        widthCm: item.widthCm,
        heightCm: item.heightCm,
      },
      quantity: item.quantity,
      packingPolicy: item.packingPolicy,
      measurementVerified: item.measurementVerified,
      packingPolicyVerified: item.packingPolicyVerified,
    }));
    const consolidatedStrategy = buildConsolidatedPackagePlan({
      allocations,
      profiles: normalized.profiles,
      config: partialConfig,
      configurationBlockers: consolidationConfigurationBlockers,
    });
    return {
      previewOnly: true,
      productionPlannerUsed: false,
      persistentWritesPerformed: false,
      courierRequestsMade: false,
      pricesGenerated: false,
      configuration: {
        packagePlanningReady: configuration.packagePlanning.ready,
        blockers: configurationBlockers,
      },
      individualStrategy,
      consolidatedStrategy,
    };
  };

  return { getDiagnostics, previewPackage, previewConsolidation };
};

const defaultService = createShippingReadinessService();

module.exports = {
  checkTransactionReadiness,
  createShippingReadinessService,
  normalizeConsolidationPreviewInput,
  normalizeCalculatorInput,
  ...defaultService,
};
