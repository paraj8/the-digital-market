const crypto = require("crypto");
const axios = require("axios");
const Razorpay = require("razorpay");

const Order = require("../orders/order_model");
const orderService = require("../orders/order_service");
const { createShippingService } = require("../shipping/shipping_service");
const {
  hasValidOrderServiceabilityEvidence,
  isPhysicalOrder,
} = require("../shipping/serviceability_evidence");
const {
  getRazorpayPaymentExpectation,
  providerPaymentMatchesOrder,
} = require("./razorpay_amount");
const {
  createRefundExecutionDisabledError,
  isRazorpayRefundEnabled,
} = require("./refund_feature_flag");

const shippingService = createShippingService();

const createRazorpayPaymentClient = () => {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    throw new Error("Razorpay credentials are not configured");
  }

  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
};
const getRazorpay = createRazorpayPaymentClient;

const createRazorpayRefundApiClient = () => {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    const error = new Error("Razorpay credentials are not configured");
    error.statusCode = 503;
    error.code = "RAZORPAY_NOT_CONFIGURED";
    throw error;
  }
  const client = axios.create({
    baseURL: "https://api.razorpay.com/v1",
    auth: {
      username: process.env.RAZORPAY_KEY_ID,
      password: process.env.RAZORPAY_KEY_SECRET,
    },
    timeout: 15000,
  });
  return {
    get: (...args) => client.get(...args),
    post: (path, ...args) => {
      const normalizedPath =
        typeof path === "string" ? path.split("?")[0] : "";
      if (!/^\/payments\/[^/]+\/refund\/?$/.test(normalizedPath)) {
        throw new Error(
          "The refund API client only permits refund creation requests."
        );
      }
      if (!isRazorpayRefundEnabled()) {
        throw createRefundExecutionDisabledError();
      }
      return client.post(path, ...args);
    },
  };
};

const createRazorpayOrder = async ({
  orderId,
  userId,
}, { paymentClientFactory = getRazorpay } = {}) => {
  const razorpay = paymentClientFactory();
  const candidateOrder = await Order.findOne({
    _id: orderId,
    user: userId,
  });
  if (!candidateOrder) {
    throw new Error("Order not found");
  }
  if (
    candidateOrder.paymentMethod !== "Razorpay" ||
    candidateOrder.orderStatus === "cancelled"
  ) {
    throw new Error("Order not found or payment provider does not match");
  }
  if (candidateOrder.paymentStatus === "paid") {
    throw new Error("This order is already paid");
  }
  if (candidateOrder.paymentProcessing) {
    const error = new Error(
      "A payment attempt is already being processed."
    );
    error.statusCode = 409;
    throw error;
  }
  const serviceabilityEvidence =
    isPhysicalOrder(candidateOrder) &&
    !hasValidOrderServiceabilityEvidence(candidateOrder)
      ? await shippingService.verifyExistingOrderServiceability(
          candidateOrder
        )
      : null;
  const order = await orderService.beginPaymentAttempt(
    orderId,
    "Razorpay",
    userId,
    serviceabilityEvidence
  );
  if (order.paymentStatus === "paid") {
    throw new Error("This order is already paid");
  }
  const paymentExpectation =
    getRazorpayPaymentExpectation(order);
  if (
    !paymentExpectation.matchesOrderTotal ||
    paymentExpectation.currency !== "INR"
  ) {
    const error = new Error(
      "Saved order payment amount does not match the order total."
    );
    error.statusCode = 409;
    error.code = "RAZORPAY_ORDER_AMOUNT_MISMATCH";
    throw error;
  }

  if (order.razorpayOrderId) {
    const existing = await razorpay.orders.fetch(order.razorpayOrderId);
    if (
      !existing ||
      existing.id !== order.razorpayOrderId ||
      !providerPaymentMatchesOrder(order, {
        amount: existing.amount,
        currency: existing.currency,
        orderId: existing.id,
      })
    ) {
      const error = new Error(
        "Stored Razorpay order amount or currency does not match the saved order."
      );
      error.statusCode = 409;
      error.code = "RAZORPAY_ORDER_AMOUNT_MISMATCH";
      throw error;
    }
    await orderService.finishPaymentAttempt({
      orderId: order._id,
      provider: "Razorpay",
      providerOrderId: existing.id,
      amountPaise: Number(existing.amount),
      currency: existing.currency,
    });
    return {
      keyId: process.env.RAZORPAY_KEY_ID,
      razorpayOrderId: existing.id,
      amount: Number(existing.amount),
      currency: existing.currency,
    };
  }

  const razorpayOrder = await razorpay.orders.create({
    amount: paymentExpectation.amountPaise,
    currency: "INR",
    receipt: String(order._id),
    notes: {
      application_order_id: String(order._id),
      user_id: String(order.user),
    },
  });
  if (
    !razorpayOrder?.id ||
    !providerPaymentMatchesOrder(order, {
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
    })
  ) {
    const error = new Error(
      "Razorpay returned an order with an unexpected amount or currency."
    );
    error.statusCode = 502;
    error.code = "RAZORPAY_ORDER_RESPONSE_INVALID";
    throw error;
  }

  await orderService.finishPaymentAttempt({
    orderId: order._id,
    provider: "Razorpay",
    providerOrderId: razorpayOrder.id,
    amountPaise: Number(razorpayOrder.amount),
    currency: razorpayOrder.currency,
  });

  return {
    keyId: process.env.RAZORPAY_KEY_ID,
    razorpayOrderId: razorpayOrder.id,
    amount: razorpayOrder.amount,
    currency: razorpayOrder.currency,
  };
};

const secureEqual = (left, right) => {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  return (
    leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer)
  );
};

const verifyPaymentSignature = ({
  razorpayOrderId,
  razorpayPaymentId,
  razorpaySignature,
}) => {
  if (!process.env.RAZORPAY_KEY_SECRET) {
    throw new Error("Razorpay credentials are not configured");
  }
  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    throw new Error("Incomplete Razorpay payment response");
  }

  const payload = `${razorpayOrderId}|${razorpayPaymentId}`;
  const expected = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(payload)
    .digest("hex");

  if (!secureEqual(expected, razorpaySignature)) {
    throw new Error("Invalid Razorpay payment signature");
  }
};

const verifyRazorpayPayment = async (
  {
    orderId,
    userId,
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
  },
  { paymentClientFactory = getRazorpay } = {}
) => {
  const order = await Order.findOne({
    _id: orderId,
    user: userId,
  });
  if (!order) {
    throw new Error("Order not found");
  }
  if (order.razorpayOrderId !== razorpayOrderId) {
    throw new Error("Razorpay order does not belong to this checkout");
  }

  verifyPaymentSignature({
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
  });

  const razorpay = paymentClientFactory();
  const [razorpayOrder, payment] = await Promise.all([
    razorpay.orders.fetch(razorpayOrderId),
    razorpay.payments.fetch(razorpayPaymentId),
  ]);

  if (
    payment.order_id !== razorpayOrderId ||
    razorpayOrder.id !== razorpayOrderId
  ) {
    throw new Error("Razorpay payment does not belong to this order");
  }
  if (payment.status !== "captured") {
    const error = new Error(
      "Razorpay payment has not been captured; fulfilment is unavailable."
    );
    error.statusCode = 409;
    error.code = "RAZORPAY_PAYMENT_NOT_CAPTURED";
    throw error;
  }

  const paymentDetails = {
    provider: "Razorpay",
    transactionId: razorpayPaymentId,
    razorpayOrderId,
    razorpayPaymentId,
    amountPaise: Number.isSafeInteger(Number(payment.amount))
      ? Number(payment.amount)
      : null,
    currency: payment.currency,
    captureStatus: payment.status,
  };
  const amountsMatch =
    providerPaymentMatchesOrder(order, {
      amount: razorpayOrder.amount,
      currency: razorpayOrder.currency,
      orderId: razorpayOrder.id,
    }) &&
    providerPaymentMatchesOrder(order, {
      amount: payment.amount,
      currency: payment.currency,
      orderId: payment.order_id,
    });
  if (!amountsMatch) {
    return orderService.savePaidReconciliationException(
      orderId,
      paymentDetails,
      "Captured Razorpay payment amount or currency does not match the saved order.",
      { preserveOrderStatus: order.orderStatus === "cancelled" }
    );
  }

  const completed = await orderService.completePaidOrder(orderId, {
    ...paymentDetails,
  });

  return completed;
};

const verifyWebhookSignature = (rawBody, signature) => {
  if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
    throw new Error("Razorpay webhook secret is not configured");
  }
  if (!signature) {
    throw new Error("Missing Razorpay webhook signature");
  }

  const expected = crypto
    .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest("hex");

  if (!secureEqual(expected, signature)) {
    throw new Error("Invalid Razorpay webhook signature");
  }
};

module.exports = {
  createRazorpayPaymentClient,
  createRazorpayOrder,
  createRazorpayRefundApiClient,
  verifyRazorpayPayment,
  verifyWebhookSignature,
};
