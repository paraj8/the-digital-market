const Order = require("../orders/order_model");
const Product = require("../products/products_model");
const User = require("../users/users_model");
const Warehouse = require("../warehouses/warehouse_model");
const InventoryAdjustment = require("../inventory/inventory_adjustment_model");
const inventoryService = require("../inventory/inventory_service");
const analyticsService = require("../analytics/admin_analytics_service");

const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
];
const PAYMENT_STATUSES = ["pending", "paid", "failed", "refunded"];
const CUSTOMER_MATCH = { role: "customer", deletedAt: null };
const RECENT_ORDER_LIMIT = 8;
const RECENT_CUSTOMER_LIMIT = 6;
const ACTIVITY_LIMIT = 12;

const dateRangeMatch = (range) => ({
  $gte: range.start,
  $lt: range.end,
});

const getUtcDashboardRanges = (now = new Date()) => {
  const timestamp = new Date(now);
  if (Number.isNaN(timestamp.getTime())) {
    throw new Error("Dashboard timestamp is invalid.");
  }
  const todayStart = new Date(
    Date.UTC(
      timestamp.getUTCFullYear(),
      timestamp.getUTCMonth(),
      timestamp.getUTCDate()
    )
  );
  const tomorrow = new Date(todayStart);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const monthStart = new Date(
    Date.UTC(timestamp.getUTCFullYear(), timestamp.getUTCMonth(), 1)
  );
  const recentActivityStart = new Date(todayStart);
  recentActivityStart.setUTCDate(recentActivityStart.getUTCDate() - 30);

  return {
    today: { start: todayStart, end: tomorrow },
    month: { start: monthStart, end: tomorrow },
    recentActivity: { start: recentActivityStart, end: tomorrow },
    timezone: "UTC",
  };
};

const getPaidMerchandiseSalesExpression = () =>
  analyticsService.buildNetMerchandiseExpression(
    { $ifNull: ["$subtotal", 0] },
    {
      $add: [
        { $ifNull: ["$discount", 0] },
        { $ifNull: ["$additionalDiscount", 0] },
      ],
    }
  );

const buildOrderStatusPipeline = () => [
  { $match: { orderStatus: { $in: ORDER_STATUSES } } },
  { $group: { _id: "$orderStatus", count: { $sum: 1 } } },
];

const buildPaymentStatusPipeline = () => [
  { $match: { paymentStatus: { $in: PAYMENT_STATUSES } } },
  { $group: { _id: "$paymentStatus", count: { $sum: 1 } } },
];

const buildAttentionMatch = () => ({
  $or: [
    {
      paymentStatus: { $in: ["pending", "failed"] },
      orderStatus: { $ne: "cancelled" },
    },
    {
      paymentStatus: "paid",
      orderStatus: { $in: ["pending", "confirmed"] },
    },
  ],
});

const buildPaidFinancialsPipeline = () => [
  { $match: { paymentStatus: "paid" } },
  {
    $group: {
      _id: null,
      paidOrders: { $sum: 1 },
      paidMerchandiseSales: {
        $sum: getPaidMerchandiseSalesExpression(),
      },
    },
  },
  { $project: { _id: 0 } },
];

const buildTodayActivityPipeline = (ranges) => [
  { $match: { createdAt: dateRangeMatch(ranges.month) } },
  {
    $facet: {
      monthRevenue: [
        { $match: { paymentStatus: "paid" } },
        {
          $group: {
            _id: null,
            paidMerchandiseSales: {
              $sum: getPaidMerchandiseSalesExpression(),
            },
          },
        },
        { $project: { _id: 0 } },
      ],
      today: [
        { $match: { createdAt: dateRangeMatch(ranges.today) } },
        {
          $group: {
            _id: null,
            ordersReceived: { $sum: 1 },
            paidOrders: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] },
            },
            pendingPaymentOrders: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "pending"] }, 1, 0],
              },
            },
            cancelledOrders: {
              $sum: { $cond: [{ $eq: ["$orderStatus", "cancelled"] }, 1, 0] },
            },
            revenue: {
              $sum: {
                $cond: [
                  { $eq: ["$paymentStatus", "paid"] },
                  getPaidMerchandiseSalesExpression(),
                  0,
                ],
              },
            },
          },
        },
        { $project: { _id: 0 } },
      ],
    },
  },
];

const buildCustomerOverviewPipeline = (today) => [
  { $match: CUSTOMER_MATCH },
  {
    $facet: {
      summary: [
        {
          $group: {
            _id: null,
            totalCustomers: { $sum: 1 },
            newCustomersToday: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $gte: ["$createdAt", today.start] },
                      { $lt: ["$createdAt", today.end] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
        { $project: { _id: 0 } },
      ],
      recent: [
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: RECENT_CUSTOMER_LIMIT },
        {
          $project: {
            _id: 1,
            fullName: 1,
            email: 1,
            profileImage: 1,
            createdAt: 1,
          },
        },
        {
          $lookup: {
            from: Order.collection.name,
            let: { customerId: "$_id" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$user", "$$customerId"] },
                },
              },
              { $count: "totalOrders" },
            ],
            as: "orderStatistics",
          },
        },
        {
          $project: {
            _id: 1,
            fullName: 1,
            email: 1,
            profileImage: 1,
            createdAt: 1,
            totalOrders: {
              $ifNull: [
                { $arrayElemAt: ["$orderStatistics.totalOrders", 0] },
                0,
              ],
            },
          },
        },
      ],
    },
  },
];

const buildProductOverviewPipeline = () => [
  {
    $addFields: {
      dashboardStock: {
        $cond: [
          "$hasVariants",
          {
            $reduce: {
              input: { $ifNull: ["$variants", []] },
              initialValue: 0,
              in: { $add: ["$$value", { $ifNull: ["$$this.stock", 0] }] },
            },
          },
          { $ifNull: ["$stock", 0] },
        ],
      },
    },
  },
  {
    $group: {
      _id: null,
      totalProducts: { $sum: 1 },
      activeProducts: {
        $sum: { $cond: [{ $eq: ["$isActive", true] }, 1, 0] },
      },
      inactiveProducts: {
        $sum: { $cond: [{ $eq: ["$isActive", false] }, 1, 0] },
      },
      outOfStockProducts: {
        $sum: {
          $cond: [
            {
              $and: [
                { $eq: ["$isActive", true] },
                { $ne: ["$trackInventory", false] },
                { $lte: ["$dashboardStock", 0] },
              ],
            },
            1,
            0,
          ],
        },
      },
    },
  },
  { $project: { _id: 0 } },
];

const getOrderOverview = async (ranges) => {
  const [
    totalOrders,
    orderStatusResult,
    paymentStatusResult,
    ordersRequiringAttention,
    financialResult,
    todayResult,
    recentOrders,
  ] = await Promise.all([
    Order.countDocuments({}),
    Order.aggregate(buildOrderStatusPipeline()).exec(),
    Order.aggregate(buildPaymentStatusPipeline()).exec(),
    Order.countDocuments(buildAttentionMatch()),
    Order.aggregate(buildPaidFinancialsPipeline()).exec(),
    Order.aggregate(buildTodayActivityPipeline(ranges)).allowDiskUse(true).exec(),
    Order.find({})
      .select("_id createdAt totalAmount paymentStatus orderStatus user")
      .populate("user", "fullName")
      .sort({ createdAt: -1, _id: -1 })
      .limit(RECENT_ORDER_LIMIT)
      .lean(),
  ]);
  const todayData = todayResult[0] || {};
  const financials = financialResult[0] || {
    paidOrders: 0,
    paidMerchandiseSales: 0,
  };
  const today = todayData.today?.[0] || {
    ordersReceived: 0,
    paidOrders: 0,
    pendingPaymentOrders: 0,
    cancelledOrders: 0,
    revenue: 0,
  };
  const orderStatusCounts = new Map(
    orderStatusResult.map(({ _id, count }) => [_id, count])
  );
  const paymentStatusCounts = new Map(
    paymentStatusResult.map(({ _id, count }) => [_id, count])
  );

  return {
    totalOrders,
    paidOrders: financials.paidOrders,
    paidMerchandiseSales: financials.paidMerchandiseSales,
    averageOrderValue: financials.paidOrders
      ? financials.paidMerchandiseSales / financials.paidOrders
      : 0,
    ordersRequiringAttention,
    statuses: ORDER_STATUSES.map((status) => ({
      status,
      count: orderStatusCounts.get(status) || 0,
    })),
    paymentStatuses: PAYMENT_STATUSES.map((status) => ({
      status,
      count: paymentStatusCounts.get(status) || 0,
    })),
    today: {
      ...today,
      monthRevenue: todayData.monthRevenue?.[0]?.paidMerchandiseSales || 0,
    },
    recentOrders: recentOrders.map((order) => ({
      _id: String(order._id),
      createdAt: order.createdAt,
      totalAmount: order.totalAmount,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      customerName: order.user?.fullName || "Unavailable customer",
    })),
  };
};

const getCustomerOverview = async (ranges) => {
  const [result = { summary: [], recent: [] }] = await User.aggregate(
    buildCustomerOverviewPipeline(ranges.today)
  ).allowDiskUse(true);
  return {
    totalCustomers: result.summary?.[0]?.totalCustomers || 0,
    newCustomersToday: result.summary?.[0]?.newCustomersToday || 0,
    recentCustomers: result.recent || [],
  };
};

const getProductOverview = async () => {
  const [summary = {}] = await Product.aggregate(
    buildProductOverviewPipeline()
  ).allowDiskUse(true);
  return {
    totalProducts: summary.totalProducts || 0,
    activeProducts: summary.activeProducts || 0,
    inactiveProducts: summary.inactiveProducts || 0,
    outOfStockProducts: summary.outOfStockProducts || 0,
  };
};

const getInventoryOverview = async (ranges) => {
  const [analytics, alerts, recentAdjustments] = await Promise.all([
    analyticsService.getInventorySummary({
      range: ranges.recentActivity,
    }),
    inventoryService.getDashboardInventoryAlerts(5),
    InventoryAdjustment.find({})
      .select(
        "_id productTitle productSku variantSku warehouseName previousQuantity newQuantity adjustmentType createdAt"
      )
      .sort({ createdAt: -1, _id: -1 })
      .limit(5)
      .lean(),
  ]);
  return {
    activeWarehouses: analytics.activeWarehouseCount,
    totalStockUnits: analytics.totalStockUnits,
    lowStockItems: alerts.lowStockCount,
    outOfStockItems: alerts.outOfStockCount,
    stockByWarehouse: analytics.stockByWarehouse,
    alerts,
    recentAdjustments,
  };
};

const getRecentActivity = async ({
  ranges,
  recentOrders,
  recentCustomers,
  recentAdjustments,
}) => {
  const recentWarehouses = await Warehouse.find({})
    .select("_id name createdAt")
    .sort({ createdAt: -1, _id: -1 })
    .limit(3)
    .lean();
  const activities = [
    ...recentOrders.map((order) => ({
      id: `order-${order._id}`,
      type: "order",
      title: "New order received",
      description: `${order.customerName} · Order #${order._id.slice(-8).toUpperCase()}`,
      createdAt: order.createdAt,
      href: `/admin/orders?orderId=${order._id}`,
    })),
    ...recentCustomers.map((customer) => ({
      id: `customer-${customer._id}`,
      type: "customer",
      title: "Customer registered",
      description: customer.fullName || customer.email,
      createdAt: customer.createdAt,
      href: "/admin/customers",
    })),
    ...recentAdjustments.map((adjustment) => ({
      id: `inventory-${adjustment._id}`,
      type: "inventory",
      title: "Inventory adjusted",
      description: `${adjustment.productTitle} · ${adjustment.warehouseName}`,
      createdAt: adjustment.createdAt,
      href: "/admin/inventory",
    })),
    ...recentWarehouses.map((warehouse) => ({
      id: `warehouse-${warehouse._id}`,
      type: "warehouse",
      title: "Warehouse created",
      description: warehouse.name,
      createdAt: warehouse.createdAt,
      href: "/admin/warehouses",
    })),
  ];

  return activities
    .filter(
      (activity) =>
        activity.createdAt &&
        new Date(activity.createdAt) >= ranges.recentActivity.start
    )
    .sort(
      (left, right) =>
        new Date(right.createdAt).getTime() -
          new Date(left.createdAt).getTime() ||
        right.id.localeCompare(left.id)
    )
    .slice(0, ACTIVITY_LIMIT);
};

const getDashboard = async (now = new Date()) => {
  const ranges = getUtcDashboardRanges(now);
  const [orders, customers, products, inventory] = await Promise.all([
    getOrderOverview(ranges),
    getCustomerOverview(ranges),
    getProductOverview(),
    getInventoryOverview(ranges),
  ]);
  const recentAdjustments = inventory.recentAdjustments.map((adjustment) => ({
    ...adjustment,
    _id: String(adjustment._id),
  }));
  const recentActivity = await getRecentActivity({
    ranges,
    recentOrders: orders.recentOrders,
    recentCustomers: customers.recentCustomers,
    recentAdjustments,
  });

  return {
    generatedAt: now,
    timezone: ranges.timezone,
    overview: {
      revenue: {
        total: orders.paidMerchandiseSales,
        today: orders.today.revenue,
        month: orders.today.monthRevenue,
      },
      orders: {
        total: orders.totalOrders,
        today: orders.today.ordersReceived,
        pending: orders.statuses.find(({ status }) => status === "pending")
          ?.count ?? 0,
        requiringAttention: orders.ordersRequiringAttention,
        paidToday: orders.today.paidOrders,
        pendingPaymentToday: orders.today.pendingPaymentOrders,
        cancelledToday: orders.today.cancelledOrders,
        statuses: orders.statuses,
        paymentStatuses: orders.paymentStatuses,
      },
      customers: {
        total: customers.totalCustomers,
        newToday: customers.newCustomersToday,
        recent: customers.recentCustomers,
      },
      products,
      averageOrderValue: orders.averageOrderValue,
    },
    inventory: {
      activeWarehouses: inventory.activeWarehouses,
      totalStockUnits: inventory.totalStockUnits,
      lowStockItems: inventory.lowStockItems,
      outOfStockItems: inventory.outOfStockItems,
      stockByWarehouse: inventory.stockByWarehouse,
      alerts: inventory.alerts,
      recentAdjustments,
    },
    recentOrders: orders.recentOrders,
    recentActivity,
  };
};

module.exports = {
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  getUtcDashboardRanges,
  getPaidMerchandiseSalesExpression,
  buildOrderStatusPipeline,
  buildPaymentStatusPipeline,
  buildAttentionMatch,
  buildPaidFinancialsPipeline,
  buildTodayActivityPipeline,
  buildCustomerOverviewPipeline,
  buildProductOverviewPipeline,
  getDashboard,
};
