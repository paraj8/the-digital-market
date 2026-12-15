const toPaise = (amount) => {
  if (!Number.isFinite(amount) || amount <= 0) {
    const error = new Error("Invalid order amount");
    error.code = "RAZORPAY_AMOUNT_INVALID";
    throw error;
  }
  const amountPaise = Math.round(amount * 100);
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    const error = new Error("Order amount is outside the supported range");
    error.code = "RAZORPAY_AMOUNT_INVALID";
    throw error;
  }
  return amountPaise;
};

const getRazorpayPaymentExpectation = (order) => {
  const orderTotalPaise = toPaise(order.totalAmount);
  const amountPaise =
    order.paymentAmountPaise == null
      ? orderTotalPaise
      : order.paymentAmountPaise;
  const currency = order.paymentCurrency || "INR";
  return {
    amountPaise,
    currency,
    orderTotalPaise,
    matchesOrderTotal: amountPaise === orderTotalPaise,
  };
};

const providerPaymentMatchesOrder = (
  order,
  { amount, currency, orderId = null }
) => {
  const expected = getRazorpayPaymentExpectation(order);
  return (
    Number(amount) === expected.amountPaise &&
    currency === expected.currency &&
    expected.currency === "INR" &&
    expected.matchesOrderTotal &&
    (!orderId || !order.razorpayOrderId || orderId === order.razorpayOrderId)
  );
};

module.exports = {
  toPaise,
  getRazorpayPaymentExpectation,
  providerPaymentMatchesOrder,
};
