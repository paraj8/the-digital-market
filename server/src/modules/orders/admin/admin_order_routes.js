const express = require("express");
const rateLimit = require("express-rate-limit");

const router = express.Router();

const adminOrderController = require(
  "./admin_order_controller"
);

const authMiddleware = require(
  "../../../middleware/auth_middleware"
);

const adminMiddleware = require(
  "../../../middleware/admin_middleware"
);
const refundController = require("../../razorpay/refund_controller");

const courierOperationLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({
      success: false,
      code: "SHIPPING_RATE_LIMITED",
      message: "Too many courier operations. Try again later.",
    }),
});

const refundOperationLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 6,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({
      success: false,
      code: "REFUND_RATE_LIMITED",
      message: "Too many refund operations. Try again later.",
    }),
});

router.get(
  "/:id/refunds",
  authMiddleware,
  adminMiddleware,
  refundController.getRefundSummary
);

router.post(
  "/:id/refunds",
  authMiddleware,
  adminMiddleware,
  refundOperationLimiter,
  refundController.submitRefund
);

router.post(
  "/:id/refunds/:refundId/reconcile",
  authMiddleware,
  adminMiddleware,
  refundOperationLimiter,
  refundController.reconcileRefund
);

router.get(
  "/courier-capabilities",
  authMiddleware,
  adminMiddleware,
  adminOrderController.getCourierCapabilities
);

router.get(
  "/:id/shipment-readiness",
  authMiddleware,
  adminMiddleware,
  adminOrderController.getShipmentReadinessPreview
);

router.get(
  "/:id/shipments",
  authMiddleware,
  adminMiddleware,
  adminOrderController.listShipments
);

router.post(
  "/:id/shipments",
  authMiddleware,
  adminMiddleware,
  courierOperationLimiter,
  adminOrderController.generateShipments
);

router.post(
  "/:id/shipments/:shipmentId/retry",
  authMiddleware,
  adminMiddleware,
  courierOperationLimiter,
  adminOrderController.retryShipment
);

router.post(
  "/:id/shipments/:shipmentId/reconcile",
  authMiddleware,
  adminMiddleware,
  courierOperationLimiter,
  adminOrderController.reconcileShipment
);

router.post(
  "/:id/shipments/:shipmentId/reconcile-rejection",
  authMiddleware,
  adminMiddleware,
  courierOperationLimiter,
  adminOrderController.confirmShipmentProviderRejection
);

router.post(
  "/:id/shipments/:shipmentId/tracking/refresh",
  authMiddleware,
  adminMiddleware,
  courierOperationLimiter,
  adminOrderController.refreshShipmentTracking
);

router.get(
  "/:id/shipments/:shipmentId/tracking-events",
  authMiddleware,
  adminMiddleware,
  adminOrderController.getShipmentTrackingHistory
);

router.post(
  "/:id/shipments/:shipmentId/tracking-events/:eventId/retry",
  authMiddleware,
  adminMiddleware,
  courierOperationLimiter,
  adminOrderController.retryShipmentTrackingEvent
);

router.post(
  "/:id/shipments/:shipmentId/label/refresh",
  authMiddleware,
  adminMiddleware,
  courierOperationLimiter,
  adminOrderController.retrieveShipmentLabel
);

router.get(
  "/:id/shipments/:shipmentId/label/document",
  authMiddleware,
  adminMiddleware,
  courierOperationLimiter,
  adminOrderController.downloadShipmentLabel
);

router.post(
  "/:id/shipments/:shipmentId/cancel",
  authMiddleware,
  adminMiddleware,
  courierOperationLimiter,
  adminOrderController.cancelShipment
);

/*
====================================
GET ALL ORDERS - ADMIN
====================================
*/

router.get(
  "/",
  authMiddleware,
  adminMiddleware,
  adminOrderController.getAllOrders
);

/*
====================================
GET ORDER BY ID - ADMIN
====================================
*/

router.get(
  "/:id",
  authMiddleware,
  adminMiddleware,
  adminOrderController.getOrderById
);

/*
====================================
UPDATE ORDER STATUS - ADMIN
====================================
*/

router.patch(
  "/:id/status",
  authMiddleware,
  adminMiddleware,
  adminOrderController.updateOrderStatus
);

module.exports = router;