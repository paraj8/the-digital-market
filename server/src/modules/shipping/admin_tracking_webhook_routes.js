const express = require("express");
const authMiddleware = require("../../middleware/auth_middleware");
const adminMiddleware = require("../../middleware/admin_middleware");
const controller = require("./admin_tracking_webhook_controller");

const router = express.Router();

router.use(authMiddleware, adminMiddleware);
router.get("/", controller.listDeliveries);
router.post("/:deliveryId/retry", controller.retryDelivery);

module.exports = router;
