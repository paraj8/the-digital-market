const inventoryService = require("./inventory_service");
const { runMongoTransaction } = require("../../services/mongo_transaction_service");

const respondWithError = (res, error) =>
  res.status(error.statusCode || 500).json({
    success: false,
    message: error.message || "Inventory operation failed.",
  });

const getInventory = async (req, res) => {
  try {
    const result = await inventoryService.listInventory(req.query);
    return res.status(200).json({
      success: true,
      data: result.inventory,
      pagination: result.pagination,
    });
  } catch (error) {
    return respondWithError(res, error);
  }
};

const getAdjustments = async (req, res) => {
  try {
    const result = await inventoryService.listAdjustments(req.query);
    return res.status(200).json({
      success: true,
      data: result.adjustments,
      pagination: result.pagination,
    });
  } catch (error) {
    return respondWithError(res, error);
  }
};

const createAdjustment = async (req, res) => {
  try {
    const { productId, variantId = null, warehouseId, delta, reason = "" } =
      req.body ?? {};
    if (
      typeof delta !== "number" ||
      !Number.isInteger(delta) ||
      delta === 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Adjustment delta must be a non-zero whole number.",
      });
    }
    if (typeof reason !== "string" || reason.length > 500) {
      return res.status(400).json({
        success: false,
        message: "Adjustment reason must be 500 characters or fewer.",
      });
    }

    const inventory = await runMongoTransaction((session) =>
      inventoryService.adjustInventory({
        productId:
          inventoryService.parseObjectId(productId, "product ID"),
        variantId: variantId
          ? inventoryService.parseObjectId(variantId, "variant ID")
          : null,
        warehouseId:
          inventoryService.parseObjectId(warehouseId, "warehouse ID"),
        delta,
        reason: reason.trim(),
        adminUser: req.user._id,
        session,
      })
    );
    return res.status(201).json({
      success: true,
      message: "Inventory adjustment recorded.",
      data: inventory,
    });
  } catch (error) {
    return respondWithError(res, error);
  }
};

module.exports = {
  getInventory,
  getAdjustments,
  createAdjustment,
};
