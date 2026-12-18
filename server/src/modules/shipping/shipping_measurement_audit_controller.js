const service = require("./shipping_measurement_audit_service");

const sendError = (res, error) =>
  res.status(error.statusCode || 500).json({
    success: false,
    code: error.code || "SHIPPING_MEASUREMENT_AUDIT_FAILED",
    message: error.message || "Shipping measurement audit failed.",
  });

const listMeasurements = async (req, res) => {
  try {
    const result = await service.listMeasurements(req.query);
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error);
  }
};

const listHistory = async (req, res) => {
  try {
    const history = await service.listHistory(
      req.params.id,
      req.params.measurementKey
    );
    return res.status(200).json({
      success: true,
      data: history,
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const saveProductReview = async (req, res) => {
  try {
    const result = await service.saveMeasurementReview(
      req.params.id,
      { scope: "product" },
      req.body,
      req.user?._id
    );
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error);
  }
};

const saveVariantReview = async (req, res) => {
  try {
    const result = await service.saveMeasurementReview(
      req.params.id,
      { scope: "variant", variantId: req.params.variantId },
      req.body,
      req.user?._id
    );
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = {
  listMeasurements,
  listHistory,
  saveProductReview,
  saveVariantReview,
};
