const {
  RefundOperationError,
  createRefundService,
} = require("./refund_service");

const refundService = createRefundService();

const sendError = (res, error) => {
  const known =
    error instanceof RefundOperationError ||
    error?.name === "RefundValidationError" ||
    ["TRANSACTIONS_UNAVAILABLE", "RAZORPAY_NOT_CONFIGURED"].includes(
      error?.code
    );
  return res.status(
    known ? error.statusCode || 503 : 500
  ).json({
    success: false,
    code: known ? error.code : "REFUND_OPERATION_FAILED",
    message: known
      ? error.message
      : "The refund operation could not be completed.",
  });
};

const getRefundSummary = async (req, res) => {
  try {
    const data = await refundService.getAdminSummary(req.params.id);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

const submitRefund = async (req, res) => {
  try {
    const adminId = req.user?._id || req.user?.id;
    if (!adminId) {
      return res.status(401).json({
        success: false,
        code: "ADMIN_ID_REQUIRED",
        message: "An authenticated administrator is required.",
      });
    }
    const data = await refundService.submitRefund(
      req.params.id,
      adminId,
      req.body || {}
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

const reconcileRefund = async (req, res) => {
  try {
    const data = await refundService.reconcileRefund(
      req.params.id,
      req.params.refundId
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = {
  getRefundSummary,
  reconcileRefund,
  submitRefund,
};
