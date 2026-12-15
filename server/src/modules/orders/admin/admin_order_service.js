
const Order = require("../order_model");
const User = require("../../users/users_model");
const orderService = require("../order_service");

const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
];
const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"];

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

  /*
  ====================================
  RETURN
  ====================================
  */

  return {
    orders,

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

  return order;
};

module.exports = {
  buildAdminOrderFilter,
  getAllOrders,
  updateOrderStatus,
  getOrderById,
};

