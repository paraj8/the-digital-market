const { ShippingError } = require("./shipping_errors");
const {
  DELHIVERY_BASE_URLS,
} = require("./providers/delhivery/delhivery_endpoint_registry");

const isShippingCheckoutEnabled = (env = process.env) => {
  const value = env.SHIPPING_CHECKOUT_ENABLED;
  if (value === undefined || value === "" || value === "false") {
    return false;
  }
  if (value === "true") {
    return true;
  }
  throw new ShippingError(
    "SHIPPING_CHECKOUT_ENABLED must be set to true or false.",
    503,
    "SHIPPING_CONFIGURATION_INVALID"
  );
};

const parseNumber = (
  env,
  name,
  { allowZero = false, integer = false } = {}
) => {
  const raw = env[name];
  if (raw === undefined || String(raw).trim() === "") {
    throw new ShippingError(
      `Shipping configuration ${name} is required.`,
      503,
      "SHIPPING_CONFIGURATION_INVALID"
    );
  }
  const value = Number(raw);
  if (
    !Number.isFinite(value) ||
    (integer && !Number.isInteger(value)) ||
    (allowZero ? value < 0 : value <= 0)
  ) {
    throw new ShippingError(
      `Shipping configuration ${name} is invalid.`,
      503,
      "SHIPPING_CONFIGURATION_INVALID"
    );
  }
  return value;
};

const parseOptionalWeight = (env, name, fallback) => {
  if (env[name] === undefined || env[name].trim() === "") {
    return fallback;
  }
  const value = Number(env[name]);
  if (!Number.isFinite(value) || value < 0) {
    throw new ShippingError(
      `Shipping scoring configuration ${name} is invalid.`,
      503,
      "SHIPPING_CONFIGURATION_INVALID"
    );
  }
  return value;
};

const getShippingConfig = (env = process.env) => {
  const packageConfig = getPackagePlanningConfig(env);
  const weights = {
    cost: parseOptionalWeight(env, "SHIPPING_SCORE_COST_WEIGHT", 0.6),
    eta: parseOptionalWeight(env, "SHIPPING_SCORE_ETA_WEIGHT", 0.4),
    performance: parseOptionalWeight(
      env,
      "SHIPPING_SCORE_PERFORMANCE_WEIGHT",
      0
    ),
  };
  if (Object.values(weights).every((weight) => weight === 0)) {
    throw new ShippingError(
      "At least one courier selection scoring weight must be greater than zero.",
      503,
      "SHIPPING_CONFIGURATION_INVALID"
    );
  }

  const quoteTtlMinutes =
    env.SHIPPING_QUOTE_TTL_MINUTES === undefined
      ? 10
      : Number(env.SHIPPING_QUOTE_TTL_MINUTES);
  if (
    !Number.isInteger(quoteTtlMinutes) ||
    quoteTtlMinutes < 1 ||
    quoteTtlMinutes > 1440
  ) {
    throw new ShippingError(
      "SHIPPING_QUOTE_TTL_MINUTES must be a whole number from 1 to 1440.",
      503,
      "SHIPPING_CONFIGURATION_INVALID"
    );
  }

  const providerTimeoutMs =
    env.SHIPPING_PROVIDER_TIMEOUT_MS === undefined
      ? 5000
      : Number(env.SHIPPING_PROVIDER_TIMEOUT_MS);
  if (
    !Number.isInteger(providerTimeoutMs) ||
    providerTimeoutMs < 100 ||
    providerTimeoutMs > 30000
  ) {
    throw new ShippingError(
      "SHIPPING_PROVIDER_TIMEOUT_MS must be a whole number from 100 to 30000.",
      503,
      "SHIPPING_CONFIGURATION_INVALID"
    );
  }

  return {
    ...packageConfig,
    quoteTtlMinutes,
    providerTimeoutMs,
    scoringWeights: weights,
  };
};

const getPackagePlanningConfig = (env = process.env) => {
  const weightUnit = env.SHIPPING_WEIGHT_UNIT;
  const dimensionUnit = env.SHIPPING_DIMENSION_UNIT;
  if (weightUnit !== "kg" || dimensionUnit !== "cm") {
    throw new ShippingError(
      "Shipping units must be configured as SHIPPING_WEIGHT_UNIT=kg and SHIPPING_DIMENSION_UNIT=cm.",
      503,
      "SHIPPING_CONFIGURATION_INVALID"
    );
  }
  return {
    weightUnit,
    dimensionUnit,
    maxPackageWeightKg: parseNumber(
      env,
      "SHIPPING_MAX_PACKAGE_WEIGHT_KG"
    ),
    maxPackageLengthCm: parseNumber(
      env,
      "SHIPPING_MAX_PACKAGE_LENGTH_CM"
    ),
    maxPackageWidthCm: parseNumber(
      env,
      "SHIPPING_MAX_PACKAGE_WIDTH_CM"
    ),
    maxPackageHeightCm: parseNumber(
      env,
      "SHIPPING_MAX_PACKAGE_HEIGHT_CM"
    ),
    volumetricDivisorCm3PerKg: parseNumber(
      env,
      "SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG"
    ),
    packagingWeightOverheadKg: parseNumber(
      env,
      "SHIPPING_PACKAGING_WEIGHT_OVERHEAD_KG",
      { allowZero: true }
    ),
    dimensionOverheadCm: parseNumber(
      env,
      "SHIPPING_DIMENSION_OVERHEAD_CM",
      { allowZero: true }
    ),
    maxPackagesPerShipment: parseNumber(
      env,
      "SHIPPING_MAX_PACKAGES_PER_SHIPMENT",
      { integer: true }
    ),
  };
};

const inspectShippingConfiguration = (env = process.env) => {
  const numericSettings = [
    {
      key: "maxPackageWeight",
      envName: "SHIPPING_MAX_PACKAGE_WEIGHT_KG",
      unit: "kg",
      description: "Caps actual packed weight for each planned package.",
      options: {},
    },
    {
      key: "maxPackageLength",
      envName: "SHIPPING_MAX_PACKAGE_LENGTH_CM",
      unit: "cm",
      description: "Enforces the carrier's maximum package length.",
      options: {},
    },
    {
      key: "maxPackageWidth",
      envName: "SHIPPING_MAX_PACKAGE_WIDTH_CM",
      unit: "cm",
      description: "Enforces the carrier's maximum package width.",
      options: {},
    },
    {
      key: "maxPackageHeight",
      envName: "SHIPPING_MAX_PACKAGE_HEIGHT_CM",
      unit: "cm",
      description: "Enforces the carrier's maximum package height.",
      options: {},
    },
    {
      key: "volumetricDivisor",
      envName: "SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG",
      unit: "cm^3/kg",
      description: "Converts package volume into volumetric weight.",
      options: {},
    },
    {
      key: "packagingWeightOverhead",
      envName: "SHIPPING_PACKAGING_WEIGHT_OVERHEAD_KG",
      unit: "kg",
      description: "Adds the configured packaging weight to each unit.",
      options: { allowZero: true },
    },
    {
      key: "dimensionOverhead",
      envName: "SHIPPING_DIMENSION_OVERHEAD_CM",
      unit: "cm per side",
      description: "Adds twice this allowance to each package dimension.",
      options: { allowZero: true },
    },
    {
      key: "maxPackagesPerShipment",
      envName: "SHIPPING_MAX_PACKAGES_PER_SHIPMENT",
      unit: "packages",
      description: "Bounds package expansion for a single shipment.",
      options: { integer: true },
    },
  ];

  const numericEntries = numericSettings.map((setting) => {
    const raw = env[setting.envName];
    if (raw === undefined || String(raw).trim() === "") {
      return {
        key: setting.key,
        envName: setting.envName,
        value: null,
        unit: setting.unit,
        status: "missing",
        reason: `${setting.envName} is required. ${setting.description}`,
      };
    }

    try {
      return {
        key: setting.key,
        envName: setting.envName,
        value: parseNumber(env, setting.envName, setting.options),
        unit: setting.unit,
        status: "configured",
        reason: setting.description,
      };
    } catch {
      return {
        key: setting.key,
        envName: setting.envName,
        value: null,
        unit: setting.unit,
        status: "invalid",
        reason: `${setting.envName} must be a ${setting.options.allowZero ? "non-negative" : "positive"} ${setting.unit} value${setting.options.integer ? " expressed as a whole number" : ""}.`,
      };
    }
  });

  const unitEntries = [
    {
      key: "weightUnit",
      envName: "SHIPPING_WEIGHT_UNIT",
      expectedValue: "kg",
      unit: "kg",
      description: "Internal and stored weights must use kilograms.",
    },
    {
      key: "dimensionUnit",
      envName: "SHIPPING_DIMENSION_UNIT",
      expectedValue: "cm",
      unit: "cm",
      description: "Internal and stored dimensions must use centimetres.",
    },
  ].map((setting) => {
    const raw = env[setting.envName];
    const value = typeof raw === "string" ? raw : "";
    if (!value.trim()) {
      return {
        key: setting.key,
        envName: setting.envName,
        value: null,
        unit: setting.unit,
        status: "missing",
        reason: `${setting.envName}=${setting.expectedValue} is required. ${setting.description}`,
      };
    }
    if (value !== setting.expectedValue) {
      return {
        key: setting.key,
        envName: setting.envName,
        value,
        unit: setting.unit,
        status: "invalid",
        reason: `${setting.envName} must be ${setting.expectedValue}. ${setting.description}`,
      };
    }
    return {
      key: setting.key,
      envName: setting.envName,
      value,
      unit: setting.unit,
      status: "configured",
      reason: setting.description,
    };
  });

  const checkoutRaw = env.SHIPPING_CHECKOUT_ENABLED;
  const checkoutActivation =
    checkoutRaw === undefined || checkoutRaw === ""
      ? {
          envName: "SHIPPING_CHECKOUT_ENABLED",
          value: false,
          enabled: false,
          status: "missing",
          reason:
            "Checkout remains disabled by the safe default. Set this to true only after carrier rate semantics and operational readiness are confirmed.",
        }
      : checkoutRaw === "true" || checkoutRaw === "false"
        ? {
            envName: "SHIPPING_CHECKOUT_ENABLED",
            value: checkoutRaw === "true",
            enabled: checkoutRaw === "true",
            status: "configured",
            reason:
              checkoutRaw === "true"
                ? "Shipping checkout is explicitly enabled."
                : "Shipping checkout is explicitly disabled.",
          }
        : {
            envName: "SHIPPING_CHECKOUT_ENABLED",
            value: false,
            enabled: false,
            status: "invalid",
            reason:
              "SHIPPING_CHECKOUT_ENABLED accepts only the exact values true or false. Invalid values fail closed.",
          };

  const packageSettings = [...unitEntries, ...numericEntries];
  const blockers = packageSettings.filter(
    (setting) => setting.status !== "configured"
  );
  return {
    packageSettings,
    packagePlanning: {
      status: blockers.length === 0 ? "ready" : "blocked",
      ready: blockers.length === 0,
      blockers,
    },
    checkoutActivation,
  };
};

const getServiceabilityEvidenceTtlMinutes = (env = process.env) => {
  const ttlMinutes =
    env.SHIPPING_SERVICEABILITY_EVIDENCE_TTL_MINUTES === undefined
      ? 5
      : Number(env.SHIPPING_SERVICEABILITY_EVIDENCE_TTL_MINUTES);
  if (
    !Number.isInteger(ttlMinutes) ||
    ttlMinutes < 1 ||
    ttlMinutes > 60
  ) {
    throw new ShippingError(
      "SHIPPING_SERVICEABILITY_EVIDENCE_TTL_MINUTES must be a whole number from 1 to 60.",
      503,
      "SHIPPING_CONFIGURATION_INVALID"
    );
  }
  return ttlMinutes;
};

const getDelhiveryRuntimeConfig = (env = process.env) => {
  const environment = String(env.DELHIVERY_EXPRESS_API_ENV || "")
    .trim()
    .toLowerCase();
  if (!["staging", "production"].includes(environment)) {
    throw new ShippingError(
      "DELHIVERY_EXPRESS_API_ENV must be staging or production.",
      503,
      "DELHIVERY_API_CONTRACT_NOT_CONFIGURED"
    );
  }

  const environmentUrlName =
    environment === "staging"
      ? "DELHIVERY_EXPRESS_STAGING_BASE_URL"
      : "DELHIVERY_EXPRESS_PRODUCTION_BASE_URL";
  const environmentTokenName =
    environment === "staging"
      ? "DELHIVERY_EXPRESS_STAGING_TOKEN"
      : "DELHIVERY_EXPRESS_PRODUCTION_TOKEN";
  const environmentUrl = String(env[environmentUrlName] || "").trim();
  const legacyBaseUrl = String(
    env.DELHIVERY_EXPRESS_API_BASE_URL || ""
  ).trim();
  const baseUrl =
    environmentUrl ||
    legacyBaseUrl ||
    (environment === "staging"
      ? DELHIVERY_BASE_URLS.staging
      : "");

  let apiToken = String(
    env[environmentTokenName] || env.DELHIVERY_EXPRESS_TOKEN || ""
  ).trim();
  if (/[\r\n]/.test(apiToken)) {
    apiToken = "";
  }
  if (/^Token\b/i.test(apiToken)) {
    apiToken = apiToken.replace(/^Token[ \t]+/i, "").trim();
  }
  if (!apiToken || /^Token\b/i.test(apiToken) || /[\r\n]/.test(apiToken)) {
    throw new ShippingError(
      `${environmentTokenName} or DELHIVERY_EXPRESS_TOKEN must contain a non-empty API token.`,
      503,
      "DELHIVERY_API_CONTRACT_NOT_CONFIGURED"
    );
  }

  if (!baseUrl) {
    throw new ShippingError(
      `Delhivery Express requires ${environmentUrlName} when using ${environment}.`,
      503,
      "DELHIVERY_API_CONTRACT_NOT_CONFIGURED"
    );
  }

  const parseBaseUrl = (value) => {
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new ShippingError(
        "Delhivery base URL configuration is invalid.",
        503,
        "DELHIVERY_API_CONTRACT_NOT_CONFIGURED"
      );
    }
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      /[?#]/.test(value) ||
      parsed.search ||
      parsed.hash ||
      parsed.pathname !== "/"
    ) {
      throw new ShippingError(
        "Delhivery Express base URL must be a trusted HTTPS origin without credentials, path, query, or fragment.",
        503,
        "DELHIVERY_API_CONTRACT_NOT_CONFIGURED"
      );
    }
    return parsed;
  };

  const parsedBaseUrl = parseBaseUrl(baseUrl);
  if (environmentUrl && legacyBaseUrl) {
    const parsedLegacyBaseUrl = parseBaseUrl(legacyBaseUrl);
    if (parsedLegacyBaseUrl.href !== parsedBaseUrl.href) {
      throw new ShippingError(
        "Delhivery Express base URL settings conflict.",
        503,
        "DELHIVERY_API_CONTRACT_NOT_CONFIGURED"
      );
    }
  }

  const expectedOrigin =
    environment === "staging"
      ? DELHIVERY_BASE_URLS.staging
      : DELHIVERY_BASE_URLS.production;
  if (parsedBaseUrl.origin !== expectedOrigin) {
    throw new ShippingError(
      "Delhivery Express base URL does not match the configured HTTPS environment.",
      503,
      "DELHIVERY_API_CONTRACT_NOT_CONFIGURED"
    );
  }

  const providerTimeoutMs =
    env.SHIPPING_PROVIDER_TIMEOUT_MS === undefined
      ? 5000
      : Number(env.SHIPPING_PROVIDER_TIMEOUT_MS);
  if (
    !Number.isInteger(providerTimeoutMs) ||
    providerTimeoutMs < 100 ||
    providerTimeoutMs > 30000
  ) {
    throw new ShippingError(
      "SHIPPING_PROVIDER_TIMEOUT_MS must be a whole number from 100 to 30000.",
      503,
      "SHIPPING_CONFIGURATION_INVALID"
    );
  }

  return {
    baseUrl: parsedBaseUrl.toString(),
    environment,
    apiToken,
    providerTimeoutMs,
  };
};

module.exports = {
  getShippingConfig,
  getPackagePlanningConfig,
  inspectShippingConfiguration,
  getServiceabilityEvidenceTtlMinutes,
  getDelhiveryRuntimeConfig,
  isShippingCheckoutEnabled,
};
