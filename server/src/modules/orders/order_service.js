const Order = require(
  "./order_model"
);
const InventoryReservation = require(
  "../inventory/inventory_reservation_model"
);
const Shipment = require("../shipping/shipment_model");

const {
  createPendingOrder,
} = require(
  "./order_services/order_creation_service"
);

const {
  validateOrderInventory,
  reduceOrderStock,
  restoreOrderStock,
  cleanupCartAfterOrder,
} = require(
  "./order_services/order_inventory_service"
);

const {
  incrementCouponUsage,
} = require(
  "./order_services/order_coupon_service"
);

const inventoryReservationService = require(
  "../inventory/inventory_reservation_service"
);

const {
  getOrders,
  getOrderById,
} = require(
  "./order_services/order_query_service"
);
const { runMongoTransaction } = require("../../services/mongo_transaction_service");
const { toPaise } = require("../razorpay/razorpay_amount");
const {
  hasValidOrderServiceabilityEvidence,
  isPhysicalOrder,
} = require("../shipping/serviceability_evidence");

const preparePaymentServiceabilityEvidence = (
  order,
  serviceabilityEvidence
) => {
  if (
    !isPhysicalOrder(order) ||
    hasValidOrderServiceabilityEvidence(order)
  ) {
    return null;
  }
  if (!serviceabilityEvidence) {
    const error = new Error(
      "Verified Delhivery serviceability is required before creating a payment order."
    );
    error.statusCode = 409;
    error.code = "SHIPPING_SERVICEABILITY_EVIDENCE_REQUIRED";
    throw error;
  }
  const boundEvidence = {
    ...serviceabilityEvidence,
    boundAt: new Date(),
  };
  const orderSnapshot =
    typeof order.toObject === "function"
      ? order.toObject()
      : order;
  if (
    !hasValidOrderServiceabilityEvidence({
      ...orderSnapshot,
      shippingServiceabilityEvidence: boundEvidence,
    })
  ) {
    const error = new Error(
      "Verified Delhivery serviceability does not match this order."
    );
    error.statusCode = 409;
    error.code = "SHIPPING_SERVICEABILITY_EVIDENCE_MISMATCH";
    throw error;
  }
  return boundEvidence;
};

const assertServiceabilityEvidenceForSettlement = (order) => {
  if (
    isPhysicalOrder(order) &&
    !hasValidOrderServiceabilityEvidence(order)
  ) {
    const error = new Error(
      "Captured payment requires delivery-serviceability review before fulfilment."
    );
    error.statusCode = 409;
    error.code = "ORDER_SERVICEABILITY_EVIDENCE_MISSING";
    throw error;
  }
};

/*
====================================
CREATE ORDER
====================================
*/

const createOrder = async (
  userId,
  checkoutData
) => {
  return await createPendingOrder(
    userId,
    checkoutData
  );
};

const beginPaymentAttempt = async (
  orderId,
  provider,
  userId = null,
  serviceabilityEvidence = null
) =>
  runMongoTransaction(async (session) => {
    const filter = {
      _id: orderId,
      paymentMethod: provider,
      orderStatus: { $ne: "cancelled" },
      paymentStatus: { $ne: "paid" },
      ...(userId ? { user: userId } : {}),
    };
    const order = await Order.findOne(filter).session(session);
    if (!order) {
      throw new Error("Order not found or payment provider does not match");
    }
    if (order.paymentProcessing) {
      const error = new Error("A payment attempt is already being processed.");
      error.statusCode = 409;
      throw error;
    }

    const paymentEvidence = preparePaymentServiceabilityEvidence(
      order,
      serviceabilityEvidence
    );
    if (paymentEvidence) {
      order.shippingServiceabilityEvidence = paymentEvidence;
    }

    if (order.reservationRequired) {
      await inventoryReservationService.prepareOrderReservationForPayment({
        order,
        session,
      });
    }
    order.paymentProcessing = true;
    await order.save({ session });
    return order;
  });

const finishPaymentAttempt = async ({
  orderId,
  provider,
  providerOrderId,
  amountPaise,
  currency,
}) =>
  runMongoTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order) {
      throw new Error("Order not found");
    }
    if (provider === "Razorpay") {
      const expectedAmountPaise = toPaise(order.totalAmount);
      const lockedAmountPaise =
        amountPaise === undefined ? expectedAmountPaise : amountPaise;
      const lockedCurrency = currency || "INR";
      if (
        lockedAmountPaise !== expectedAmountPaise ||
        lockedCurrency !== "INR" ||
        (order.paymentAmountPaise != null &&
          order.paymentAmountPaise !== lockedAmountPaise) ||
        (order.paymentCurrency &&
          order.paymentCurrency !== lockedCurrency) ||
        (order.razorpayOrderId &&
          order.razorpayOrderId !== providerOrderId)
      ) {
        const error = new Error(
          "Razorpay payment order does not match the saved order amount and currency."
        );
        error.statusCode = 409;
        error.code = "RAZORPAY_ORDER_AMOUNT_MISMATCH";
        throw error;
      }
      order.razorpayOrderId = providerOrderId;
      order.paymentAmountPaise = lockedAmountPaise;
      order.paymentCurrency = lockedCurrency;
      order.paymentAmountLockedAt =
        order.paymentAmountLockedAt || new Date();
    } else if (provider === "CashFree") {
      order.cashfreeOrderId = providerOrderId;
    } else {
      throw new Error("Unsupported payment provider");
    }
    order.paymentProvider = provider;
    order.paymentProcessing = false;
    await order.save({ session });
    return order;
  });

/*
====================================
COMPLETE PAID ORDER
====================================
====================================

Called after the payment provider confirms
a successful payment.
====================================
*/

const savePaidReconciliationException = async (
  orderId,
  paymentDetails,
  reason,
  { preserveOrderStatus = false } = {}
) =>
  runMongoTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order) {
      throw new Error("Order not found");
    }
    if (order.paymentStatus === "paid") {
      return order;
    }

    order.paymentStatus = "paid";
    if (!preserveOrderStatus && order.orderStatus !== "cancelled") {
      order.orderStatus = "confirmed";
    }
    order.paymentProcessing = false;
    order.fulfilmentStatus = "reconciliation_required";
    if (paymentDetails.provider) {
      order.paymentProvider = paymentDetails.provider;
    }
    if (paymentDetails.provider === "Razorpay") {
      order.paymentCaptureStatus =
        paymentDetails.captureStatus === "captured" ? "captured" : "unknown";
      order.paymentCapturedAt =
        paymentDetails.captureStatus === "captured"
          ? order.paymentCapturedAt || new Date()
          : null;
    }
    if (paymentDetails.transactionId) {
      order.paymentTransactionId = paymentDetails.transactionId;
    }
    if (paymentDetails.razorpayOrderId) {
      order.razorpayOrderId = paymentDetails.razorpayOrderId;
    }
    if (paymentDetails.razorpayPaymentId) {
      order.razorpayPaymentId = paymentDetails.razorpayPaymentId;
    }
    if (paymentDetails.cashfreeOrderId) {
      order.cashfreeOrderId = paymentDetails.cashfreeOrderId;
    }
    if (
      paymentDetails.provider === "Razorpay" &&
      order.paymentAmountPaise == null &&
      Number.isSafeInteger(paymentDetails.amountPaise) &&
      paymentDetails.amountPaise > 0
    ) {
      order.paymentAmountPaise = paymentDetails.amountPaise;
      order.paymentCurrency = paymentDetails.currency || null;
      order.paymentAmountLockedAt = new Date();
    }
    order.notes = [
      order.notes,
      `Fulfilment reconciliation required: ${reason}`,
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2000);
    await order.save({ session });

    const reservation = await InventoryReservation.findOne({
      order: order._id,
    }).session(session);
    if (reservation && reservation.status !== "consumed") {
      reservation.status = "reconciliation_required";
      await reservation.save({ session });
    }
    return order;
  });

const completePaidOrder = async (orderId, paymentDetails = {}) => {
  try {
    return await runMongoTransaction(async (session) => {
      const order = await Order.findById(orderId).session(session);
      if (!order) {
        throw new Error("Order not found");
      }
      if (order.paymentStatus === "paid") {
        return order;
      }
      if (
        order.shippingQuote &&
        paymentDetails.provider === "Razorpay" &&
        paymentDetails.captureStatus !== "captured"
      ) {
        const error = new Error(
          "A captured Razorpay payment is required before shipping fulfilment."
        );
        error.statusCode = 409;
        error.code = "RAZORPAY_PAYMENT_NOT_CAPTURED";
        throw error;
      }
      assertServiceabilityEvidenceForSettlement(order);
      if (order.orderStatus === "cancelled") {
        if (order.reservationRequired) {
          const error = new Error(
            "Payment was captured after this order was cancelled."
          );
          error.code = "ORDER_CANCELLED_PAYMENT_CAPTURED";
          throw error;
        }
        const error = new Error(
          "A cancelled order cannot be completed as paid."
        );
        error.statusCode = 409;
        throw error;
      }

      const lockedOrder = await Order.findOneAndUpdate(
        {
          _id: orderId,
          paymentStatus: { $ne: "paid" },
          orderStatus: { $ne: "cancelled" },
        },
        {
          $set: {
            paymentProcessing: true,
            ...(paymentDetails.provider
              ? { paymentProvider: paymentDetails.provider }
              : {}),
            ...(paymentDetails.transactionId
              ? { paymentTransactionId: paymentDetails.transactionId }
              : {}),
            ...(paymentDetails.razorpayOrderId
              ? { razorpayOrderId: paymentDetails.razorpayOrderId }
              : {}),
            ...(paymentDetails.razorpayPaymentId
              ? { razorpayPaymentId: paymentDetails.razorpayPaymentId }
              : {}),
            ...(paymentDetails.cashfreeOrderId
              ? { cashfreeOrderId: paymentDetails.cashfreeOrderId }
              : {}),
          },
        },
        { new: true, session }
      );

      if (!lockedOrder) {
        const existingOrder = await Order.findById(orderId).session(session);
        if (existingOrder?.paymentStatus === "paid") {
          return existingOrder;
        }
        const error = new Error("Order payment is being processed.");
        error.statusCode = 409;
        throw error;
      }

      await validateOrderInventory(lockedOrder, session);
      if (lockedOrder.reservationRequired) {
        await inventoryReservationService.consumeOrderReservation({
          order: lockedOrder,
          session,
        });
      }
      await reduceOrderStock(lockedOrder, session);
      if (lockedOrder.coupon) {
        await incrementCouponUsage(lockedOrder.coupon, session);
      }
      await cleanupCartAfterOrder(lockedOrder, session);

      lockedOrder.paymentStatus = "paid";
      lockedOrder.orderStatus = "confirmed";
      lockedOrder.inventoryStatus = "deducted";
      lockedOrder.fulfilmentStatus = "ready";
      if (paymentDetails.provider === "Razorpay") {
        lockedOrder.paymentCaptureStatus =
          paymentDetails.captureStatus === "captured" ? "captured" : "unknown";
        lockedOrder.paymentCapturedAt =
          paymentDetails.captureStatus === "captured" ? new Date() : null;
      }
      lockedOrder.paymentProcessing = false;
      await lockedOrder.save({ session });
      return lockedOrder;
    });
  } catch (error) {
    if (
      ![
        "RESERVATION_PRODUCT_UNAVAILABLE",
        "RESERVATION_VARIANT_UNAVAILABLE",
        "RESERVATION_STOCK_UNAVAILABLE",
        "RESERVATION_STOCK_CHANGED",
        "RESERVATION_MISSING",
        "RESERVATION_RELEASE_CONFLICT",
        "RESERVATION_ORDER_CONFLICT",
        "ORDER_CANCELLED_PAYMENT_CAPTURED",
        "ORDER_SERVICEABILITY_EVIDENCE_MISSING",
      ].includes(error.code)
    ) {
      throw error;
    }
    return savePaidReconciliationException(
      orderId,
      paymentDetails,
      error.message,
      {
        preserveOrderStatus:
          error.code === "ORDER_CANCELLED_PAYMENT_CAPTURED",
      }
    );
  }
};

const cancelOrder = async (orderId) =>
  runMongoTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order) {
      throw new Error("Order not found");
    }
    if (order.orderStatus === "cancelled") {
      return order;
    }
    if (["shipped", "delivered"].includes(order.orderStatus)) {
      const error = new Error(
        "Orders that have shipped cannot be cancelled through inventory management."
      );
      error.statusCode = 409;
      throw error;
    }

    const shipmentActivityQuery = Shipment.exists({
      order: order._id,
      "attempts.0": { $exists: true },
    });
    shipmentActivityQuery.session(session);
    if (await shipmentActivityQuery) {
      const error = new Error(
        "Orders with a courier booking attempt cannot be cancelled through order status management."
      );
      error.statusCode = 409;
      error.code = "ORDER_SHIPMENT_ALREADY_STARTED";
      throw error;
    }

    if (order.inventoryStatus === "deducted") {
      await restoreOrderStock(order, session);
      order.inventoryStatus = "restored";
    }
    let paymentAttemptIsAmbiguous = false;
    if (order.reservationRequired && order.paymentStatus !== "paid") {
      paymentAttemptIsAmbiguous = Boolean(
        order.paymentProcessing ||
          order.razorpayOrderId ||
          order.cashfreeOrderId
      );
      if (paymentAttemptIsAmbiguous) {
        order.fulfilmentStatus = "reconciliation_required";
      } else {
        await inventoryReservationService.releaseOrderReservation({
          orderId: order._id,
          session,
        });
        order.fulfilmentStatus = "expired";
      }
    }
    order.orderStatus = "cancelled";
    if (!paymentAttemptIsAmbiguous) {
      order.paymentProcessing = false;
    }
    await order.save({ session });
    return order;
  });

/*
====================================
FAIL ORDER PAYMENT
====================================
====================================

Called when the payment provider confirms
that the payment failed.

IMPORTANT:

We DO NOT:

- reduce stock
- increase sales
- update coupon usage
- clear cart
====================================
*/

const failOrder = async (
  orderId,
  reason = ""
) => {
  return runMongoTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order) {
      throw new Error("Order not found");
    }
    if (order.paymentStatus === "paid") {
      return order;
    }

    order.paymentStatus = "failed";
    if (order.orderStatus !== "cancelled") {
      order.orderStatus = "pending";
    }
    order.paymentProcessing = false;
    if (reason) {
      order.notes = reason;
    }
    if (order.reservationRequired) {
      await inventoryReservationService.releaseOrderReservation({
        orderId: order._id,
        session,
      });
      order.fulfilmentStatus = "expired";
    }
    await order.save({ session });
    return order;
  });
};

/*
====================================
PUBLIC ORDER API
====================================
*/

module.exports = {
  createOrder,
  beginPaymentAttempt,
  finishPaymentAttempt,
  completePaidOrder,
  savePaidReconciliationException,
  cancelOrder,
  failOrder,
  getOrders,
  getOrderById,
  preparePaymentServiceabilityEvidence,
  assertServiceabilityEvidenceForSettlement,
};