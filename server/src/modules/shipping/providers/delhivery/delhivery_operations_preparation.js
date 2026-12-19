const { isIP } = require("node:net");
const { ShippingError } = require("../../shipping_errors");
const { DELHIVERY_ENDPOINT_REGISTRY } = require("./delhivery_endpoint_registry");

const invalidRequest = (message) =>
  new ShippingError(message, 422, "DELHIVERY_OPERATION_INPUT_INVALID");
const invalidResponse = (message) =>
  new ShippingError(message, 502, "SHIPPING_PROVIDER_RESPONSE_INVALID");

const isValidPickupDate = (value) => {
  const match =
    typeof value === "string" &&
    /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

const isValidPickupTime = (value) => {
  const match =
    typeof value === "string" &&
    /^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/.exec(value);
  return Boolean(match);
};

const isValidAwb = (value) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.trim() === value &&
  !/[\u0000-\u001f\u007f]/.test(value);

const buildDelhiveryLabelRequest = ({ awb, pdfSize = "A4" } = {}) => {
  if (!isValidAwb(awb)) {
    throw invalidRequest("A confirmed shipment AWB is required for a label.");
  }
  if (!["A4", "4R"].includes(pdfSize)) {
    throw invalidRequest("Label size must be A4 or 4R.");
  }
  return {
    method: DELHIVERY_ENDPOINT_REGISTRY.label.method,
    path: DELHIVERY_ENDPOINT_REGISTRY.label.path,
    params: {
      wbns: awb,
      pdf: "true",
      pdf_size: pdfSize,
    },
  };
};

const validateDelhiveryLabelDocument = ({ url, contentType } = {}) => {
  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw invalidResponse("The label document URL is invalid.");
  }
  const hostname = parsedUrl.hostname.toLowerCase();
  const normalizedContentType =
    typeof contentType === "string"
      ? contentType.split(";")[0].trim().toLowerCase()
      : "";
  if (
    parsedUrl.protocol !== "https:" ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.port ||
    parsedUrl.hash ||
    !hostname.includes(".") ||
    isIP(hostname) !== 0 ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    normalizedContentType !== "application/pdf"
  ) {
    throw invalidResponse(
      "The label document must be a public HTTPS PDF URL without embedded credentials."
    );
  }
  return {
    url: parsedUrl.toString(),
    contentType: normalizedContentType,
  };
};

const isEligiblePickupShipment = (shipment) =>
  shipment?.bookingState === "booked" &&
  isValidAwb(shipment.awb) &&
  shipment?.orderStatus !== "cancelled" &&
  shipment?.tracking?.status === "shipment_created" &&
  !shipment?.tracking?.handedOverAt &&
  Array.isArray(shipment?.packages) &&
  shipment.packages.length > 0;

const groupPickupReadiness = (shipments = [], warehouses = []) => {
  const warehouseById = new Map(
    warehouses.map((warehouse) => [String(warehouse._id), warehouse])
  );
  const groups = new Map();
  for (const shipment of shipments) {
    if (shipment?.providerId !== "delhivery") continue;
    const warehouseId = String(shipment?.warehouse?.warehouseId ?? "");
    if (!warehouseId) continue;
    if (!groups.has(warehouseId)) {
      const warehouse = warehouseById.get(warehouseId);
      groups.set(warehouseId, {
        warehouseId,
        warehouseName: shipment.warehouse.warehouseName || "",
        warehouseCode: shipment.warehouse.warehouseCode || "",
        pickupLocationName:
          warehouse?.delhiveryPickupLocationName || null,
        pickupLocationStatus:
          typeof warehouse?.delhiveryPickupLocationName !== "string" ||
          !warehouse.delhiveryPickupLocationName.trim()
          ? "missing"
          : warehouse.delhiveryPickupLocationVerifiedAt &&
              warehouse.delhiveryPickupLocationVerifiedBy
            ? "verified"
            : "unverified",
        bookedPackageCount: 0,
        candidatePackageCount: 0,
        blockers: new Set(),
      });
    }
    const group = groups.get(warehouseId);
    if (shipment.bookingState === "booked") {
      group.bookedPackageCount += Array.isArray(shipment.packages)
        ? shipment.packages.length
        : 0;
    }
    if (shipment.bookingState !== "booked" || !isValidAwb(shipment.awb)) {
      group.blockers.add("Only booked shipments with an AWB can be considered.");
      continue;
    }
    if (shipment.orderStatus === "cancelled") {
      group.blockers.add("Cancelled orders are excluded.");
      continue;
    }
    if (shipment.tracking?.status === "pickup_scheduled") {
      group.blockers.add("A pickup is already recorded for this shipment.");
      continue;
    }
    if (
      [
        "picked_up",
        "pre_transit",
        "in_transit",
        "out_for_delivery",
        "delivery_attempted",
        "delivered",
      ].includes(shipment.tracking?.status)
    ) {
      group.blockers.add("Collected or progressed shipments are excluded.");
      continue;
    }
    if (!isEligiblePickupShipment(shipment)) {
      group.blockers.add(
        "Shipment status must confirm created and not yet handed over."
      );
      continue;
    }
    group.candidatePackageCount += shipment.packages.length;
  }

  return [...groups.values()].map((group) => {
    const warehouse = warehouseById.get(group.warehouseId);
    if (warehouse?.isActive !== true) {
      group.blockers.add("The mapped dispatch warehouse is not active.");
      group.candidatePackageCount = 0;
    }
    if (group.pickupLocationStatus !== "verified") {
      group.blockers.add(
        group.pickupLocationStatus === "missing"
          ? "A registered Delhivery pickup location is missing."
          : "The registered Delhivery pickup location is not verified."
      );
      group.candidatePackageCount = 0;
    }
    group.blockers.add(
      "Cross-order duplicate and automatic-pickup checks are not yet persisted or reconciled."
    );
    group.blockers.add(
      "Packed-and-ready handover status is not independently recorded."
    );
    return {
      ...group,
      blockers: [...group.blockers],
      schedulingEnabled: false,
    };
  });
};

const buildDelhiveryPickupRequest = ({
  warehouseId,
  pickupLocationName,
  pickupLocationVerified,
  pickupDate,
  pickupTime,
  shipments,
  expectedPackageCount,
  duplicatePickupConfirmed,
  automaticPickupChecked,
} = {}) => {
  if (
    typeof warehouseId !== "string" ||
    !warehouseId.trim() ||
    typeof pickupLocationName !== "string" ||
    !pickupLocationName.trim() ||
    pickupLocationVerified !== true
  ) {
    throw invalidRequest(
      "A verified registered Delhivery pickup location is required."
    );
  }
  if (!isValidPickupDate(pickupDate)) {
    throw invalidRequest("Pickup date must be a valid YYYY-MM-DD date.");
  }
  if (!isValidPickupTime(pickupTime)) {
    throw invalidRequest("Pickup time must use the HH:mm:ss format.");
  }
  if (!Array.isArray(shipments) || shipments.length === 0) {
    throw invalidRequest("At least one eligible shipment is required.");
  }
  if (!shipments.every(isEligiblePickupShipment)) {
    throw invalidRequest(
      "Only booked, uncollected shipments with an AWB and package snapshots are eligible."
    );
  }
  if (
    shipments.some(
      (shipment) =>
        String(shipment.warehouse?.warehouseId ?? "") !== warehouseId
    )
  ) {
    throw invalidRequest(
      "A pickup request can include packages from only one warehouse."
    );
  }
  const packageCount = shipments.reduce(
    (total, shipment) => total + shipment.packages.length,
    0
  );
  if (
    !Number.isInteger(expectedPackageCount) ||
    expectedPackageCount !== packageCount
  ) {
    throw invalidRequest(
      "Expected package count must equal the physical package snapshot count."
    );
  }
  if (duplicatePickupConfirmed !== true || automaticPickupChecked !== true) {
    throw invalidRequest(
      "Existing pickup requests and account automatic-pickup settings must be checked before scheduling."
    );
  }
  return {
    method: DELHIVERY_ENDPOINT_REGISTRY.pickup.method,
    path: DELHIVERY_ENDPOINT_REGISTRY.pickup.path,
    headers: {
      "Content-Type": "application/json",
    },
    data: {
      pickup_location: pickupLocationName,
      pickup_date: pickupDate,
      pickup_time: pickupTime,
      expected_package_count: packageCount,
    },
  };
};

module.exports = {
  buildDelhiveryLabelRequest,
  validateDelhiveryLabelDocument,
  groupPickupReadiness,
  buildDelhiveryPickupRequest,
  isEligiblePickupShipment,
  isValidAwb,
};
