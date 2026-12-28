const warehouseService = require("./warehouse_service");

const respondWithError = (res, error) =>
  res.status(error.statusCode || 500).json({
    success: false,
    message: error.message || "Warehouse operation failed.",
  });

const getWarehouses = async (req, res) => {
  try {
    const result = await warehouseService.listWarehouses(req.query);
    return res.status(200).json({
      success: true,
      data: result.warehouses,
      pagination: result.pagination,
    });
  } catch (error) {
    return respondWithError(res, error);
  }
};

const getWarehouse = async (req, res) => {
  try {
    const warehouse = await warehouseService.getWarehouse(req.params.id);
    return res.status(200).json({ success: true, data: warehouse });
  } catch (error) {
    return respondWithError(res, error);
  }
};

const createWarehouse = async (req, res) => {
  try {
    const warehouse = await warehouseService.createWarehouse(
      req.body ?? {},
      req.user?._id
    );
    return res.status(201).json({
      success: true,
      message: "Warehouse created successfully.",
      data: warehouse,
    });
  } catch (error) {
    return respondWithError(res, error);
  }
};

const updateWarehouse = async (req, res) => {
  try {
    const warehouse = await warehouseService.updateWarehouse(
      req.params.id,
      req.body ?? {},
      req.user?._id
    );
    return res.status(200).json({
      success: true,
      message: "Warehouse updated successfully.",
      data: warehouse,
    });
  } catch (error) {
    return respondWithError(res, error);
  }
};

const getWarehouseInventory = async (req, res) => {
  try {
    const result = await warehouseService.getWarehouseInventory(
      req.params.id,
      req.query
    );
    return res.status(200).json({
      success: true,
      data: result.inventory,
      pagination: result.pagination,
    });
  } catch (error) {
    return respondWithError(res, error);
  }
};

const getWarehouseDeletionPreview = async (req, res) => {
  try {
    const preview = await warehouseService.getWarehouseDeletionPreview(req.params.id);
    return res.status(200).json({ success: true, data: preview });
  } catch (error) {
    return respondWithError(res, error);
  }
};

const deleteWarehouse = async (req, res) => {
  try {
    const result = await warehouseService.deleteWarehouse(
      req.params.id,
      req.user?._id
    );
    return res.status(200).json({
      success: true,
      message: result.message,
      data: result,
    });
  } catch (error) {
    return respondWithError(res, error);
  }
};

module.exports = {
  getWarehouses,
  getWarehouse,
  createWarehouse,
  updateWarehouse,
  getWarehouseInventory,
  getWarehouseDeletionPreview,
  deleteWarehouse,
};
