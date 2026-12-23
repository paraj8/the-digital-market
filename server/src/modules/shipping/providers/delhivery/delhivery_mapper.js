const { ShippingError, contractNotConfigured } = require(
  "../../shipping_errors"
);
const { normalizeAddressPinCode } = require("../../serviceability_evidence");

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const invalidServiceabilityResponse = () =>
  new ShippingError(
    "Delhivery serviceability response did not match the verified PIN-code response.",
    502,
    "SHIPPING_PROVIDER_RESPONSE_INVALID"
  );
const invalidRateEstimateResponse = () =>
  new ShippingError(
    "Delhivery rate response did not match the captured, validated response contract.",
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

const toRatePaise = (value) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  const scaled = value * 100;
  const paise = Math.round(scaled);
  return Number.isSafeInteger(paise) &&
    Math.abs(scaled - paise) <= 1e-7
    ? paise
    : null;
};

const normalizeDelhiveryRateEstimatePayload = (
  response,
  {
    currency,
    shipmentStatus,
    chargeableWeightGrams,
    volumetricDivisorCm3PerKg,
  } = {}
) => {
  if (
    !Array.isArray(response) ||
    response.length !== 1 ||
    !isRecord(response[0]) ||
    currency !== "INR" ||
    !["Delivered", "RTO", "DTO"].includes(shipmentStatus) ||
    !Number.isSafeInteger(chargeableWeightGrams) ||
    chargeableWeightGrams <= 0 ||
    !Number.isSafeInteger(volumetricDivisorCm3PerKg) ||
    volumetricDivisorCm3PerKg <= 0
  ) {
    throw invalidRateEstimateResponse();
  }

  const record = response[0];
  const grossAmountPaise = toRatePaise(record.gross_amount);
  const totalAmountPaise = toRatePaise(record.total_amount);
  const taxData = record.tax_data;
  if (
    record.status !== shipmentStatus ||
    typeof record.zone !== "string" ||
    !record.zone.trim() ||
    record.charged_weight !== chargeableWeightGrams ||
    record.divisor !== volumetricDivisorCm3PerKg ||
    typeof record.wt_sop_type !== "string" ||
    !record.wt_sop_type.trim() ||
    grossAmountPaise === null ||
    totalAmountPaise === null ||
    !isRecord(taxData) ||
    Object.keys(taxData).length === 0
  ) {
    throw invalidRateEstimateResponse();
  }

  const taxAmountsPaise = Object.entries(taxData).map(([name, amount]) => {
    if (!name.trim()) return null;
    return toRatePaise(amount);
  });
  const chargeAmounts = Object.entries(record)
    .filter(([name]) => name.startsWith("charge_"))
    .map(([, amount]) =>
      typeof amount === "number" &&
      Number.isFinite(amount) &&
      amount >= 0
    );
  if (
    taxAmountsPaise.some((amount) => amount === null) ||
    chargeAmounts.some((isValid) => !isValid)
  ) {
    throw invalidRateEstimateResponse();
  }

  const taxTotalPaise = taxAmountsPaise.reduce(
    (total, amount) => total + amount,
    0
  );
  if (
    !Number.isSafeInteger(taxTotalPaise) ||
    grossAmountPaise + taxTotalPaise !== totalAmountPaise
  ) {
    throw invalidRateEstimateResponse();
  }

  return {
    estimatedCost: record.total_amount,
    currency,
    estimatedDeliveryDays: null,
    historicalPerformance: null,
  };
};

const mapRateEstimateResponse = (response, contract, input) => {
  if (typeof contract?.mapRateEstimateResponse !== "function") {
    throw contractNotConfigured();
  }
  let normalized;
  try {
    normalized = contract.mapRateEstimateResponse(response, input);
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

const buildDelhiveryShipmentRequest = (input) => {
  const destination = input?.destination;
  const warehouse = input?.warehouse;
  const packages = input?.packages;
  const packageItem = Array.isArray(packages) ? packages[0] : null;
  const providerOrderReference = input?.providerOrderReference;
  const description =
    typeof input?.productsDescription === "string"
      ? input.productsDescription.trim().slice(0, 200)
      : "";
  const requiredText = [
    destination?.fullName,
    destination?.phone,
    destination?.addressLine1,
    destination?.city,
    destination?.state,
    destination?.country,
    warehouse?.contactPerson || warehouse?.warehouseName,
    warehouse?.addressLine1 || warehouse?.warehouseName,
    warehouse?.city,
    warehouse?.phone,
    warehouse?.state,
    warehouse?.country,
    warehouse?.pickupLocationName,
    providerOrderReference,
  ];
  const pin = normalizeAddressPinCode(destination);
  const returnPin = normalizeAddressPinCode(warehouse);
  const weightGrams = Number(packageItem?.actualWeightKg) * 1000;
  const dimensions = [
    packageItem?.lengthCm,
    packageItem?.widthCm,
    packageItem?.heightCm,
  ].map(Number);
  const totalAmount = Number(input?.declaredAmount);
  const quantity = Number(input?.quantity);
  if (
    requiredText.some(
      (value) => typeof value !== "string" || !value.trim()
    ) ||
    !/^\+?[0-9().\s-]{7,24}$/.test(destination.phone) ||
    !/^[a-z0-9_-]{1,50}$/i.test(providerOrderReference) ||
    !Array.isArray(packages) ||
    packages.length !== 1 ||
    !Number.isFinite(weightGrams) ||
    weightGrams <= 0 ||
    !dimensions.every((value) => Number.isFinite(value) && value > 0) ||
    !Number.isFinite(totalAmount) ||
    totalAmount < 0 ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    !description
  ) {
    throw new ShippingError(
      "A single prepaid package with verified consignee, return address, pickup, measurements, contents, and declared value is required.",
      422,
      "DELHIVERY_SHIPMENT_INPUT_INVALID"
    );
  }
  if (input?.paymentMode !== "prepaid") {
    throw new ShippingError(
      "Delhivery shipment creation currently supports prepaid orders only.",
      422,
      "DELHIVERY_PAYMENT_MODE_UNSUPPORTED"
    );
  }
  const shipment = {
    name: destination.fullName.trim(),
    add: [
      destination.addressLine1,
      destination.addressLine2,
      destination.landmark,
    ]
      .filter((value) => typeof value === "string" && value.trim())
      .map((value) => value.trim())
      .join(", "),
    pin: Number(pin),
    city: destination.city.trim(),
    state: destination.state.trim(),
    country: destination.country.trim(),
    phone: destination.phone.trim(),
    order: providerOrderReference,
    payment_mode: "Prepaid",
    return_name:
      String(warehouse.contactPerson || warehouse.warehouseName).trim(),
    return_address: String(
      warehouse.addressLine1 || warehouse.warehouseName
    ).trim(),
    return_city: String(warehouse.city).trim(),
    return_phone: String(warehouse.phone || "").trim(),
    return_state: String(warehouse.state).trim(),
    return_country: String(warehouse.country).trim(),
    return_pin: Number(returnPin),
    products_desc: description,
    cod_amount: 0,
    total_amount: totalAmount,
    quantity: String(quantity),
    weight: Math.ceil(weightGrams - Number.EPSILON * weightGrams * 4),
    shipment_length: dimensions[0],
    shipment_width: dimensions[1],
    shipment_height: dimensions[2],
    shipping_mode: "Surface",
  };
  if (["home", "office"].includes(destination.addressType)) {
    shipment.address_type = destination.addressType;
  }
  for (const key of Object.keys(shipment)) {
    if (shipment[key] === undefined || shipment[key] === "") {
      delete shipment[key];
    }
  }
  const payload = {
    shipments: [shipment],
    pickup_location: { name: warehouse.pickupLocationName },
  };
  return {
    method: "POST",
    path: "/api/cmu/create.json",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    data: new URLSearchParams({
      format: "json",
      data: JSON.stringify(payload),
    }).toString(),
  };
};

const normalizeWithContract = (
  response,
  contract,
  method,
  operationLabel,
  input
) => {
  if (typeof contract?.[method] !== "function") {
    throw contractNotConfigured();
  }
  try {
    return contract[method](response, input);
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

const mapShipmentResponse = (response, contract, input) => {
  const normalized = normalizeWithContract(
    response,
    contract,
    "mapShipmentResponse",
    "shipment",
    input
  );
  if (
    ["unknown", "unrecognized", "rejected", "partial"].includes(
      normalized?.outcome
    )
  ) {
    const awb =
      typeof normalized.awb === "string" && normalized.awb.trim()
        ? normalized.awb.trim()
        : null;
    if (
      normalized.awb != null &&
      (typeof normalized.awb !== "string" || !awb)
    ) {
      throw new ShippingError(
        "Delhivery shipment response did not match the verified normalized contract.",
        502,
        "SHIPPING_PROVIDER_RESPONSE_INVALID"
      );
    }
    return {
      outcome: normalized.outcome,
      awb,
      ...(normalized.outcome === "rejected"
        ? {
            failureCode:
              normalized.failureCode === "CLIENT_WAREHOUSE_NOT_FOUND"
                ? normalized.failureCode
                : "DELHIVERY_SHIPMENT_REJECTED",
          }
        : {}),
    };
  }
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
    outcome: "confirmed",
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

const mapReconciliationResponse = (response, contract, input) => {
  const normalized = normalizeWithContract(
    response,
    contract,
    "mapReconciliationResponse",
    "reconciliation",
    input
  );
  if (normalized?.status === "unrecognized") {
    return {
      status: "unknown",
      shipmentReference: null,
      awb:
        typeof normalized.awb === "string" && normalized.awb.trim()
          ? normalized.awb.trim()
          : null,
    };
  }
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
  if (normalized?.outcome === "unrecognized") {
    return { outcome: "unrecognized", cancelled: null };
  }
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
  if (normalized?.outcome === "unrecognized") {
    return { outcome: "unrecognized", url: null, contentType: null };
  }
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
    "RT|in transit": "return_to_origin",
    "RT|pending": "return_to_origin",
    "RT|dispatched": "return_to_origin",
    "DL|rto": "return_to_origin",
  };
  return documentedForwardStatuses[pair] || "unknown";
};

const readField = (record, candidates) => {
  if (!isRecord(record)) return undefined;
  for (const candidate of candidates) {
    if (Object.prototype.hasOwnProperty.call(record, candidate)) {
      return record[candidate];
    }
  }
  return undefined;
};

const collectProviderRecords = (value, { maxRecords = 500 } = {}) => {
  const records = [];
  const queue = Array.isArray(value)
    ? value
        .slice(0, 100)
        .map((item) => ({ value: item, depth: 0 }))
    : [{ value, depth: 0 }];
  const seen = new Set();
  while (queue.length && records.length < maxRecords) {
    const current = queue.shift();
    if (!isRecord(current.value) || seen.has(current.value)) continue;
    seen.add(current.value);
    records.push(current.value);
    if (current.depth >= 6) continue;
    for (const child of Object.values(current.value)) {
      if (Array.isArray(child)) {
        for (const item of child.slice(0, 100)) {
          if (isRecord(item)) {
            queue.push({ value: item, depth: current.depth + 1 });
          }
        }
      } else if (isRecord(child)) {
        queue.push({ value: child, depth: current.depth + 1 });
      }
    }
  }
  return records;
};

const normalizeProviderAwb = (record) => {
  const value = readField(record, [
    "waybill",
    "Waybill",
    "WAYBILL",
    "awb",
    "AWB",
    "wbn",
    "WBN",
  ]);
  if (typeof value === "string" && value.trim() && value.trim().length <= 100) {
    return value.trim();
  }
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return String(value);
  }
  return null;
};

const findProviderAwb = (response) => {
  const awbs = new Set(
    collectProviderRecords(response)
      .map(normalizeProviderAwb)
      .filter(Boolean)
  );
  return awbs.size === 1 ? [...awbs][0] : null;
};

const normalizeDelhiveryShipmentPayload = (
  response,
  { shipmentReference } = {}
) => {
  const records = collectProviderRecords(response);
  const awb = findProviderAwb(response);
  const hasRejectedRecord = (record) => {
    const status = readField(record, ["status"]);
    return (
      record.success === false ||
      record.successful === false ||
      (typeof status === "string" &&
        ["failed", "failure", "rejected", "error", "not_created"].includes(
          status.trim().toLowerCase()
        ))
    );
  };
  const hasSuccessfulRecord = (record) => {
    const status = readField(record, ["status"]);
    return (
      record.success === true ||
      record.successful === true ||
      (typeof status === "string" &&
        ["success", "successful", "created", "manifested"].includes(
          status.trim().toLowerCase()
        ))
    );
  };
  const packageRecords = Array.isArray(response?.packages)
    ? response.packages.filter(isRecord)
    : [];
  const successfulPackages = packageRecords.filter(
    (record) =>
      hasSuccessfulRecord(record) || Boolean(normalizeProviderAwb(record))
  );
  const rejectedPackages = packageRecords.filter(hasRejectedRecord);
  const hasSuccessEvidence =
    response?.success === true ||
    Boolean(awb) ||
    successfulPackages.length > 0;
  const hasRejectionEvidence =
    response?.success === false ||
    response?.successful === false ||
    hasRejectedRecord(response) ||
    response?.error === true ||
    records.some(hasRejectedRecord) ||
    rejectedPackages.length > 0;
  if (hasSuccessEvidence && hasRejectionEvidence) {
    return { outcome: "partial", awb };
  }
  const explicitlyRejected =
    hasRejectedRecord(response) || records.some(hasRejectedRecord);
  if (
    response?.success === false &&
    response?.error === true &&
    response?.upload_wbn == null &&
    Array.isArray(response.packages) &&
    response.packages.length === 0 &&
    !awb
  ) {
    const rmk =
      typeof response.rmk === "string" ? response.rmk.trim() : "";
    return {
      outcome: "rejected",
      failureCode: /clientwarehouse matching query does not exist/i.test(rmk)
        ? "CLIENT_WAREHOUSE_NOT_FOUND"
        : "DELHIVERY_SHIPMENT_REJECTED",
      awb: null,
    };
  }
  if (
    response?.success === true &&
    awb &&
    !explicitlyRejected &&
    response?.error !== true &&
    typeof shipmentReference === "string" &&
    shipmentReference.trim()
  ) {
    return {
      outcome: "confirmed",
      shipmentReference: shipmentReference.trim(),
      awb,
      actualCourierCost: null,
    };
  }
  return { outcome: "unknown", awb };
};

const normalizeDelhiveryCancellationPayload = (response) => {
  if (!isRecord(response)) return { outcome: "unrecognized" };
  if (typeof response.cancelled === "boolean") {
    return { cancelled: response.cancelled };
  }
  return { outcome: "unrecognized" };
};

const normalizeDelhiveryLabelPayload = (response) => {
  const candidate =
    typeof response === "string"
      ? response
      : isRecord(response) && typeof response.url === "string"
        ? response.url
        : null;
  if (!candidate) return { outcome: "unrecognized" };
  try {
    const url = new URL(candidate);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.hash
    ) {
      return {
        url: url.toString(),
        contentType: "application/pdf",
      };
    }
  } catch {
    return { outcome: "unrecognized" };
  }
  return { outcome: "unrecognized" };
};

const normalizeDelhiveryTrackingPayload = (
  response,
  { expectedAwb } = {}
) => {
  const responseAwb = findProviderAwb(response);
  if (
    responseAwb &&
    expectedAwb &&
    responseAwb.toLowerCase() !== String(expectedAwb).toLowerCase()
  ) {
    return { outcome: "unrecognized" };
  }
  const events = [];
  for (const record of collectProviderRecords(response)) {
    const statusType = readField(record, [
      "StatusType",
      "statusType",
      "status_type",
    ]);
    const status = readField(record, ["Status", "status"]);
    if (typeof statusType !== "string" || typeof status !== "string") {
      continue;
    }
    const normalizedStatus = mapDelhiveryDocumentedForwardStatus(
      statusType,
      status
    );
    if (normalizedStatus === "unknown") continue;
    const timestamp = readField(record, [
      "StatusDateTime",
      "statusDateTime",
      "status_datetime",
      "timestamp",
    ]);
    const parsedTimestamp = mapTrackingTimestamp(timestamp);
    events.push({
      status: normalizedStatus,
      occurredAt: parsedTimestamp.occurredAt,
      description: `Delhivery status: ${status.trim().slice(0, 80)}`,
      providerEventId: null,
    });
  }
  if (events.length === 0) return { outcome: "unrecognized" };
  const latest = [...events].reverse().find((event) => event.occurredAt) ||
    events[events.length - 1];
  return {
    outcome: "recognized",
    status: latest.status,
    events,
  };
};

const normalizeDelhiveryReconciliationPayload = (
  response,
  { target, expectedAwb, shipmentReference } = {}
) => {
  if (target === "cancellation") {
    const responseAwb = findProviderAwb(response);
    const expected = normalizeProviderAwb({ awb: expectedAwb });
    const awbMatches = (awb) =>
      !awb || !expected || awb.toLowerCase() === expected.toLowerCase();
    if (!awbMatches(responseAwb)) {
      return {
        status: "unknown",
        shipmentReference: null,
        awb: responseAwb,
      };
    }
    for (const record of collectProviderRecords(response)) {
      const recordAwb = normalizeProviderAwb(record);
      if (!awbMatches(recordAwb)) continue;
      const statusType = readField(record, [
        "StatusType",
        "statusType",
        "status_type",
      ]);
      const status = readField(record, ["Status", "status"]);
      if (
        typeof statusType === "string" &&
        statusType.trim().toUpperCase() === "CN" &&
        typeof status === "string" &&
        ["canceled", "cancelled", "cancellation"].includes(
          status.trim().toLowerCase()
        )
      ) {
        return {
          status: "cancelled",
          shipmentReference: shipmentReference || null,
          awb: responseAwb || expectedAwb || null,
        };
      }
    }
    return {
      status: "unknown",
      shipmentReference: null,
      awb: responseAwb || expectedAwb || null,
    };
  }
  const tracking = normalizeDelhiveryTrackingPayload(response, {
    expectedAwb,
  });
  if (tracking.outcome !== "recognized") {
    return {
      status: "unrecognized",
      shipmentReference: null,
      awb: findProviderAwb(response),
    };
  }
  const reference = shipmentReference || expectedAwb || null;
  if (!reference) {
    return {
      status: "unrecognized",
      shipmentReference: null,
      awb: findProviderAwb(response),
    };
  }
  return {
    status: "found",
    shipmentReference: reference,
    awb: findProviderAwb(response) || expectedAwb || null,
  };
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

const mapTrackingResponse = (response, contract, input) => {
  const normalized = normalizeWithContract(
    response,
    contract,
    "mapTrackingResponse",
    "tracking",
    input
  );
  if (normalized?.outcome === "unrecognized") {
    return { outcome: "unrecognized", status: "unknown", events: [] };
  }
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
    outcome: "recognized",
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
  normalizeDelhiveryRateEstimatePayload,
  mapRateEstimateResponse,
  normalizeDelhiveryExpectedTatPayload,
  mapExpectedTatResponse,
  normalizeDelhiveryShipmentPayload,
  normalizeDelhiveryCancellationPayload,
  normalizeDelhiveryLabelPayload,
  normalizeDelhiveryTrackingPayload,
  normalizeDelhiveryReconciliationPayload,
  buildDelhiveryShipmentRequest,
  mapShipmentResponse,
  mapReconciliationResponse,
  mapCancellationResponse,
  mapLabelResponse,
  mapDelhiveryDocumentedForwardStatus,
  mapTrackingResponse,
};
