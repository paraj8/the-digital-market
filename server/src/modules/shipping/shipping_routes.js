const express = require("express");
const rateLimit = require("express-rate-limit");
const authMiddleware = require("../../middleware/auth_middleware");
const shippingController = require("./shipping_controller");
const {
  shippingValidationMiddleware,
  pinCodeServiceabilityValidationMiddleware,
  productTransitEstimateValidationMiddleware,
  cartTransitEstimateValidationMiddleware,
} = require("./shipping_validation");

const router = express.Router();

const shippingProviderLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: "SHIPPING_RATE_LIMITED",
      message: "Too many shipping requests. Try again later.",
    });
  },
});

const trackingWebhookLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: "TRACKING_WEBHOOK_RATE_LIMITED",
      message: "Too many tracking webhook requests.",
    });
  },
});

const publicServiceabilityLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: "SHIPPING_RATE_LIMITED",
      message: "Too many delivery checks. Try again later.",
    });
  },
});

router.post(
  "/webhooks/:providerId",
  trackingWebhookLimiter,
  shippingController.receiveTrackingWebhook
);
router.post(
  "/pincode-serviceability",
  publicServiceabilityLimiter,
  pinCodeServiceabilityValidationMiddleware,
  shippingController.checkPinCodeServiceability
);
router.post(
  "/pincode-transit-estimate",
  publicServiceabilityLimiter,
  productTransitEstimateValidationMiddleware,
  shippingController.checkPinCodeTransitEstimate
);
router.get("/checkout-status", shippingController.getCheckoutStatus);

router.use(authMiddleware, shippingProviderLimiter);
router.post(
  "/pincode-transit-estimate/cart",
  cartTransitEstimateValidationMiddleware,
  shippingController.checkPinCodeTransitEstimate
);
router.post(
  "/serviceability",
  shippingValidationMiddleware,
  shippingController.checkServiceability
);
router.post(
  "/quotes",
  shippingValidationMiddleware,
  shippingController.createQuote
);

module.exports = router;
