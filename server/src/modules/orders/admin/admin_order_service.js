
const Order = require("../order_model");
const User = require("../../users/users_model");
const orderService = require("../order_service");
const Shipment = require("../../shipping/shipment_model");

const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
];
const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"];

const getOrderActionEligibility = (order, { hasShipmentAttempt = false } = {}) => {
  const confirmationReason =
    order.orderStatus !== "pending"
      ? "Only pending orders can be confirmed."
      : order.paymentStatus !== "paid"
        ? "Payment is not marked as paid."
        : order.reservationRequired &&
            order.inventoryStatus !== "deducted"
          ? "Reserved inventory has not been consumed."
          : order.reservationRequired &&
              order.fulfilmentStatus !== "ready"
            ? "Inventory fulfilment is not ready."
            : null;

  const cancellationReason =
    order.orderStatus === "cancelled"
      ? "Cancelled orders cannot be reopened."
      : ["shipped", "delivered"].includes(order.orderStatus)
        ? "This order has shipped and cannot be cancelled through order management."
        : hasShipmentAttempt
          ? "A courier booking attempt exists. Review shipment operations before taking action."
          : null;
  const refundReviewEligible =
    order.paymentMethod === "Razorpay" &&
    order.paymentStatus === "paid" &&
    order.paymentCaptureStatus === "captured" &&
    Boolean(order.razorpayPaymentId);
  const refundReviewReason = refundReviewEligible
    ? "Captured Razorpay payment is available for review. Verify the provider refund balance in Refund Management before approving any refund."
    : order.paymentMethod !== "Razorpay"
      ? "Refund review is not prepared for this payment method."
      : order.paymentStatus === "refunded"
        ? "The order has a refunded status. Reconcile provider refund history in Refund Management before further action."
        : order.paymentStatus !== "paid" ||
            order.paymentCaptureStatus !== "captured"
          ? "A captured payment is required before refund eligibility can be reviewed."
          : "A verified Razorpay payment reference is missing.";

  return {
    confirmOrder: {
      available: confirmationReason === null,
      reason: confirmationReason,
    },
    cancelOrder: {
      available: cancellationReason === null,
      reason: cancellationReason,
    },
    refundReview: {
      eligible: refundReviewEligible,
      reason: refundReviewReason,
    },
  };
};

const withActionEligibility = (order, hasShipmentAttempt) => ({
  ...order.toObject(),
  actionEligibility: getOrderActionEligibility(order, { hasShipmentAttempt }),
});

const buildAdminOrderFilter = ({ status, paymentStatus } = {}) => {
  if (status && !ORDER_STATUSES.includes(status)) {
    throw new Error("Invalid order status filter");
  }
  if (paymentStatus && !PAYMENT_STATUSES.includes(paymentStatus)) {
    throw new Error("Invalid payment status filter");
  }
  return {
    ...(status ? { orderStatus: status } : {}),
    ...(paymentStatus ? { paymentStatus } : {}),
  };
};

/*
====================================
GET ALL ORDERS - ADMIN
====================================
*/

const getAllOrders = async ({
  page = 1,
  limit = 20,
  status,
  paymentStatus,
  search,
}) => {
  const currentPage = Math.max(
    Number(page) || 1,
    1
  );

  const perPage = Math.min(
    Math.max(
      Number(limit) || 20,
      1
    ),
    100
  );

  const skip =
    (currentPage - 1) *
    perPage;

  const filter = buildAdminOrderFilter({ status, paymentStatus });

  /*
  ====================================
  SEARCH FILTER
  ====================================
  */

  if (search) {
    // Escape special RegExp characters
    const escapedSearch =
      search.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

    const searchRegex =
      new RegExp(
        escapedSearch,
        "i"
      );

    const users =
      await User.find({
        $or: [
          {
            fullName:
              searchRegex,
          },
          {
            email:
              searchRegex,
          },
        ],
      }).select("_id");

    filter.user = {
      $in: users.map(
        (user) => user._id
      ),
    };
  }

  /*
  ====================================
  GET ORDERS
  ====================================
  */

  const [
    orders,
    totalOrders,
  ] = await Promise.all([
    Order.find(filter)
      .populate(
        "user",
        "fullName email"
      )
      .populate(
        "shippingAddress",
        "fullName phone addressLine1 addressLine2 landmark city state country postalCode addressType"
      )
      .populate(
        "coupon",
        "code discountType discountValue"
      )
      .sort({
        createdAt: -1,
      })
      .skip(skip)
      .limit(perPage),

    Order.countDocuments(
      filter
    ),
  ]);

  const shipmentAttempts = orders.length
    ? await Shipment.find({
        order: { $in: orders.map((order) => order._id) },
        "attempts.0": { $exists: true },
      })
        .select("order")
        .lean()
    : [];
  const ordersWithShipmentAttempts = new Set(
    shipmentAttempts.map((shipment) => String(shipment.order))
  );

  /*
  ====================================
  RETURN
  ====================================
  */

  return {
    orders: orders.map((order) =>
      withActionEligibility(
        order,
        ordersWithShipmentAttempts.has(String(order._id))
      )
    ),

    pagination: {
      currentPage,

      limit: perPage,

      totalOrders,

      totalPages:
        Math.ceil(
          totalOrders /
            perPage
        ),
    },
  };
};

/*
====================================
UPDATE ORDER STATUS - ADMIN
====================================
*/

const updateOrderStatus =
  async (
    orderId,
    orderStatus
  ) => {
    const allowedStatuses = [
      "pending",
      "confirmed",
      "processing",
      "shipped",
      "delivered",
      "cancelled",
    ];

    /*
    Validate status
    */

    if (
      !allowedStatuses.includes(
        orderStatus
      )
    ) {
      throw new Error(
        "Invalid order status"
      );
    }

    if (orderStatus === "cancelled") {
      return orderService.cancelOrder(orderId);
    }

    /*
    Find order
    */

    const order =
      await Order.findById(
        orderId
      );

    if (!order) {
      throw new Error(
        "Order not found"
      );
    }
    if (order.orderStatus === "cancelled") {
      const error = new Error(
        "A cancelled order cannot be reopened."
      );
      error.statusCode = 409;
      throw error;
    }
    if (order.orderStatus === orderStatus) {
      return order;
    }
    if (["processing", "shipped", "delivered"].includes(orderStatus)) {
      const error = new Error(
        order.reservationRequired &&
          order.inventoryStatus !== "deducted"
          ? "This order cannot be fulfilled until its reserved inventory is consumed."
          : "Processing, shipped, and delivered states are managed by explicit shipment operations."
      );
      error.statusCode = 409;
      error.code =
        order.reservationRequired &&
        order.inventoryStatus !== "deducted"
          ? "ORDER_INVENTORY_NOT_READY"
          : "ORDER_STATUS_REQUIRES_FULFILMENT_ACTION";
      throw error;
    }
    if (orderStatus !== "confirmed" || order.orderStatus !== "pending") {
      const error = new Error(
        "This order status cannot be set directly."
      );
      error.statusCode = 409;
      error.code = "ORDER_STATUS_TRANSITION_INVALID";
      throw error;
    }
    if (
      order.paymentStatus !== "paid" ||
      (order.reservationRequired &&
        (order.inventoryStatus !== "deducted" ||
          order.fulfilmentStatus !== "ready"))
    ) {
      const error = new Error(
        "Only paid orders with ready inventory can be confirmed."
      );
      error.statusCode = 409;
      error.code = "ORDER_STATUS_TRANSITION_INVALID";
      throw error;
    }

    /*
    Update status
    */

    order.orderStatus =
      orderStatus;

    /*
    IMPORTANT:
    Payment status is NOT changed
    here.

    CashFree verification is the
    source of truth for payment.
    */

    await order.save();

    return order;
  };

  /*
====================================
GET ORDER BY ID - ADMIN
====================================
*/

const getOrderById = async (
  orderId
) => {
  const order =
    await Order.findById(orderId)
      .populate(
        "user",
        "fullName email"
      )
      .populate(
        "shippingAddress",
        "fullName phone addressLine1 addressLine2 landmark city state country postalCode addressType"
      )
      .populate(
        "coupon",
        "code discountType discountValue"
      );

  if (!order) {
    throw new Error(
      "Order not found"
    );
  }

  const hasShipmentAttempt = Boolean(
    await Shipment.exists({
      order: order._id,
      "attempts.0": { $exists: true },
    })
  );

  return withActionEligibility(order, hasShipmentAttempt);
};

module.exports = {
  buildAdminOrderFilter,
  getOrderActionEligibility,
  getAllOrders,
  updateOrderStatus,
  getOrderById,
};

