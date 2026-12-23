const axios = require("axios");
const {
  getDelhiveryRuntimeConfig,
} = require("../../shipping_config");
const {
  ShippingError,
  contractNotConfigured,
} = require("../../shipping_errors");
const {
  unsupportedOperation,
} = require("../../shipping_provider_contract");
const mapper = require("./delhivery_mapper");
const {
  normalizeAddressPinCode,
} = require("../../serviceability_evidence");
const {
  DELHIVERY_ENDPOINT_REGISTRY,
} = require("./delhivery_endpoint_registry");
const {
  buildDelhiveryLabelRequest,
  isValidAwb,
} = require("./delhivery_operations_preparation");
const {
  downloadDelhiveryLabelDocument,
} = require("./delhivery_label_download");

const READ_ONLY_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_READ_ONLY_CACHE_ENTRIES = 1000;
const DELHIVERY_RATE_ESTIMATE_MODE = "S";
const DELHIVERY_RATE_ESTIMATE_STATUS = "Delivered";
const DELHIVERY_PRODUCTION_MANUAL_OPERATIONS = new Set([
  "createShipment",
  "reconcileShipment",
  "cancelShipment",
  "retrieveLabel",
  "trackShipment",
]);
const READ_ONLY_RATE_WINDOW_MS = 5 * 60 * 1000;
const READ_ONLY_OPERATION_BUDGETS = {
  serviceability: {
    env: "DELHIVERY_SERVICEABILITY_REQUEST_BUDGET",
    defaultLimit: 4500,
  },
  rateEstimate: {
    env: "DELHIVERY_RATE_ESTIMATION_REQUEST_BUDGET",
    defaultLimit: 50,
  },
  expectedTat: {
    env: "DELHIVERY_EXPECTED_TAT_REQUEST_BUDGET",
    defaultLimit: 750,
  },
};
const READ_ONLY_DIAGNOSTIC_OPERATIONS = new Set([
  "serviceability",
  "rateEstimate",
  "expectedTat",
]);
const DIAGNOSTIC_SAFE_VALUE_KEYS = new Set([
  "success",
  "status",
  "status_type",
  "statustype",
  "statusType",
  "status_code",
  "statusCode",
  "code",
  "error_code",
  "errorCode",
  "waybill",
  "awb",
  "upload_wbn",
  "cancelled",
  "cancellation",
  "pickup_id",
  "request_id",
  "error",
  "cash_pickups_count",
  "cash_pickups",
  "cod_count",
  "cod_amount",
  "package_count",
  "replacement_count",
  "prepaid_count",
  "pickups_count",
  "success_count",
  "failed_count",
]);
const DIAGNOSTIC_SAFE_TEXT_KEYS = new Set(["rmk"]);
const DIAGNOSTIC_PRIVATE_KEY =
  /token|authorization|password|secret|phone|mobile|email|address|consignee|customer|buyer|contact|name|postal|pincode|(^|_)pin($|_)/i;

const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getDiagnosticPrivateValues = (input, apiToken) => {
  const values = [apiToken];
  for (const address of [input?.destination, input?.warehouse]) {
    if (!address || typeof address !== "object") continue;
    for (const field of [
      "fullName",
      "contactPerson",
      "phone",
      "email",
      "addressLine1",
      "addressLine2",
      "landmark",
      "postalCode",
      "pin",
      "pincode",
    ]) {
      values.push(address[field]);
    }
  }
  return values.filter(
    (value) => typeof value === "string" && value.trim().length >= 3
  );
};

const sanitizeProviderMessage = (value, privateValues) => {
  let message = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
  for (const privateValue of privateValues) {
    message = message.replace(
      new RegExp(escapeRegex(privateValue), "gi"),
      "[redacted]"
    );
  }
  return message
    .replace(/\b(?:Bearer|Token)\s+\S+/gi, "[redacted]")
    .replace(
      /\b(?:api[_ -]?key|password|secret|authorization)\s*[:=]\s*\S+/gi,
      "[redacted]"
    )
    .replace(
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      "[redacted]"
    )
    .replace(/\b(?:\+?91[\s.-]?)?[6-9]\d{9}\b/g, "[redacted]")
    .replace(/\b[1-9]\d{5}\b/g, "[redacted]");
};

const sanitizeProviderResponse = (
  value,
  depth = 0,
  key = "",
  privateValues = []
) => {
  if (DIAGNOSTIC_PRIVATE_KEY.test(key)) return "[redacted]";
  if (value === null) return null;
  if (typeof value === "string") {
    if (DIAGNOSTIC_SAFE_TEXT_KEYS.has(key.toLowerCase())) {
      return sanitizeProviderMessage(value, privateValues);
    }
    return DIAGNOSTIC_SAFE_VALUE_KEYS.has(key.toLowerCase())
      ? value.slice(0, 120)
      : { type: "string" };
  }
  if (typeof value === "number") {
    return DIAGNOSTIC_SAFE_VALUE_KEYS.has(key.toLowerCase()) &&
      Number.isFinite(value)
      ? value
      : { type: "number" };
  }
  if (typeof value === "boolean") {
    return DIAGNOSTIC_SAFE_VALUE_KEYS.has(key.toLowerCase())
      ? value
      : { type: "boolean" };
  }
  if (Buffer.isBuffer(value)) {
    return { type: "binary", byteLength: value.length };
  }
  if (Array.isArray(value)) {
    return {
      type: "array",
      length: value.length,
      items:
        depth < 4
          ? value
              .slice(0, 10)
              .map((item) =>
                sanitizeProviderResponse(
                  item,
                  depth + 1,
                  "",
                  privateValues
                )
              )
          : undefined,
    };
  }
  if (value && typeof value === "object") {
    if (depth >= 4) return { type: "object" };
    const fields = {};
    for (const [field, fieldValue] of Object.entries(value).slice(0, 40)) {
      if (DIAGNOSTIC_PRIVATE_KEY.test(field)) {
        fields[field] = "[redacted]";
      } else {
        fields[field] = sanitizeProviderResponse(
          fieldValue,
          depth + 1,
          field,
          privateValues
        );
      }
    }
    return { type: "object", fields };
  }
  return { type: typeof value };
};

const makeProviderDiagnostic = (
  httpStatus,
  response,
  input,
  apiToken
) => ({
  httpStatus: Number.isInteger(httpStatus) ? httpStatus : null,
  response: sanitizeProviderResponse(
    response,
    0,
    "",
    getDiagnosticPrivateValues(input, apiToken)
  ),
});

const OPERATION_CONFIG = {
  serviceability: {
    builder: "buildServiceabilityRequest",
    map: "mapServiceabilityResponse",
    method: "mapServiceabilityResponse",
  },
  rateEstimate: {
    builder: "buildRateEstimateRequest",
    map: "mapRateEstimateResponse",
    method: "mapRateEstimateResponse",
  },
  expectedTat: {
    builder: "buildExpectedTatRequest",
    map: "mapExpectedTatResponse",
    method: "mapExpectedTatResponse",
  },
  createShipment: {
    builder: "buildShipmentRequest",
    map: "mapShipmentResponse",
    method: "mapShipmentResponse",
  },
  reconcileShipment: {
    builder: "buildReconciliationRequest",
    map: "mapReconciliationResponse",
    method: "mapReconciliationResponse",
  },
  cancelShipment: {
    builder: "buildCancellationRequest",
    map: "mapCancellationResponse",
    method: "mapCancellationResponse",
  },
  retrieveLabel: {
    builder: "buildLabelRequest",
    map: "mapLabelResponse",
    method: "mapLabelResponse",
  },
  trackShipment: {
    builder: "buildTrackingRequest",
    map: "mapTrackingResponse",
    method: "mapTrackingResponse",
  },
};

const toDelhiveryChargeableGrams = (chargeableWeightKg) => {
  const rawGrams = Number(chargeableWeightKg) * 1000;
  const nearestInteger = Math.round(rawGrams);
  const floatingPointTolerance =
    Number.EPSILON * Math.max(1, Math.abs(rawGrams)) * 4;
  const chargeableWeightGrams =
    Math.abs(rawGrams - nearestInteger) <= floatingPointTolerance
      ? nearestInteger
      : Math.ceil(rawGrams);
  if (
    !Number.isSafeInteger(chargeableWeightGrams) ||
    chargeableWeightGrams <= 0
  ) {
    throw new ShippingError(
      "Delhivery rate estimation requires a positive chargeable weight that can be represented in whole grams.",
      422,
      "DELHIVERY_RATE_WEIGHT_INVALID"
    );
  }
  return chargeableWeightGrams;
};

const toDelhiveryShipmentWeightGrams = (grossWeightKg) => {
  const grams = Number(grossWeightKg) * 1000;
  if (!Number.isFinite(grams) || grams <= 0) {
    throw new ShippingError(
      "Delhivery shipment weight must be positive kilograms.",
      422,
      "DELHIVERY_SHIPMENT_WEIGHT_INVALID"
    );
  }
  return grams;
};

const createDefaultExpressContract = ({
  rateCurrency = process.env.DELHIVERY_RATE_CURRENCY,
} = {}) => {
  const normalizedRateCurrency =
    typeof rateCurrency === "string"
      ? rateCurrency.trim().toUpperCase()
      : "";
  return ({
  verified: true,
  supportsTracking: true,
  supportsCancellationReconciliation: true,
  liveVerifiedOperations: [
    "serviceability",
    "rateEstimate",
    "expectedTat",
  ],
  manualTestingOperations: [...DELHIVERY_PRODUCTION_MANUAL_OPERATIONS],
  allowedEnvironmentsByOperation: {
    serviceability: ["staging", "production"],
    rateEstimate: ["staging", "production"],
    expectedTat: ["production"],
    createShipment: ["staging", "production"],
    reconcileShipment: ["staging", "production"],
    cancelShipment: ["staging", "production"],
    retrieveLabel: ["staging", "production"],
    trackShipment: ["staging", "production"],
  },
  buildServiceabilityRequest(input) {
    const pinCode = normalizeAddressPinCode(input?.destination);
    return {
      method: DELHIVERY_ENDPOINT_REGISTRY.serviceability.method,
      path: DELHIVERY_ENDPOINT_REGISTRY.serviceability.path,
      params: { filter_codes: pinCode },
    };
  },
  mapServiceabilityResponse: (response, input) =>
    mapper.normalizeDelhiveryServiceabilityPayload(
      response,
      normalizeAddressPinCode(input?.destination)
    ),
  mapRateEstimateResponse: (response, input) =>
    mapper.normalizeDelhiveryRateEstimatePayload(response, {
      currency: normalizedRateCurrency,
      shipmentStatus: input?.shipmentStatus,
      chargeableWeightGrams: toDelhiveryChargeableGrams(
        input?.packages?.[0]?.chargeableWeightKg
      ),
      volumetricDivisorCm3PerKg:
        input?.volumetricDivisorCm3PerKg,
    }),
  mapExpectedTatResponse: (response) =>
    mapper.normalizeDelhiveryExpectedTatPayload(response),
  buildRateEstimateRequest(input) {
    const originPin = normalizeAddressPinCode(input?.origin);
    const destinationPin = normalizeAddressPinCode(input?.destination);
    const transportMode = input?.shippingMode;
    const shipmentStatus = input?.shipmentStatus;
    const packages = input?.packages;
    if (
      !["E", "S"].includes(transportMode) ||
      !["Delivered", "RTO", "DTO"].includes(shipmentStatus) ||
      !Array.isArray(packages) ||
      packages.length !== 1 ||
      input?.paymentMode !== "prepaid"
    ) {
      throw new ShippingError(
        "Delhivery rate estimation requires a verified transport mode, shipment status, prepaid payment mode, and a single package.",
        503,
        "DELHIVERY_RATE_CONTRACT_NOT_CONFIGURED"
      );
    }

    const chargeableWeightGrams = toDelhiveryChargeableGrams(
      packages[0]?.chargeableWeightKg
    );

    return {
      method: DELHIVERY_ENDPOINT_REGISTRY.rateEstimate.method,
      path: DELHIVERY_ENDPOINT_REGISTRY.rateEstimate.path,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      params: {
        md: transportMode,
        ss: shipmentStatus,
        d_pin: destinationPin,
        o_pin: originPin,
        cgm: chargeableWeightGrams,
        pt: "Pre-paid",
      },
    };
  },
  buildExpectedTatRequest(input) {
    const originPin = normalizeAddressPinCode(input?.origin);
    const destinationPin = normalizeAddressPinCode(input?.destination);
    const transportMode = input?.transportMode;
    if (!["S", "E", "N"].includes(transportMode)) {
      throw new ShippingError(
        "A Delhivery expected-TAT transport mode must be configured.",
        503,
        "DELHIVERY_TAT_MODE_NOT_CONFIGURED"
      );
    }
    const params = {
      origin_pin: originPin,
      destination_pin: destinationPin,
      mot: transportMode,
    };
    if (input?.expectedPickupDate !== undefined) {
      const pickupDate =
        typeof input.expectedPickupDate === "string"
          ? /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(
              input.expectedPickupDate
            )
          : null;
      const pickupDateParts = pickupDate?.slice(1).map(Number);
      const date = pickupDateParts
        ? new Date(
            Date.UTC(
              pickupDateParts[0],
              pickupDateParts[1] - 1,
              pickupDateParts[2],
              pickupDateParts[3],
              pickupDateParts[4]
            )
          )
        : null;
      if (
        !pickupDate ||
        !date ||
        date.getUTCFullYear() !== pickupDateParts[0] ||
        date.getUTCMonth() !== pickupDateParts[1] - 1 ||
        date.getUTCDate() !== pickupDateParts[2] ||
        date.getUTCHours() !== pickupDateParts[3] ||
        date.getUTCMinutes() !== pickupDateParts[4]
      ) {
        throw new ShippingError(
          "The expected pickup date must be valid and use YYYY-MM-DD HH:mm.",
          400,
          "DELHIVERY_TAT_PICKUP_DATE_INVALID"
        );
      }
      params.expected_pickup_date = input.expectedPickupDate;
    }
    return {
      method: DELHIVERY_ENDPOINT_REGISTRY.expectedTat.method,
      path: DELHIVERY_ENDPOINT_REGISTRY.expectedTat.path,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      params,
    };
  },
  buildTrackingRequest(input) {
    const rawWaybills = input?.awbs ?? input?.awb;
    const waybills = Array.isArray(rawWaybills)
      ? rawWaybills
      : typeof rawWaybills === "string"
        ? rawWaybills.split(",")
        : [];
    const normalizedWaybills = waybills.map((waybill) =>
      typeof waybill === "string" ? waybill.trim() : ""
    );
    if (
      normalizedWaybills.length < 1 ||
      normalizedWaybills.length > 50 ||
      normalizedWaybills.some(
        (waybill, index) =>
          !waybill ||
          waybill.length > 100 ||
          /[\u0000-\u001f\u007f,]/.test(waybill) ||
          waybills[index] !== waybill
      ) ||
      new Set(normalizedWaybills).size !== normalizedWaybills.length
    ) {
      throw new ShippingError(
        "Delhivery tracking requires 1-50 distinct, valid waybill strings.",
        400,
        "SHIPPING_TRACKING_WAYBILL_INVALID"
      );
    }
    const params = { waybill: normalizedWaybills.join(",") };
    if (input?.refIds !== undefined && input.refIds !== null) {
      if (
        typeof input.refIds !== "string" ||
        /[\u0000-\u001f\u007f]/.test(input.refIds)
      ) {
        throw new ShippingError(
          "Delhivery tracking reference IDs must be a string.",
          400,
          "SHIPPING_TRACKING_REFERENCE_INVALID"
        );
      }
      if (input.refIds.trim()) params.ref_ids = input.refIds.trim();
    }
    return {
      method: DELHIVERY_ENDPOINT_REGISTRY.tracking.method,
      path: DELHIVERY_ENDPOINT_REGISTRY.tracking.path,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      params,
    };
  },
  mapTrackingResponse: (response, input) =>
    mapper.normalizeDelhiveryTrackingPayload(response, {
      expectedAwb: input?.awb,
    }),
  buildShipmentRequest(input) {
    return mapper.buildDelhiveryShipmentRequest(input);
  },
  mapShipmentResponse: (response, input) =>
    mapper.normalizeDelhiveryShipmentPayload(response, {
      shipmentReference: input?.providerOrderReference,
    }),
  buildReconciliationRequest(input) {
    if (!isValidAwb(input?.awb)) {
      throw new ShippingError(
        "A known AWB is required to reconcile a Delhivery shipment.",
        409,
        "DELHIVERY_RECONCILIATION_AWB_REQUIRED"
      );
    }
    return this.buildTrackingRequest({ awb: input.awb });
  },
  mapReconciliationResponse: (response, input) =>
    mapper.normalizeDelhiveryReconciliationPayload(response, {
      target: input?.reconciliationTarget,
      expectedAwb: input?.awb,
      shipmentReference:
        input?.providerShipmentReference || input?.providerOrderReference,
    }),
  buildLabelRequest(input) {
    return buildDelhiveryLabelRequest({
      awb: input?.awb,
      pdfSize: input?.pdfSize,
    });
  },
  mapLabelResponse: (response) =>
    mapper.normalizeDelhiveryLabelPayload(response),
  buildCancellationRequest(input) {
    if (!isValidAwb(input?.awb)) {
      throw new ShippingError(
        "A valid Delhivery waybill is required to prepare cancellation.",
        400,
        "DELHIVERY_CANCELLATION_AWB_INVALID"
      );
    }
    return {
      method: DELHIVERY_ENDPOINT_REGISTRY.cancelShipment.method,
      path: DELHIVERY_ENDPOINT_REGISTRY.cancelShipment.path,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      data: {
        waybill: input.awb,
        cancellation: "true",
      },
    };
  },
  mapCancellationResponse: (response) =>
    mapper.normalizeDelhiveryCancellationPayload(response),
  });
};

const isRedirectStatus = (status) =>
  Number.isInteger(status) && status >= 300 && status < 400;

const getHeader = (headers, name) => {
  if (typeof headers?.get === "function") {
    return headers.get(name);
  }
  const normalizedName = name.toLowerCase();
  const entry = Object.entries(headers || {}).find(
    ([headerName]) => headerName.toLowerCase() === normalizedName
  );
  return entry?.[1];
};

const createRedirectError = (status, location, baseUrl) => {
  let destinationHostname;
  if (typeof location === "string") {
    try {
      const destination = new URL(location, baseUrl);
      if (
        destination.protocol === "https:" &&
        !destination.username &&
        !destination.password
      ) {
        destinationHostname = destination.hostname;
      }
    } catch {
      destinationHostname = undefined;
    }
  }

  const destination = destinationHostname
    ? ` Destination hostname: ${destinationHostname}.`
    : "";
  return new ShippingError(
    `Delhivery returned HTTP ${status} redirect.${destination} Automatic redirects are disabled; verify the destination before allowing it.`,
    502,
    "SHIPPING_PROVIDER_REDIRECTED"
  );
};

const normalizeHttpError = (error, baseUrl) => {
  if (
    error?.code === "ECONNABORTED" ||
    error?.code === "ETIMEDOUT" ||
    error?.name === "TimeoutError"
  ) {
    return new ShippingError(
      "Delhivery request timed out.",
      504,
      "SHIPPING_PROVIDER_TIMEOUT"
    );
  }
  if (error?.response) {
    if (isRedirectStatus(error.response.status)) {
      return createRedirectError(
        error.response.status,
        getHeader(error.response.headers, "location"),
        baseUrl
      );
    }
    if ([401, 403].includes(error.response.status)) {
      return new ShippingError(
        "Delhivery rejected the server-side Express credentials.",
        502,
        "SHIPPING_PROVIDER_AUTH_FAILED"
      );
    }
    const statusCode =
      error.response.status === 429 ? 503 : 502;
    return new ShippingError(
      "Delhivery could not complete the shipping request.",
      statusCode,
      error.response.status === 429
        ? "SHIPPING_PROVIDER_RATE_LIMITED"
        : "SHIPPING_PROVIDER_REJECTED"
    );
  }
  return new ShippingError(
    "Delhivery is temporarily unavailable.",
    502,
    "SHIPPING_PROVIDER_UNAVAILABLE"
  );
};

const createDelhiveryAdapter = ({
  env = process.env,
  contract = createDefaultExpressContract({
    rateCurrency: env.DELHIVERY_RATE_CURRENCY,
  }),
  httpClient = axios.request,
  mapResponse = mapper,
  now = () => Date.now(),
} = {}) => {
  const serviceabilityCache = new Map();
  const serviceabilityRequests = new Map();
  const rateEstimateCache = new Map();
  const rateEstimateRequests = new Map();
  const expectedTatCache = new Map();
  const expectedTatRequests = new Map();
  const operationRequestTimes = new Map();

  const hasVerifiedContract = () =>
    contract?.verified === true;

  const hasVerifiedOperation = (operation) => {
    if (
      operation === "rateEstimate" &&
      (env.DELHIVERY_RATE_CONTRACT_VERIFIED !== "true" ||
        env.DELHIVERY_RATE_CURRENCY?.trim().toUpperCase() !== "INR")
    ) {
      return false;
    }
    const operationConfig = OPERATION_CONFIG[operation];
    const implementationReady =
      hasVerifiedContract() &&
      typeof contract[operationConfig.builder] === "function" &&
      typeof contract[operationConfig.map] === "function";
    if (!implementationReady) return false;

    if (contract.manualTestingOperations?.includes(operation)) {
      return (
        env.DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED === "true" &&
        env.DELHIVERY_EXPRESS_API_ENV === "production"
      );
    }
    return (
      !Array.isArray(contract.liveVerifiedOperations) ||
      contract.liveVerifiedOperations.includes(operation)
    );
  };

  const getSettings = () => getDelhiveryRuntimeConfig(env);
  const validateRateEstimateInput = (input, settings = getSettings()) => {
    if (!hasVerifiedOperation("rateEstimate")) {
      throw contractNotConfigured();
    }
    let requestOptions;
    try {
      requestOptions = contract.buildRateEstimateRequest(input, {
        baseUrl: settings.baseUrl,
        environment: settings.environment,
      });
    } catch (error) {
      if (error instanceof ShippingError) throw error;
      throw contractNotConfigured();
    }
    const divisor = input?.volumetricDivisorCm3PerKg;
    if (!Number.isSafeInteger(divisor) || divisor <= 0) {
      throw new ShippingError(
        "Delhivery rate normalization requires a positive whole-number volumetric divisor.",
        422,
        "DELHIVERY_RATE_DIVISOR_INVALID"
      );
    }
    return requestOptions;
  };
  const enforceOperationRequestBudget = (operation) => {
    const budget = READ_ONLY_OPERATION_BUDGETS[operation];
    if (!budget) {
      throw unsupportedOperation("Delhivery", "read-only diagnostics");
    }
    const configuredLimit = env[budget.env];
    const rawLimit =
      configuredLimit === undefined ? "" : String(configuredLimit).trim();
    const limit =
      rawLimit === ""
        ? budget.defaultLimit
        : Number(rawLimit);
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > budget.defaultLimit
    ) {
      throw new ShippingError(
        `${budget.env} must be a whole number from 1 to ${budget.defaultLimit}.`,
        503,
        "SHIPPING_CONFIGURATION_INVALID"
      );
    }

    const currentTime = now();
    const requestTimes =
      operationRequestTimes.get(operation) || [];
    while (
      requestTimes.length > 0 &&
      requestTimes[0] <= currentTime - READ_ONLY_RATE_WINDOW_MS
    ) {
      requestTimes.shift();
    }
    if (requestTimes.length >= limit) {
      throw new ShippingError(
        `Delhivery ${operation} request budget is exhausted.`,
        503,
        "SHIPPING_PROVIDER_RATE_LIMITED"
      );
    }
    requestTimes.push(currentTime);
    operationRequestTimes.set(operation, requestTimes);
  };
  const isAllowedEnvironment = (operation, environment) => {
    if (contract?.allowedEnvironmentsByOperation) {
      const operationEnvironments =
        contract.allowedEnvironmentsByOperation[operation];
      return (
        Array.isArray(operationEnvironments) &&
        operationEnvironments.includes(environment)
      );
    }
    return (
      !Array.isArray(contract?.allowedEnvironments) ||
      contract.allowedEnvironments.includes(environment)
    );
  };

  const request = async (
    operation,
    input,
    settings,
    { rawDiagnostic = false } = {}
  ) => {
    const operationConfig = OPERATION_CONFIG[operation];
    if (
      !hasVerifiedContract() ||
      typeof contract?.[operationConfig?.builder] !== "function" ||
      (!rawDiagnostic &&
        typeof contract?.[operationConfig?.map] !== "function") ||
      (rawDiagnostic &&
        (!READ_ONLY_DIAGNOSTIC_OPERATIONS.has(operation) ||
          !isReadOnlyGetOperation(operation))) ||
      !isAllowedEnvironment(operation, settings.environment)
    ) {
      throw contractNotConfigured();
    }
    let requestOptions;
    try {
      requestOptions = contract[operationConfig.builder](input, {
        baseUrl: settings.baseUrl,
        environment: settings.environment,
      });
    } catch (error) {
      if (error instanceof ShippingError) {
        throw error;
      }
      throw contractNotConfigured();
    }
    if (
      !requestOptions ||
      !["GET", "POST", "PUT", "DELETE"].includes(requestOptions.method) ||
      (rawDiagnostic && requestOptions.method !== "GET") ||
      (rawDiagnostic &&
        (requestOptions.path !==
          DELHIVERY_ENDPOINT_REGISTRY[operation]?.path ||
          requestOptions.method !==
            DELHIVERY_ENDPOINT_REGISTRY[operation]?.method)) ||
      typeof requestOptions.path !== "string" ||
      !requestOptions.path ||
      requestOptions.path.startsWith("//")
    ) {
      throw contractNotConfigured();
    }

    let url;
    try {
      url = new URL(requestOptions.path, settings.baseUrl);
    } catch {
      throw contractNotConfigured();
    }
    if (url.origin !== new URL(settings.baseUrl).origin) {
      throw contractNotConfigured();
    }

    let response;
    try {
      const headers = Object.entries(requestOptions.headers || {}).reduce(
        (safeHeaders, [name, value]) => {
          if (name.toLowerCase() !== "authorization") {
            safeHeaders[name] = value;
          }
          return safeHeaders;
        },
        {}
      );
      headers.Authorization = `Token ${settings.apiToken}`;
      response = await httpClient({
        method: requestOptions.method,
        url: url.toString(),
        headers,
        params: requestOptions.params,
        data: requestOptions.data,
        timeout: settings.providerTimeoutMs,
        maxRedirects: 0,
      });
    } catch (error) {
      const normalizedError = normalizeHttpError(error, settings.baseUrl);
      normalizedError.providerDiagnostic = makeProviderDiagnostic(
        error?.response?.status,
        error?.response?.data,
        input,
        settings.apiToken
      );
      throw normalizedError;
    }
    if (isRedirectStatus(response?.status)) {
      throw createRedirectError(
        response.status,
        getHeader(response.headers, "location"),
        settings.baseUrl
      );
    }

    if (rawDiagnostic) {
      return {
        status: response?.status ?? null,
        data: response?.data,
      };
    }

    try {
      const normalized = mapResponse[operationConfig.method](
        response.data,
        contract,
        input,
        { httpStatus: response?.status ?? null }
      );
      if (
        normalized &&
        typeof normalized === "object" &&
        DELHIVERY_PRODUCTION_MANUAL_OPERATIONS.has(operation)
      ) {
        normalized.providerDiagnostic = makeProviderDiagnostic(
          response?.status,
          response.data,
          input,
          settings.apiToken
        );
      }
      return normalized;
    } catch (error) {
      if (error instanceof ShippingError) {
        error.providerDiagnostic = makeProviderDiagnostic(
          response?.status,
          response.data,
          input,
          settings.apiToken
        );
        throw error;
      }
      const normalizedError = new ShippingError(
        "Delhivery response could not be normalized.",
        502,
        "SHIPPING_PROVIDER_RESPONSE_INVALID"
      );
      normalizedError.providerDiagnostic = makeProviderDiagnostic(
        response?.status,
        response.data,
        input,
        settings.apiToken
      );
      throw normalizedError;
    }
  };

  const isReadOnlyGetOperation = (operation) =>
    ["serviceability", "rateEstimate", "expectedTat"].includes(operation);

  const requestServiceability = async (input) => {
    const settings = getSettings();
    const pinCode = normalizeAddressPinCode(input?.destination);
    const cacheKey = `${settings.environment}:${pinCode}`;
    const cached = serviceabilityCache.get(cacheKey);
    if (cached && cached.expiresAt > now()) {
      return cached.response;
    }
    if (cached) {
      serviceabilityCache.delete(cacheKey);
    }
    const pending = serviceabilityRequests.get(cacheKey);
    if (pending) {
      return pending;
    }

    enforceOperationRequestBudget("serviceability");
    const requestPromise = request(
      "serviceability",
      {
        ...input,
        destination: {
          ...input.destination,
          postalCode: pinCode,
        },
      },
      settings
    )
      .then((response) => {
        while (
          serviceabilityCache.size >=
          MAX_READ_ONLY_CACHE_ENTRIES
        ) {
          const oldestKey = serviceabilityCache.keys().next().value;
          if (oldestKey === undefined) break;
          serviceabilityCache.delete(oldestKey);
        }
        serviceabilityCache.set(cacheKey, {
          response,
          expiresAt: now() + READ_ONLY_CACHE_TTL_MS,
        });
        return response;
      })
      .finally(() => {
        if (serviceabilityRequests.get(cacheKey) === requestPromise) {
          serviceabilityRequests.delete(cacheKey);
        }
      });
    serviceabilityRequests.set(cacheKey, requestPromise);
    return requestPromise;
  };

  const requestExpectedTat = async (input) => {
    const settings = getSettings();
    const normalizedInput = {
      ...input,
      origin: {
        ...input?.origin,
        postalCode: normalizeAddressPinCode(input?.origin),
      },
      destination: {
        ...input?.destination,
        postalCode: normalizeAddressPinCode(input?.destination),
      },
    };
    const cacheKey = JSON.stringify([
      settings.environment,
      normalizedInput.origin.postalCode,
      normalizedInput.destination.postalCode,
      normalizedInput.transportMode,
      normalizedInput.expectedPickupDate || null,
    ]);

    contract.buildExpectedTatRequest(normalizedInput, {
      baseUrl: settings.baseUrl,
      environment: settings.environment,
    });

    const cached = expectedTatCache.get(cacheKey);
    if (cached && cached.expiresAt > now()) {
      return cached.response;
    }
    if (cached) {
      expectedTatCache.delete(cacheKey);
    }
    const pending = expectedTatRequests.get(cacheKey);
    if (pending) {
      return pending;
    }

    enforceOperationRequestBudget("expectedTat");
    const requestPromise = request(
      "expectedTat",
      normalizedInput,
      settings
    )
      .then((response) => {
        while (
          expectedTatCache.size >= MAX_READ_ONLY_CACHE_ENTRIES
        ) {
          const oldestKey = expectedTatCache.keys().next().value;
          if (oldestKey === undefined) break;
          expectedTatCache.delete(oldestKey);
        }
        expectedTatCache.set(cacheKey, {
          response,
          expiresAt: now() + READ_ONLY_CACHE_TTL_MS,
        });
        return response;
      })
      .finally(() => {
        if (expectedTatRequests.get(cacheKey) === requestPromise) {
          expectedTatRequests.delete(cacheKey);
        }
      });
    expectedTatRequests.set(cacheKey, requestPromise);
    return requestPromise;
  };

  const requestRateEstimate = async (
    input,
    { settings = getSettings(), rawDiagnostic = false } = {}
  ) => {
    if (!rawDiagnostic && !hasVerifiedOperation("rateEstimate")) {
      throw contractNotConfigured();
    }

    const requestOptions = rawDiagnostic
      ? (() => {
          try {
            return contract.buildRateEstimateRequest(input, {
              baseUrl: settings.baseUrl,
              environment: settings.environment,
            });
          } catch (error) {
            if (error instanceof ShippingError) throw error;
            throw contractNotConfigured();
          }
        })()
      : validateRateEstimateInput(input, settings);
    if (
      !requestOptions ||
      requestOptions.method !== "GET" ||
      requestOptions.path !== DELHIVERY_ENDPOINT_REGISTRY.rateEstimate.path
    ) {
      throw contractNotConfigured();
    }

    const cacheKey = JSON.stringify([
      settings.environment,
      requestOptions.path,
      requestOptions.params || {},
      input?.volumetricDivisorCm3PerKg ?? null,
      rawDiagnostic,
    ]);
    const cached = rateEstimateCache.get(cacheKey);
    if (cached && cached.expiresAt > now()) return cached.response;
    if (cached) rateEstimateCache.delete(cacheKey);

    const pending = rateEstimateRequests.get(cacheKey);
    if (pending) return pending;

    enforceOperationRequestBudget("rateEstimate");
    const requestPromise = request("rateEstimate", input, settings, {
      rawDiagnostic,
    })
      .then((response) => {
        while (rateEstimateCache.size >= MAX_READ_ONLY_CACHE_ENTRIES) {
          const oldestKey = rateEstimateCache.keys().next().value;
          if (oldestKey === undefined) break;
          rateEstimateCache.delete(oldestKey);
        }
        rateEstimateCache.set(cacheKey, {
          response,
          expiresAt: now() + READ_ONLY_CACHE_TTL_MS,
        });
        return response;
      })
      .finally(() => {
        if (rateEstimateRequests.get(cacheKey) === requestPromise) {
          rateEstimateRequests.delete(cacheKey);
        }
      });
    rateEstimateRequests.set(cacheKey, requestPromise);
    return requestPromise;
  };

  const adapter = {
    id: "delhivery",
    getCapabilities() {
      const settings = (() => {
        try {
          return getSettings();
        } catch {
          return null;
        }
      })();
      const operationAvailable = (operation) =>
        settings !== null &&
        isAllowedEnvironment(operation, settings.environment) &&
        hasVerifiedOperation(operation) &&
        (operation !== "trackShipment" || contract.supportsTracking !== false);
      const anyAvailable = Object.keys(OPERATION_CONFIG).some(
        operationAvailable
      );
      const operationStatuses = Object.fromEntries(
        Object.keys(OPERATION_CONFIG).map((operation) => [
          operation,
          operationAvailable(operation)
            ? contract.manualTestingOperations?.includes(operation)
              ? "manual_testing"
              : "live_verified"
            : "incomplete",
        ])
      );
      return {
        providerId: "delhivery",
        serviceability: operationAvailable("serviceability"),
        rateEstimation: operationAvailable("rateEstimate"),
        expectedTat: operationAvailable("expectedTat"),
        expectedTatModes: operationAvailable("expectedTat")
          ? ["S"]
          : [],
        shipmentCreation: operationAvailable("createShipment"),
        shipmentReconciliation: operationAvailable("reconcileShipment"),
        cancellationReconciliation:
          operationAvailable("reconcileShipment") &&
          contract.supportsCancellationReconciliation === true,
        cancellation: operationAvailable("cancelShipment"),
        labelRetrieval: operationAvailable("retrieveLabel"),
        tracking: operationAvailable("trackShipment"),
        trackingWebhookVerification: false,
        manualTestingEnabled:
          env.DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED === "true" &&
          settings?.environment === "production",
        operationStatuses,
        configurationStatus: anyAvailable
          ? operationStatuses.createShipment === "manual_testing"
            ? "manual_testing_enabled"
            : "verified_contract_configured"
          : "contract_not_configured",
      };
    },
    async serviceability(input) {
      return requestServiceability(input);
    },
    async rateEstimate(input) {
      return requestRateEstimate(input);
    },
    validateRateEstimateInput,
    async expectedTat(input) {
      if (!hasVerifiedOperation("expectedTat")) {
        throw unsupportedOperation(
          "Delhivery",
          "expected delivery-time estimation"
        );
      }
      return requestExpectedTat(input);
    },
    async readOnlyDiagnostic(operation, input) {
      if (!READ_ONLY_DIAGNOSTIC_OPERATIONS.has(operation)) {
        throw unsupportedOperation(
          "Delhivery",
          "read-only diagnostics for this operation"
        );
      }
      const settings = getSettings();
      if (operation === "rateEstimate") {
        return requestRateEstimate(input, {
          settings,
          rawDiagnostic: true,
        });
      }
      enforceOperationRequestBudget(operation);
      return request(operation, input, settings, {
        rawDiagnostic: true,
      });
    },
    async createShipment(input) {
      if (!hasVerifiedOperation("createShipment")) {
        throw unsupportedOperation("Delhivery", "shipment creation");
      }
      return request("createShipment", input, getSettings());
    },
    validateShipmentInput(input) {
      if (typeof contract?.buildShipmentRequest !== "function") {
        throw contractNotConfigured();
      }
      contract.buildShipmentRequest(input);
    },
    async reconcileShipment(input) {
      if (!hasVerifiedOperation("reconcileShipment")) {
        throw unsupportedOperation("Delhivery", "shipment reconciliation");
      }
      return request("reconcileShipment", input, getSettings());
    },
    async cancelShipment(input) {
      if (!hasVerifiedOperation("cancelShipment")) {
        throw unsupportedOperation("Delhivery", "shipment cancellation");
      }
      return request("cancelShipment", input, getSettings());
    },
    async retrieveLabel(input) {
      if (!hasVerifiedOperation("retrieveLabel")) {
        throw unsupportedOperation("Delhivery", "label retrieval");
      }
      return request("retrieveLabel", input, getSettings());
    },
    async downloadLabelDocument(input) {
      if (!hasVerifiedOperation("retrieveLabel")) {
        throw unsupportedOperation("Delhivery", "label download");
      }
      return downloadDelhiveryLabelDocument(input?.url, { httpClient });
    },
    async trackShipment(input) {
      if (!hasVerifiedOperation("trackShipment")) {
        throw unsupportedOperation("Delhivery", "tracking");
      }
      return request("trackShipment", input, getSettings());
    },
    async verifyTrackingWebhook() {
      throw unsupportedOperation(
        "Delhivery",
        "tracking webhook verification"
      );
    },
  };

  return adapter;
};

module.exports = {
  createDefaultExpressContract,
  createDelhiveryAdapter,
  normalizeHttpError,
  toDelhiveryChargeableGrams,
  toDelhiveryShipmentWeightGrams,
};
