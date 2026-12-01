const arrangementService = require(
  "../product_arrangement_service"
);

const respondWithError = (res, error) => {
  if (error.statusCode) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
      ...(error.code ? { code: error.code } : {}),
    });
  }

  console.error("Product arrangement request failed:", error);
  return res.status(500).json({
    success: false,
    message: "Unable to complete the product arrangement request.",
  });
};

const getArrangement = async (req, res) => {
  try {
    const result = await arrangementService.getArrangement(req.query);
    return res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    return respondWithError(res, error);
  }
};

const saveArrangement = async (req, res) => {
  try {
    const result = await arrangementService.saveArrangement(req.body);
    return res.status(200).json({
      success: true,
      message: "Product arrangement saved successfully.",
      data: result,
    });
  } catch (error) {
    return respondWithError(res, error);
  }
};

module.exports = {
  getArrangement,
  saveArrangement,
};
