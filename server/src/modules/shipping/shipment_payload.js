const crypto = require("crypto");
const { resolveOrderItemReference } = require("./shipment_item_reference");
const { normalizeAddressPinCode } = require("./serviceability_evidence");

const idString = (value) => (value == null ? "" : String(value));

const isValidText = (value) =>
  typeof value === "string" && value.trim().length > 0;

const isValidPhone = (value) =>
  typeof value === "string" && /^\+?[0-9().\s-]{7,24}$/.test(value);

const getNormalizedPinOrNull = (address) => {
  try {
    return normalizeAddressPinCode(address);
  } catch (error) {
    if (error?.code !== "SHIPPING_PIN_INVALID") throw error;
    return null;
  }
};

const makeProviderShipmentReference = (providerId, idempotencyKey) => {
  if (
    typeof providerId !== "string" ||
    !/^[a-z0-9_-]{2,40}$/i.test(providerId) ||
    typeof idempotencyKey !== "string" ||
    !/^[a-f0-9]{64}$/i.test(idempotencyKey)
  ) {
    throw new TypeError("A provider ID and 64-character shipment key are required.");
  }
  const digest = crypto
    .createHash("sha256")
    .update(`shipment-reference:v1\0${providerId.toLowerCase()}\0${idempotencyKey}`)
    .digest("base64url");
  const prefix =
    providerId.toLowerCase() === "delhivery"
      ? "dlv_"
      : `p${crypto
          .createHash("sha256")
          .update(providerId.toLowerCase())
          .digest("base64url")
          .slice(0, 2)}_`;
  return `${prefix}${digest}`;
};

const warehouseMatchesSnapshot = (warehouse, snapshot) =>
  Boolean(
    warehouse &&
      snapshot &&
      idString(warehouse._id) === idString(snapshot.warehouseId) &&
      warehouse.isActive !== false &&
      ["name", "code", "city", "state", "postalCode", "country"].every(
        (field) =>
          String(warehouse[field] ?? "") ===
          String(
            field === "name"
              ? snapshot.warehouseName
              : field === "code"
                ? snapshot.warehouseCode
                : snapshot[field] ?? ""
          )
      )
  );

const prepareShipmentPayload = ({
  providerId,
  shipmentReference,
  order,
  destination,
  group,
  warehouse,
  reservation,
}) => {
  const blockers = [];
  const paymentReady = Boolean(
    order?.paymentStatus === "paid" &&
      order?.paymentMethod === "Razorpay" &&
      order?.paymentProvider === "Razorpay" &&
      order?.paymentCaptureStatus === "captured" &&
      order?.paymentCapturedAt &&
      order?.razorpayPaymentId &&
      order?.orderStatus !== "cancelled"
  );
  if (!paymentReady) {
    blockers.push("Captured prepaid payment readiness is not satisfied.");
  }

  const inventoryReady = Boolean(
    order?.reservationRequired === true &&
      order?.inventoryStatus === "deducted" &&
      order?.inventoryReservation &&
      idString(order.inventoryReservation) === idString(reservation?._id) &&
      idString(reservation?.order) === idString(order?._id) &&
      reservation?.status === "consumed" &&
      reservation?.consumedAt
  );
  if (!inventoryReady) {
    blockers.push("A matching consumed inventory reservation is required.");
  }

  const requiredAddressFields = [
    "fullName",
    "addressLine1",
    "city",
    "state",
    "country",
  ];
  const destinationPin = getNormalizedPinOrNull(destination);
  const originPin = getNormalizedPinOrNull(warehouse);
  const addressReady = Boolean(
    destination &&
      requiredAddressFields.every((field) =>
        isValidText(destination[field])
      ) &&
      isValidPhone(destination.phone) &&
      destinationPin
  );
  if (!addressReady) {
    blockers.push(
      "Consignee name, phone, complete address, and six-digit destination PIN are required."
    );
  }

  const pickupLocationName = warehouse?.delhiveryPickupLocationName;
  const pickupLocationReviewRequired = Boolean(
    warehouse?.delhiveryPickupLocationReviewRequiredAt
  );
  const pickupLocationVerified = Boolean(
    warehouse?.delhiveryPickupLocationVerifiedAt &&
      warehouse?.delhiveryPickupLocationVerifiedBy &&
      !pickupLocationReviewRequired
  );
  const warehouseReady = Boolean(
    warehouseMatchesSnapshot(warehouse, group?.warehouse) &&
      originPin &&
      isValidText(pickupLocationName) &&
      pickupLocationVerified
  );
  if (!warehouseReady) {
    blockers.push(
      "An active warehouse with a valid origin PIN, matching the saved allocation, and a verified Delhivery pickup location is required."
    );
  }

  const packageSnapshots = Array.isArray(group?.packages) ? group.packages : [];
  const contents = [];
  let packageMeasurementsReady = packageSnapshots.length > 0;
  for (const packageItem of packageSnapshots) {
    const quantity = Number(packageItem.quantity);
    const packageContents =
      Array.isArray(packageItem.contents) && packageItem.contents.length > 0
        ? packageItem.contents
        : [
            {
              orderItemIndex: packageItem.orderItemIndex,
              productId: packageItem.productId,
              variantId: packageItem.variantId,
              sku: "",
              quantity,
            },
          ];
    const normalizedContents = packageContents.map((content) => {
      const itemReference = resolveOrderItemReference(order, content);
      const item = itemReference?.item;
      const contentQuantity = Number(content.quantity);
      const validContent =
        Number.isInteger(contentQuantity) &&
        contentQuantity > 0 &&
        Boolean(itemReference);
      return {
        valid: validContent,
        item,
        itemReference,
        content,
        quantity: contentQuantity,
      };
    });
    const contentQuantity = normalizedContents.reduce(
      (total, content) => total + content.quantity,
      0
    );
    const validPackageMeasurements =
      Number.isFinite(packageItem.actualWeightKg) &&
      packageItem.actualWeightKg > 0 &&
      [packageItem.lengthCm, packageItem.widthCm, packageItem.heightCm].every(
        (dimension) => Number.isFinite(dimension) && dimension > 0
      ) &&
      Number.isInteger(quantity) &&
      quantity > 0;
    if (
      !validPackageMeasurements ||
      contentQuantity !== quantity ||
      normalizedContents.some((content) => !content.valid)
    ) {
      packageMeasurementsReady = false;
      continue;
    }
    contents.push({
      packageNumber: packageItem.packageNumber,
      quantity,
      grossWeightKg: packageItem.actualWeightKg,
      dimensionsCm: {
        length: packageItem.lengthCm,
        width: packageItem.widthCm,
        height: packageItem.heightCm,
      },
      contents: normalizedContents.map(
        ({ item, itemReference, content, quantity: contentQuantity }) => ({
          orderItemIndex: itemReference.orderItemIndex,
          productId: idString(item.product),
          variantId: idString(item.variantId) || null,
          description: isValidText(item.title) ? item.title : "",
          sku:
            typeof content.sku === "string" && content.sku
              ? content.sku
              : typeof item.sku === "string"
                ? item.sku
                : "",
          quantity: contentQuantity,
        })
      ),
    });
  }
  if (!packageMeasurementsReady || contents.length !== packageSnapshots.length) {
    blockers.push(
      "Package contents, quantities, gross weights, and external dimensions must match verified snapshots."
    );
  }

  const payloadReady = blockers.length === 0;
  return {
    shipmentReference,
    paymentReady,
    inventoryReady,
    addressReady,
    warehouseReady,
    pickupLocationStatus: !isValidText(pickupLocationName)
      ? "missing"
      : pickupLocationReviewRequired
        ? "review_required"
      : pickupLocationVerified
        ? "verified"
        : "unverified",
    packageMeasurementsReady,
    payloadReady,
    blockers,
    payload: payloadReady
      ? {
          providerId,
          shipmentReference,
          paymentMode: "Prepaid",
          consignee: {
            name: destination.fullName,
            phone: destination.phone,
            address: {
              line1: destination.addressLine1,
              line2: destination.addressLine2 || "",
              landmark: destination.landmark || "",
              city: destination.city,
              state: destination.state,
              country: destination.country,
              postalCode: destinationPin,
            },
          },
          dispatchWarehouse: {
            warehouseId: idString(warehouse._id),
            warehouseName: warehouse.name,
            warehouseCode: warehouse.code,
            postalCode: originPin,
            pickupLocationName,
          },
          packages: contents,
        }
      : null,
  };
};

module.exports = {
  makeProviderShipmentReference,
  warehouseMatchesSnapshot,
  prepareShipmentPayload,
};
