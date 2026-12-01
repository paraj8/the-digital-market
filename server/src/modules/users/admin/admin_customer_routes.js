const express = require("express");

const authMiddleware = require("../../../middleware/auth_middleware");
const adminMiddleware = require("../../../middleware/admin_middleware");
const customerController = require("./admin_customer_controller");

const router = express.Router();

router.use(authMiddleware, adminMiddleware);

router.get("/stats", customerController.getCustomerStatistics);
router.get("/", customerController.getCustomers);
router.get("/:id", customerController.getCustomerDetails);
router.patch("/:id/status", customerController.setCustomerBlocked);

module.exports = router;
