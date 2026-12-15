class ShippingError extends Error {
  constructor(message, statusCode = 400, code = "SHIPPING_ERROR", details) {
    super(message);
    this.name = "ShippingError";
    this.statusCode = statusCode;
    this.code = code;
    if (details) {
      this.details = details;
    }
  }
}

const contractNotConfigured = () =>
  new ShippingError(
    "Delhivery live integration is disabled until its account API contract is verified and configured.",
    503,
    "DELHIVERY_API_CONTRACT_NOT_CONFIGURED"
  );

module.exports = {
  ShippingError,
  contractNotConfigured,
};
