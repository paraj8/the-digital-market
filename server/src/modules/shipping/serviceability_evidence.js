const crypto = require("crypto");
const { ShippingError } = require("./shipping_errors");

const normalizeIndianPinCode = (value) => {
  const pinCode =
    typeof value === "string"
      ? value.trim()
      : Number.isInteger(value)
        ? String(value)
        : "";
  if (!/^[1-9]\d{5}$/.test(pinCode)) {
    throw new ShippingError(
      "A valid six-digit Indian PIN code is required.",
      400,
      "SHIPPING_PIN_INVALID"
    );
  }
  return pinCode;
};

const normalizeAddressPinCode = (address) => {
  const fields = ["postalCode", "pinCode", "pincode", "pin", "zip"];
  const value = fields
    .map((field) => address?.[field])
    .find(
      (candidate) =>
        candidate !== undefined &&
        candidate !== null &&
        !(typeof candidate === "string" && candidate.trim() === "")
    );
  return normalizeIndianPinCode(value);
};

const fingerprint = (value) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex");

const fingerprintAddress = (address = {}) =>
  fingerprint({
    fullName: address.fullName || "",
    phone: address.phone || "",
    addressLine1: address.addressLine1 || "",
    addressLine2: address.addressLine2 || "",
    landmark: address.landmark || "",
    city: address.city || "",
    state: address.state || "",
    country: address.country || "",
    postalCode: normalizeAddressPinCode(address),
    addressType: address.addressType || "home",
  });

const fingerprintOrderItems = (items = []) =>
  fingerprint(
    items
      .map((item) => {
        const product = item.product;
        return {
          productId: String(
            item.productId || product?._id || product
          ),
          variantId: item.variantId
            ? String(item.variantId)
            : null,
          quantity: item.quantity,
          inventoryMode:
            item.inventoryMode || product?.inventoryMode || "legacy",
          shippingRequired:
            item.shippingRequired ??
            (product?.shippingRequired !== false),
          isDigital:
            item.isDigital ?? product?.isDigital === true,
          shippingChargeType:
            item.shippingChargeType ??
            (product?.isDigital === true
              ? "free"
              : product?.shippingChargeType === "charge"
                ? "charge"
                : "free"),
        };
      })
      .sort((left, right) =>
        `${left.productId}:${left.variantId || ""}:${left.quantity}`.localeCompare(
          `${right.productId}:${right.variantId || ""}:${right.quantity}`
        )
      )
  );

const isPhysicalOrder = (order) =>
  Array.isArray(order?.items) &&
  order.items.some(
    (item) =>
      item.isDigital !== true &&
      item.shippingRequired !== false
  );

const hasValidOrderServiceabilityEvidence = (order) => {
  const evidence = order?.shippingServiceabilityEvidence;
  if (!evidence || !isPhysicalOrder(order)) {
    return false;
  }
  let pinCode;
  try {
    pinCode = normalizeAddressPinCode(order.shippingDestination);
  } catch {
    return false;
  }
  const verifiedAt = new Date(evidence.verifiedAt).getTime();
  const expiresAt = new Date(evidence.expiresAt).getTime();
  const boundAt = new Date(evidence.boundAt).getTime();
  return (
    evidence.providerId === "delhivery" &&
    evidence.serviceable === true &&
    evidence.prepaidSupported === true &&
    evidence.pickupSupported === true &&
    evidence.outOfDeliveryArea === false &&
    evidence.pinCode === pinCode &&
    String(evidence.customerId) === String(order.user) &&
    String(evidence.addressId) === String(order.shippingAddress) &&
    evidence.addressFingerprint ===
      fingerprintAddress(order.shippingDestination) &&
    evidence.orderItemsFingerprint ===
      fingerprintOrderItems(order.items) &&
    Number.isFinite(verifiedAt) &&
    Number.isFinite(expiresAt) &&
    Number.isFinite(boundAt) &&
    verifiedAt <= boundAt &&
    boundAt < expiresAt
  );
};

module.exports = {
  normalizeIndianPinCode,
  normalizeAddressPinCode,
  fingerprintAddress,
  fingerprintOrderItems,
  isPhysicalOrder,
  hasValidOrderServiceabilityEvidence,
};
