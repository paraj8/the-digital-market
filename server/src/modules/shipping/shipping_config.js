const { ShippingError } = require("./shipping_errors");

const DELHIVERY_EXPRESS_STAGING_BASE_URL =
  "https://staging-express.delhivery.com";
const DELHIVERY_EXPRESS_PRODUCTION_BASE_URL =
  "https://track.delhivery.com";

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
  if (raw === undefined || raw.trim() === "") {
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
  const environmentUrl = String(env[environmentUrlName] || "").trim();
  const legacyBaseUrl = String(
    env.DELHIVERY_EXPRESS_API_BASE_URL || ""
  ).trim();
  const baseUrl =
    environmentUrl ||
    legacyBaseUrl ||
    (environment === "staging"
      ? DELHIVERY_EXPRESS_STAGING_BASE_URL
      : "");

  let apiToken = String(env.DELHIVERY_EXPRESS_TOKEN || "").trim();
  if (/[\r\n]/.test(apiToken)) {
    apiToken = "";
  }
  if (/^Token\b/i.test(apiToken)) {
    apiToken = apiToken.replace(/^Token[ \t]+/i, "").trim();
  }
  if (!apiToken || /^Token\b/i.test(apiToken) || /[\r\n]/.test(apiToken)) {
    throw new ShippingError(
      "DELHIVERY_EXPRESS_TOKEN must contain a non-empty API token.",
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
      ? DELHIVERY_EXPRESS_STAGING_BASE_URL
      : DELHIVERY_EXPRESS_PRODUCTION_BASE_URL;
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
  getServiceabilityEvidenceTtlMinutes,
  getDelhiveryRuntimeConfig,
  isShippingCheckoutEnabled,
};
