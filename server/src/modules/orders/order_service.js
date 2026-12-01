const Order = require(
  "./order_model"
);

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

const {
  markOrderAsFailed,
} = require(
  "./order_services/order_payment_service"
);

const {
  getOrders,
  getOrderById,
} = require(
  "./order_services/order_query_service"
);
const { runMongoTransaction } = require("../../services/mongo_transaction_service");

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

/*
====================================
COMPLETE PAID ORDER
====================================
====================================

Called after CashFree confirms
successful payment.
====================================
*/

const completePaidOrder = async (orderId, paymentDetails = {}) =>
  runMongoTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order) {
      throw new Error("Order not found");
    }
    if (order.paymentStatus === "paid") {
      return order;
    }
    if (order.orderStatus === "cancelled") {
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
    await reduceOrderStock(lockedOrder, session);
    if (lockedOrder.coupon) {
      await incrementCouponUsage(lockedOrder.coupon, session);
    }
    await cleanupCartAfterOrder(lockedOrder, session);

    lockedOrder.paymentStatus = "paid";
    lockedOrder.orderStatus = "confirmed";
    lockedOrder.inventoryStatus = "deducted";
    lockedOrder.paymentProcessing = false;
    await lockedOrder.save({ session });
    return lockedOrder;
  });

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

    if (order.inventoryStatus === "deducted") {
      await restoreOrderStock(order, session);
      order.inventoryStatus = "restored";
    }
    order.orderStatus = "cancelled";
    order.paymentProcessing = false;
    await order.save({ session });
    return order;
  });

/*
====================================
FAIL ORDER PAYMENT
====================================
====================================

Called when CashFree confirms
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
  return await markOrderAsFailed(
    orderId,
    reason
  );
};

/*
====================================
PUBLIC ORDER API
====================================
*/

module.exports = {
  createOrder,
  completePaidOrder,
  cancelOrder,
  failOrder,
  getOrders,
  getOrderById,
};