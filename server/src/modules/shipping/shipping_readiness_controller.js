const service = require("./shipping_readiness_service");

const sendError = (res, error) => {
  const isExpected = Number.isInteger(error?.statusCode);
  if (!isExpected) {
    console.error("[shipping-readiness]", {
      code: error?.code || "SHIPPING_READINESS_FAILED",
    });
  }
  return res.status(isExpected ? error.statusCode : 500).json({
    success: false,
    code: error?.code || "SHIPPING_READINESS_FAILED",
    message: isExpected
      ? error.message
      : "Shipping readiness diagnostics could not be completed.",
  });
};

const getDiagnostics = async (_req, res) => {
  try {
    const data = await service.getDiagnostics();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

const previewPackage = (req, res) => {
  try {
    const data = service.previewPackage(req.body);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

const previewConsolidation = (req, res) => {
  try {
    const data = service.previewConsolidation(req.body);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = {
  getDiagnostics,
  previewPackage,
  previewConsolidation,
};
