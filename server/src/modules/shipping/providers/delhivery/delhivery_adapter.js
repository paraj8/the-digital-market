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
  normalizeIndianPinCode,
} = require("../../serviceability_evidence");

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

const createDefaultExpressContract = () => ({
  verified: true,
  allowedEnvironmentsByOperation: {
    serviceability: ["staging", "production"],
    rateEstimate: ["staging"],
    createShipment: ["staging"],
    reconcileShipment: ["staging"],
    cancelShipment: ["staging"],
    retrieveLabel: ["staging"],
    trackShipment: ["staging"],
  },
  buildServiceabilityRequest(input) {
    const pinCode = normalizeIndianPinCode(
      input?.destination?.postalCode
    );
    return {
      method: "GET",
      path: "/c/api/pin-codes/json/",
      params: { filter_codes: pinCode },
    };
  },
  mapServiceabilityResponse: (response, input) =>
    mapper.normalizeDelhiveryServiceabilityPayload(
      response,
      normalizeIndianPinCode(input?.destination?.postalCode)
    ),
  buildTrackingRequest(input) {
    const waybill =
      typeof input?.awb === "string" ? input.awb.trim() : "";
    if (!waybill || waybill.length > 100) {
      throw new ShippingError(
        "A valid waybill is required to request Delhivery tracking.",
        400,
        "SHIPPING_TRACKING_WAYBILL_INVALID"
      );
    }
    return {
      method: "GET",
      path: "/api/v1/packages/json/",
      params: { waybill },
    };
  },
  mapTrackingResponse() {
    throw new ShippingError(
      "Delhivery tracking response mapping is unsupported until its response schema is verified.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_UNSUPPORTED"
    );
  },
});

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
  contract = createDefaultExpressContract(),
  httpClient = axios.request,
  mapResponse = mapper,
} = {}) => {
  const hasVerifiedContract = () =>
    contract?.verified === true;

  const hasVerifiedOperation = (operation) => {
    const operationConfig = OPERATION_CONFIG[operation];
    return (
      hasVerifiedContract() &&
      typeof contract[operationConfig.builder] === "function" &&
      typeof contract[operationConfig.map] === "function"
    );
  };

  const getSettings = () => getDelhiveryRuntimeConfig(env);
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

  const request = async (operation, input, settings) => {
    const operationConfig = OPERATION_CONFIG[operation];
    if (
      !hasVerifiedOperation(operation) ||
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
      throw normalizeHttpError(error, settings.baseUrl);
    }
    if (isRedirectStatus(response?.status)) {
      throw createRedirectError(
        response.status,
        getHeader(response.headers, "location"),
        settings.baseUrl
      );
    }

    try {
      return mapResponse[operationConfig.method](
        response.data,
        contract,
        input
      );
    } catch (error) {
      if (error instanceof ShippingError) {
        throw error;
      }
      throw new ShippingError(
        "Delhivery response could not be normalized.",
        502,
        "SHIPPING_PROVIDER_RESPONSE_INVALID"
      );
    }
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
        hasVerifiedOperation(operation);
      const anyAvailable = Object.keys(OPERATION_CONFIG).some(
        operationAvailable
      );
      return {
        providerId: "delhivery",
        serviceability: operationAvailable("serviceability"),
        rateEstimation: operationAvailable("rateEstimate"),
        shipmentCreation: operationAvailable("createShipment"),
        shipmentReconciliation: operationAvailable("reconcileShipment"),
        cancellationReconciliation:
          operationAvailable("reconcileShipment") &&
          contract.supportsCancellationReconciliation === true,
        cancellation: operationAvailable("cancelShipment"),
        labelRetrieval: operationAvailable("retrieveLabel"),
        tracking: operationAvailable("trackShipment"),
        trackingWebhookVerification: false,
        configurationStatus: anyAvailable
          ? "verified_contract_configured"
          : "contract_not_configured",
      };
    },
    async serviceability(input) {
      const settings = getSettings();
      return request("serviceability", input, settings);
    },
    async rateEstimate(input) {
      const settings = getSettings();
      return request("rateEstimate", input, settings);
    },
    async createShipment(input) {
      if (!hasVerifiedOperation("createShipment")) {
        throw unsupportedOperation("Delhivery", "shipment creation");
      }
      return request("createShipment", input, getSettings());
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
  createDelhiveryAdapter,
  normalizeHttpError,
};
