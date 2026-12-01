const Order = require(
  "../order_model"
);

/*
====================================
MARK ORDER AS PAID
====================================

Used when CashFree confirms
successful payment.
====================================
*/

const markOrderAsPaid =
  async (
    orderId
  ) => {
    const order =
      await Order.findById(
        orderId
      );

    if (!order) {
      throw new Error(
        "Order not found"
      );
    }

    /*
    --------------------------------
    DON'T PROCESS PAID ORDER AGAIN
    --------------------------------
    */

    if (
      order.paymentStatus ===
      "paid"
    ) {
      return order;
    }

    order.paymentStatus =
      "paid";

    order.orderStatus =
      "confirmed";

    await order.save();

    return order;
  };

/*
====================================
MARK ORDER AS FAILED
====================================

Used when CashFree confirms
that the payment failed.

IMPORTANT:

We DO NOT:

- reduce stock
- increase sales
- update coupon usage
- clear cart
====================================
*/

const markOrderAsFailed =
  async (
    orderId,
    reason = ""
  ) => {
    const order = await Order.findOneAndUpdate(
      {
        _id: orderId,
        paymentStatus: { $ne: "paid" },
        orderStatus: { $ne: "cancelled" },
      },
      {
        $set: {
          paymentStatus: "failed",
          orderStatus: "pending",
          ...(reason ? { notes: reason } : {}),
        },
      },
      { new: true }
    );
    if (order) {
      return order;
    }

    const existing = await Order.findById(orderId);
    if (!existing) {
      throw new Error("Order not found");
    }
    return existing;
  };

/*
====================================
EXPORT PAYMENT SERVICES
====================================
*/

module.exports = {
  markOrderAsPaid,
  markOrderAsFailed,
};