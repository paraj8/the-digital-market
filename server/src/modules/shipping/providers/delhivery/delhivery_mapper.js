const { ShippingError, contractNotConfigured } = require(
  "../../shipping_errors"
);

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const invalidServiceabilityResponse = () =>
  new ShippingError(
    "Delhivery serviceability response did not match the verified PIN-code response.",
    502,
    "SHIPPING_PROVIDER_RESPONSE_INVALID"
  );

const normalizeDelhiveryServiceabilityPayload = (
  response,
  requestedPinCode
) => {
  if (
    !/^[1-9]\d{5}$/.test(requestedPinCode || "") ||
    !isRecord(response) ||
    !Array.isArray(response.delivery_codes)
  ) {
    throw invalidServiceabilityResponse();
  }

  if (response.delivery_codes.length === 0) {
    return {
      serviceable: false,
      reason: "Delhivery returned no serviceability record for this PIN.",
      pinCode: requestedPinCode,
      city: null,
      district: null,
      state: null,
      prepaidSupported: null,
      codSupported: null,
      pickupSupported: null,
      outOfDeliveryArea: null,
      provider: "delhivery",
      metadata: { deliveryCodeCount: 0 },
    };
  }
  if (response.delivery_codes.length !== 1) {
    throw invalidServiceabilityResponse();
  }

  const postalCode = response.delivery_codes[0]?.postal_code;
  if (!isRecord(postalCode)) {
    throw invalidServiceabilityResponse();
  }

  const returnedPin =
    typeof postalCode.pin === "number" &&
    Number.isInteger(postalCode.pin)
      ? String(postalCode.pin)
      : typeof postalCode.pin === "string"
        ? postalCode.pin.trim()
        : "";
  if (returnedPin !== requestedPinCode) {
    throw invalidServiceabilityResponse();
  }

  const parseFlag = (value) => {
    if (typeof value !== "string") {
      throw invalidServiceabilityResponse();
    }
    const normalized = value.trim().toUpperCase();
    if (normalized === "Y") return true;
    if (normalized === "N") return false;
    throw invalidServiceabilityResponse();
  };
  const parseLocation = (value) => {
    if (value == null) return null;
    if (typeof value !== "string" || value.trim().length > 120) {
      throw invalidServiceabilityResponse();
    }
    return value.trim() || null;
  };
  const prepaidSupported = parseFlag(postalCode.pre_paid);
  const codSupported = parseFlag(postalCode.cod);
  const pickupSupported = parseFlag(postalCode.pickup);
  const outOfDeliveryArea = parseFlag(postalCode.is_oda);
  const serviceable =
    prepaidSupported && pickupSupported && !outOfDeliveryArea;

  if (postalCode.center != null && !Array.isArray(postalCode.center)) {
    throw invalidServiceabilityResponse();
  }

  return {
    serviceable,
    reason: serviceable
      ? null
      : !prepaidSupported
        ? "Prepaid delivery is not available for this PIN."
        : !pickupSupported
          ? "Pickup is not available for this PIN."
          : "This PIN is marked out of the delivery area.",
    pinCode: requestedPinCode,
    city: parseLocation(postalCode.city),
    district: parseLocation(postalCode.district),
    state: parseLocation(postalCode.state_code),
    prepaidSupported,
    codSupported,
    pickupSupported,
    outOfDeliveryArea,
    provider: "delhivery",
    metadata: {
      deliveryCodeCount: response.delivery_codes.length,
      centerCount: Array.isArray(postalCode.center)
        ? postalCode.center.length
        : null,
    },
  };
};

const mapServiceabilityResponse = (response, contract, input) => {
  if (typeof contract?.mapServiceabilityResponse !== "function") {
    throw contractNotConfigured();
  }
  let normalized;
  try {
    normalized = contract.mapServiceabilityResponse(response, input);
  } catch (error) {
    if (error instanceof ShippingError) {
      throw error;
    }
    throw new ShippingError(
      "Delhivery serviceability response could not be normalized.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  if (
    !normalized ||
    typeof normalized.serviceable !== "boolean" ||
    (normalized.reason != null &&
      typeof normalized.reason !== "string")
  ) {
    throw new ShippingError(
      "Delhivery serviceability response did not match the verified normalized contract.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  return {
    serviceable: normalized.serviceable,
    reason: normalized.serviceable
      ? null
      : normalized.reason || "Route is not serviceable.",
    pinCode: normalized.pinCode ?? null,
    city: normalized.city ?? null,
    district: normalized.district ?? null,
    state: normalized.state ?? null,
    prepaidSupported: normalized.prepaidSupported ?? null,
    codSupported: normalized.codSupported ?? null,
    pickupSupported: normalized.pickupSupported ?? null,
    outOfDeliveryArea: normalized.outOfDeliveryArea ?? null,
    provider:
      typeof normalized.provider === "string"
        ? normalized.provider
        : "delhivery",
    metadata: isRecord(normalized.metadata)
      ? normalized.metadata
      : {},
  };
};

const mapRateEstimateResponse = (response, contract) => {
  if (typeof contract?.mapRateEstimateResponse !== "function") {
    throw contractNotConfigured();
  }
  let normalized;
  try {
    normalized = contract.mapRateEstimateResponse(response);
  } catch {
    throw new ShippingError(
      "Delhivery rate response could not be normalized.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  if (
    !normalized ||
    !Number.isFinite(normalized.estimatedCost) ||
    normalized.estimatedCost < 0 ||
    typeof normalized.currency !== "string" ||
    !/^[A-Z]{3}$/.test(normalized.currency.trim().toUpperCase()) ||
    (normalized.estimatedDeliveryDays !== null &&
      normalized.estimatedDeliveryDays !== undefined &&
      (!Number.isFinite(normalized.estimatedDeliveryDays) ||
        normalized.estimatedDeliveryDays < 0)) ||
    (normalized.historicalPerformance !== null &&
      normalized.historicalPerformance !== undefined &&
      (!Number.isFinite(normalized.historicalPerformance) ||
        normalized.historicalPerformance < 0 ||
        normalized.historicalPerformance > 1))
  ) {
    throw new ShippingError(
      "Delhivery rate response did not match the verified normalized contract.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  return {
    estimatedCost: normalized.estimatedCost,
    currency: normalized.currency.trim().toUpperCase(),
    estimatedDeliveryDays: normalized.estimatedDeliveryDays ?? null,
    historicalPerformance: normalized.historicalPerformance ?? null,
  };
};

const normalizeDelhiveryExpectedTatPayload = (response) => {
  if (
    !isRecord(response) ||
    response.success !== true ||
    !isRecord(response.data) ||
    !Number.isFinite(response.data.tat) ||
    response.data.tat < 0
  ) {
    throw new ShippingError(
      "Delhivery Expected TAT response did not match the verified successful response schema.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  return { tatDays: response.data.tat };
};

const mapExpectedTatResponse = (response, contract) => {
  if (typeof contract?.mapExpectedTatResponse !== "function") {
    throw contractNotConfigured();
  }
  let normalized;
  try {
    normalized = contract.mapExpectedTatResponse(response);
  } catch (error) {
    if (error instanceof ShippingError) {
      throw error;
    }
    throw new ShippingError(
      "Delhivery Expected TAT response could not be normalized.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  if (
    !normalized ||
    !Number.isFinite(normalized.tatDays) ||
    normalized.tatDays < 0
  ) {
    throw new ShippingError(
      "Delhivery Expected TAT response did not match the verified normalized contract.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  return { tatDays: normalized.tatDays };
};

const normalizeWithContract = (response, contract, method, operationLabel) => {
  if (typeof contract?.[method] !== "function") {
    throw contractNotConfigured();
  }
  try {
    return contract[method](response);
  } catch (error) {
    if (error instanceof ShippingError) {
      throw error;
    }
    throw new ShippingError(
      `Delhivery ${operationLabel} response could not be normalized.`,
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
};

const mapShipmentResponse = (response, contract) => {
  const normalized = normalizeWithContract(
    response,
    contract,
    "mapShipmentResponse",
    "shipment"
  );
  if (
    !normalized ||
    typeof normalized.shipmentReference !== "string" ||
    !normalized.shipmentReference.trim() ||
    (normalized.awb != null && typeof normalized.awb !== "string") ||
    (normalized.actualCourierCost != null &&
      (!Number.isFinite(normalized.actualCourierCost.amount) ||
        normalized.actualCourierCost.amount < 0 ||
        typeof normalized.actualCourierCost.currency !== "string" ||
        !/^[A-Z]{3}$/.test(
          normalized.actualCourierCost.currency.trim().toUpperCase()
        )))
  ) {
    throw new ShippingError(
      "Delhivery shipment response did not match the verified normalized contract.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  return {
    shipmentReference: normalized.shipmentReference.trim(),
    awb: normalized.awb?.trim() || null,
    actualCourierCost: normalized.actualCourierCost
      ? {
          amount: normalized.actualCourierCost.amount,
          currency: normalized.actualCourierCost.currency
            .trim()
            .toUpperCase(),
        }
      : null,
  };
};

const mapReconciliationResponse = (response, contract) => {
  const normalized = normalizeWithContract(
    response,
    contract,
    "mapReconciliationResponse",
    "reconciliation"
  );
  if (
    !normalized ||
    ![
      "found",
      "not_found",
      "unknown",
      "cancelled",
      "active",
    ].includes(normalized.status) ||
    (normalized.status === "found" &&
      (typeof normalized.shipmentReference !== "string" ||
        !normalized.shipmentReference.trim())) ||
    (["cancelled", "active"].includes(normalized.status) &&
      normalized.shipmentReference != null &&
      typeof normalized.shipmentReference !== "string") ||
    (normalized.awb != null && typeof normalized.awb !== "string")
  ) {
    throw new ShippingError(
      "Delhivery reconciliation response did not match the verified normalized contract.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  return {
    status: normalized.status,
    shipmentReference: normalized.shipmentReference?.trim() || null,
    awb: normalized.awb?.trim() || null,
  };
};

const mapCancellationResponse = (response, contract) => {
  const normalized = normalizeWithContract(
    response,
    contract,
    "mapCancellationResponse",
    "cancellation"
  );
  if (!normalized || typeof normalized.cancelled !== "boolean") {
    throw new ShippingError(
      "Delhivery cancellation response did not match the verified normalized contract.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  return { cancelled: normalized.cancelled };
};

const mapLabelResponse = (response, contract) => {
  const normalized = normalizeWithContract(
    response,
    contract,
    "mapLabelResponse",
    "label"
  );
  let url;
  try {
    url = new URL(normalized?.url);
  } catch {
    url = null;
  }
  if (
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (normalized?.contentType != null &&
      typeof normalized.contentType !== "string")
  ) {
    throw new ShippingError(
      "Delhivery label response did not match the verified normalized contract.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  return {
    url: url.toString(),
    contentType: normalized.contentType || null,
  };
};

const TRACKING_STATUSES = require("../../tracking_event_model").TRACKING_STATUSES;

const mapDelhiveryDocumentedForwardStatus = (statusType, status) => {
  const pair = `${String(statusType ?? "").trim().toUpperCase()}|${String(
    status ?? ""
  )
    .trim()
    .toLowerCase()}`;
  const documentedForwardStatuses = {
    "UD|manifested": "shipment_created",
    "UD|not picked": "shipment_created",
    "UD|in transit": "in_transit",
    "UD|pending": "in_transit",
    "UD|dispatched": "out_for_delivery",
    "DL|delivered": "delivered",
  };
  return documentedForwardStatuses[pair] || "unknown";
};

const mapTrackingTimestamp = (value) => {
  if (value == null) return { occurredAt: null, timestampIssue: "missing" };
  if (
    typeof value === "string" &&
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(
      value
    )
  ) {
    return { occurredAt: null, timestampIssue: "invalid" };
  }
  if (!(value instanceof Date) && typeof value !== "string") {
    return { occurredAt: null, timestampIssue: "invalid" };
  }
  const occurredAt = new Date(value);
  return Number.isFinite(occurredAt.getTime())
    ? { occurredAt, timestampIssue: null }
    : { occurredAt: null, timestampIssue: "invalid" };
};

const mapTrackingResponse = (response, contract) => {
  const normalized = normalizeWithContract(
    response,
    contract,
    "mapTrackingResponse",
    "tracking"
  );
  if (
    !normalized ||
    !TRACKING_STATUSES.includes(normalized.status) ||
    !Array.isArray(normalized.events) ||
    normalized.events.some(
      (event) =>
        !event ||
        !TRACKING_STATUSES.includes(event.status) ||
        (event.description != null &&
          typeof event.description !== "string") ||
        (event.providerEventId != null &&
          typeof event.providerEventId !== "string") ||
        (event.location != null &&
          (typeof event.location !== "object" ||
            Array.isArray(event.location)))
    )
  ) {
    throw new ShippingError(
      "Delhivery tracking response did not match the verified normalized contract.",
      502,
      "SHIPPING_PROVIDER_RESPONSE_INVALID"
    );
  }
  return {
    status: normalized.status,
    events: normalized.events.map((event) => ({
      status: event.status,
      eventCode: event.status,
      providerEventId: event.providerEventId || null,
      ...mapTrackingTimestamp(event.occurredAt),
      description: (event.description || "").slice(0, 300),
      location: event.location || null,
    })),
  };
};

module.exports = {
  mapServiceabilityResponse,
  normalizeDelhiveryServiceabilityPayload,
  mapRateEstimateResponse,
  normalizeDelhiveryExpectedTatPayload,
  mapExpectedTatResponse,
  mapShipmentResponse,
  mapReconciliationResponse,
  mapCancellationResponse,
  mapLabelResponse,
  mapDelhiveryDocumentedForwardStatus,
  mapTrackingResponse,
};
