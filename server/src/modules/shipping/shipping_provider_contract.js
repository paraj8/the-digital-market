const { ShippingError } = require("./shipping_errors");

const SHIPPING_OPERATIONS = Object.freeze([
  "serviceability",
  "rateEstimate",
  "createShipment",
  "reconcileShipment",
  "cancelShipment",
  "retrieveLabel",
  "trackShipment",
]);

const unsupportedOperation = (providerId, operation) =>
  new ShippingError(
    `${providerId} does not support ${operation} in this shipping phase.`,
    501,
    "SHIPPING_OPERATION_UNSUPPORTED"
  );

const assertProviderContract = (provider) => {
  if (!provider || typeof provider.id !== "string" || !provider.id.trim()) {
    throw new ShippingError(
      "Shipping provider ID is invalid.",
      500,
      "SHIPPING_PROVIDER_CONTRACT_INVALID"
    );
  }
  for (const operation of SHIPPING_OPERATIONS) {
    if (typeof provider[operation] !== "function") {
      throw unsupportedOperation(provider.id, operation);
    }
  }
  if (typeof provider.getCapabilities !== "function") {
    throw new ShippingError(
      `${provider.id} does not report provider capabilities.`,
      500,
      "SHIPPING_PROVIDER_CONTRACT_INVALID"
    );
  }
  return provider;
};

module.exports = {
  SHIPPING_OPERATIONS,
  unsupportedOperation,
  assertProviderContract,
};
