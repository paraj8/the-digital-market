const Order = require("../orders/order_model");
const orderService = require("../orders/order_service");
const {
  createRazorpayOrder,
  verifyRazorpayPayment,
  verifyWebhookSignature,
} = require("./razorpay_service");
const {
  providerPaymentMatchesOrder,
} = require("./razorpay_amount");
const { createRefundService } = require("./refund_service");

const refundService = createRefundService();

const createOrder = async (req, res) => {
  try {
    const { orderId } = req.body;
    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "Order ID is required",
      });
    }
    const data = await createRazorpayOrder({
      orderId,
      userId: req.user.id,
    });
    return res.status(201).json({
      success: true,
      message: "Razorpay order created successfully",
      data,
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message || "Failed to create Razorpay order",
      code: error.code,
    });
  }
};

const verifyPayment = async (req, res) => {
  try {
    const order = await verifyRazorpayPayment({
      orderId: req.body.orderId,
      userId: req.user.id,
      razorpayOrderId: req.body.razorpay_order_id,
      razorpayPaymentId: req.body.razorpay_payment_id,
      razorpaySignature: req.body.razorpay_signature,
    });
    return res.status(200).json({
      success: true,
      message:
        order.fulfilmentStatus === "reconciliation_required"
          ? "Payment was captured and the order requires reconciliation."
          : "Razorpay payment verified successfully",
      data: {
        application_order_status: order.orderStatus,
        application_payment_status: order.paymentStatus,
        application_fulfilment_status: order.fulfilmentStatus,
        order_amount: order.totalAmount,
        payment_method: "Razorpay",
      },
    });
  } catch (error) {
    return res.status(error.statusCode || 400).json({
      success: false,
      message: error.message || "Razorpay payment verification failed",
      code: error.code,
    });
  }
};

const markFailed = async (req, res) => {
  try {
    const order = await Order.findOne({
      _id: req.body.orderId,
      user: req.user.id,
    });
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }
    if (order.paymentStatus !== "paid") {
      if (order.paymentProcessing || order.razorpayOrderId) {
        return res.status(202).json({
          success: true,
          message:
            "Payment outcome is awaiting confirmation from Razorpay.",
        });
      }
      await orderService.failOrder(
        order._id,
        req.body.reason || "Razorpay payment failed or was cancelled"
      );
    }
    return res.status(200).json({
      success: true,
      message: "Payment failure recorded",
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: "Failed to record payment status",
    });
  }
};

const getStatus = async (req, res) => {
  try {
    const order = await Order.findOne({
      _id: req.params.orderId,
      user: req.user.id,
    });
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }
    return res.status(200).json({
      success: true,
      data: {
        application_order_status: order.orderStatus,
        application_payment_status: order.paymentStatus,
        application_fulfilment_status: order.fulfilmentStatus,
        razorpay_order_id: order.razorpayOrderId,
        razorpay_payment_id: order.razorpayPaymentId,
        order_amount: order.totalAmount,
        payment_method: "Razorpay",
      },
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: "Failed to get payment status",
    });
  }
};

const webhook = async (req, res) => {
  try {
    verifyWebhookSignature(req.rawBody, req.headers["x-razorpay-signature"]);
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: "Invalid webhook signature",
    });
  }

  const event = req.body?.event;
  if (typeof event === "string" && event.startsWith("refund.")) {
    try {
      const result = await refundService.processRefundWebhook({
        eventId: req.headers["x-razorpay-event-id"],
        eventType: event,
        refundEntity: req.body?.payload?.refund?.entity,
      });
      return res.status(200).json({
        success: true,
        duplicate: result.duplicate,
      });
    } catch (error) {
      const knownError =
        Number.isInteger(error.statusCode) && error.statusCode >= 400;
      return res.status(knownError ? error.statusCode : 500).json({
        success: false,
        code: knownError
          ? error.code || "INVALID_REFUND_WEBHOOK"
          : "REFUND_WEBHOOK_PROCESSING_FAILED",
        message: knownError
          ? error.message
          : "Refund webhook processing failed; provider retries are safe.",
      });
    }
  }
  const entity = req.body?.payload?.payment?.entity;
  if (!entity) {
    return res.status(200).json({ success: true });
  }

  try {
    const applicationOrderId =
      entity.notes?.application_order_id ||
      null;
    const order = applicationOrderId
      ? await Order.findById(applicationOrderId)
      : await Order.findOne({ razorpayOrderId: entity.order_id });

    if (!order) {
      return res.status(200).json({ success: true });
    }

    if (event === "payment.captured") {
      const paymentDetails = {
        provider: "Razorpay",
        transactionId: entity.id,
        razorpayOrderId: entity.order_id,
        razorpayPaymentId: entity.id,
        amountPaise: Number.isSafeInteger(Number(entity.amount))
          ? Number(entity.amount)
          : null,
        currency: entity.currency,
        captureStatus: "captured",
      };
      const amountMatches =
        Boolean(entity.id && entity.order_id) &&
        providerPaymentMatchesOrder(order, {
          amount: entity.amount,
          currency: entity.currency,
          orderId: entity.order_id,
        });
      if (!amountMatches) {
        await orderService.savePaidReconciliationException(
          order._id,
          paymentDetails,
          "Captured Razorpay payment amount, currency, or order ID does not match the saved order.",
          { preserveOrderStatus: order.orderStatus === "cancelled" }
        );
      } else {
        await orderService.completePaidOrder(order._id, paymentDetails);
      }
    }

    if (event === "payment.failed") {
      if (order.paymentStatus !== "paid") {
        await orderService.failOrder(
          order._id,
          entity.error_description || "Razorpay payment failed"
        );
      }
    }

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Razorpay webhook processing error:", error);
    return res.status(500).json({
      success: false,
      message: "Webhook processing failed",
    });
  }
};

module.exports = {
  createOrder,
  verifyPayment,
  markFailed,
  getStatus,
  webhook,
};
