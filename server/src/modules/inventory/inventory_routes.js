const express = require("express");
const authMiddleware = require("../../middleware/auth_middleware");
const productAdminMiddleware = require("../products/admin/product_admin_middleware");
const controller = require("./inventory_controller");

const router = express.Router();

router.use(authMiddleware, productAdminMiddleware);
router.get("/", controller.getInventory);
router.get("/adjustments", controller.getAdjustments);
router.post("/adjustments", controller.createAdjustment);

module.exports = router;
