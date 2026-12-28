const express = require("express");
const authMiddleware = require("../../middleware/auth_middleware");
const productAdminMiddleware = require("../products/admin/product_admin_middleware");
const controller = require("./warehouse_controller");

const router = express.Router();

router.use(authMiddleware, productAdminMiddleware);
router.get("/", controller.getWarehouses);
router.post("/", controller.createWarehouse);
router.get("/:id/inventory", controller.getWarehouseInventory);
router.get("/:id/deletion-preview", controller.getWarehouseDeletionPreview);
router.get("/:id", controller.getWarehouse);
router.patch("/:id", controller.updateWarehouse);
router.delete("/:id", controller.deleteWarehouse);

module.exports = router;
