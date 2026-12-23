const { ShippingError } = require("./shipping_errors");

const toShippingPaise = (
  amount,
  {
    code = "SHIPPING_AMOUNT_INVALID",
    statusCode = 422,
    message = "Shipping amount must be a non-negative INR amount with at most two decimal places.",
  } = {}
) => {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) {
    throw new ShippingError(message, statusCode, code);
  }
  const scaledAmount = amount * 100;
  const paise = Math.round(scaledAmount);
  if (
    !Number.isSafeInteger(paise) ||
    Math.abs(scaledAmount - paise) > 1e-7
  ) {
    throw new ShippingError(message, statusCode, code);
  }
  return paise;
};

const fromShippingPaise = (amountPaise) => amountPaise / 100;

module.exports = {
  toShippingPaise,
  fromShippingPaise,
};
