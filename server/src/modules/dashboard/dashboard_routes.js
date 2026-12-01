const express = require("express");
const authMiddleware = require("../../middleware/auth_middleware");
const productAdminMiddleware = require("../products/admin/product_admin_middleware");
const dashboardController = require("./dashboard_controller");

const router = express.Router();

router.use(authMiddleware, productAdminMiddleware);
router.get("/", dashboardController.getDashboard);

module.exports = router;
