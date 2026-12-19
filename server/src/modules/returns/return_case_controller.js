const {
  ReturnOperationError,
  createReturnCaseService,
} = require("./return_case_service");
const { ReturnValidationError } = require("../shipping/return_validation");

const service = createReturnCaseService();

const sendError = (res, error) => {
  const expected =
    error instanceof ReturnOperationError ||
    error instanceof ReturnValidationError ||
    error?.name === "ReturnInventoryDisabledError" ||
    Number.isInteger(error?.statusCode) ||
    error?.code === "TRANSACTIONS_UNAVAILABLE";
  if (!expected) {
    console.error("[warehouse-returns]", {
      code: error?.code || "RETURN_OPERATION_FAILED",
    });
  }
  return res.status(
    expected ? error.statusCode || 503 : 500
  ).json({
    success: false,
    code: expected ? error.code || "RETURN_OPERATION_FAILED" : "RETURN_OPERATION_FAILED",
    message: expected
      ? error.message
      : "The return operation could not be completed.",
  });
};

const handle = (operation) => async (req, res) => {
  try {
    const data = await operation(req);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

const adminId = (req) => req.user?._id || req.user?.id;

module.exports = {
  completeCase: handle((req) =>
    service.completeCase(req.params.id, req.body?.reason, adminId(req))
  ),
  authorizeAdditionalQuantities: handle((req) =>
    service.authorizeAdditionalQuantities(
      req.params.id,
      req.body || {},
      adminId(req)
    )
  ),
  createCase: handle((req) =>
    service.createCase(req.body || {}, adminId(req))
  ),
  getCase: handle((req) => service.getCase(req.params.id)),
  listCases: handle((req) => service.listCases(req.query)),
  listCasesForOrder: handle((req) =>
    service.listCasesForOrder(req.params.orderId)
  ),
  recordExpense: handle((req) =>
    service.recordExpense(req.params.id, req.body || {}, adminId(req))
  ),
  recordInspection: handle((req) =>
    service.recordInspection(req.params.id, req.body || {}, adminId(req))
  ),
  recordNonSellableDisposition: handle((req) =>
    service.recordNonSellableDisposition(
      req.params.id,
      req.body || {},
      adminId(req)
    )
  ),
  recordReceipt: handle((req) =>
    service.recordReceipt(req.params.id, req.body || {}, adminId(req))
  ),
  resolveRefundReview: handle((req) =>
    service.resolveRefundReview(req.params.id, req.body || {}, adminId(req))
  ),
  restoreSellableInventory: handle((req) =>
    service.restoreSellableInventory(req.params.id, req.body || {}, adminId(req))
  ),
  transitionCase: handle((req) =>
    service.transitionCase(req.params.id, req.body || {}, adminId(req))
  ),
};
