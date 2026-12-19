const REFUND_EXECUTION_DISABLED_REASON =
  "Refund execution is disabled because RAZORPAY_REFUND_ENABLED is not set to true. Admin confirmation cannot bypass this safeguard.";

const isRazorpayRefundEnabled = () =>
  process.env.RAZORPAY_REFUND_ENABLED === "true";

const createRefundExecutionDisabledError = () => {
  const error = new Error(REFUND_EXECUTION_DISABLED_REASON);
  error.name = "RefundExecutionDisabledError";
  error.code = "REFUND_EXECUTION_DISABLED";
  error.statusCode = 503;
  return error;
};

module.exports = {
  REFUND_EXECUTION_DISABLED_REASON,
  createRefundExecutionDisabledError,
  isRazorpayRefundEnabled,
};
