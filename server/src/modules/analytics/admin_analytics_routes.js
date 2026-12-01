const express = require("express");
const authMiddleware = require("../../middleware/auth_middleware");
const productAdminMiddleware = require("../products/admin/product_admin_middleware");
const controller = require("./admin_analytics_controller");

const router = express.Router();

router.use(authMiddleware, productAdminMiddleware);
router.get("/dashboard", controller.getDashboard);
router.get("/products", controller.getProducts);
router.get("/customers", controller.getCustomers);
router.get("/orders", controller.getOrders);
router.get("/export/:report", controller.exportReport);

module.exports = router;
