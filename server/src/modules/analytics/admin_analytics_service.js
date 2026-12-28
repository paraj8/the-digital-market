const Order = require("../orders/order_model");
const Product = require("../products/products_model");
const User = require("../users/users_model");
const Category = require("../categories/categories_model");
const Warehouse = require("../warehouses/warehouse_model");
const Inventory = require("../inventory/inventory_model");
const InventoryAdjustment = require("../inventory/inventory_adjustment_model");
const Coupon = require("../coupons/coupon_model");
const { getPreviousRange } = require("./admin_analytics_validation");

const DAY_MS = 86400000;
const CUSTOMER_MATCH = { role: "customer", deletedAt: null };

const buildNetMerchandiseExpression = (
  subtotalExpression,
  discountExpression
) => ({
  $max: [
    0,
    {
      $subtract: [
        subtotalExpression,
        discountExpression,
      ],
    },
  ],
});

const compactObject = (value) =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined)
  );

const getOrderMatch = (filters, range, options = {}) => {
  const match = {
    createdAt: { $gte: range.start, $lt: range.end },
  };
  if (filters.orderStatus) match.orderStatus = filters.orderStatus;
  if (filters.paymentProvider) {
    match.paymentProvider = filters.paymentProvider;
  }
  if (options.paidOnly) match.paymentStatus = "paid";
  if (options.successfulOnly) {
    match.paymentStatus = { $in: ["paid", "refunded"] };
  }
  if (options.excludeCancelled) {
    match.orderStatus =
      filters.orderStatus && filters.orderStatus !== "cancelled"
        ? filters.orderStatus
        : { $ne: "cancelled" };
  }
  return match;
};

const buildScopedOrderPipeline = (
  filters,
  {
    range = filters.range,
    paidOnly = false,
    successfulOnly = false,
    excludeCancelled = false,
    userExpression = null,
  } = {}
) => {
  const pipeline = [{ $match: getOrderMatch(filters, range, {
    paidOnly,
    successfulOnly,
    excludeCancelled,
  }) }];
  const hasItemFilters = Boolean(
    filters.categoryId ||
      filters.productId ||
      filters.productSearchRegex ||
      filters.warehouseId
  );

  if (userExpression) {
    pipeline.push({ $match: { $expr: userExpression } });
  }

  if (hasItemFilters) {
    pipeline.push({ $unwind: "$items" });
    if (filters.productId) {
      pipeline.push({ $match: { "items.product": filters.productId } });
    }
    if (filters.productSearchRegex) {
      pipeline.push({
        $match: {
          $or: [
            { "items.title": filters.productSearchRegex },
            { "items.sku": filters.productSearchRegex },
          ],
        },
      });
    }
    if (filters.categoryId) {
      pipeline.push(
        {
          $lookup: {
            from: Product.collection.name,
            localField: "items.product",
            foreignField: "_id",
            as: "_analyticsProduct",
          },
        },
        { $unwind: "$_analyticsProduct" },
        { $match: { "_analyticsProduct.category": filters.categoryId } }
      );
    }
    if (filters.warehouseId) {
      pipeline.push(
        { $unwind: "$items.allocations" },
        {
          $match: {
            "items.allocations.warehouseId": filters.warehouseId,
          },
        }
      );
    }

    pipeline.push(
      {
        $addFields: {
          _analyticsQuantity: filters.warehouseId
            ? "$items.allocations.quantity"
            : "$items.quantity",
          _analyticsGross: filters.warehouseId
            ? {
                $multiply: [
                  { $ifNull: ["$items.price", 0] },
                  { $ifNull: ["$items.allocations.quantity", 0] },
                ],
              }
            : {
                $ifNull: [
                  "$items.subtotal",
                  {
                    $multiply: [
                      { $ifNull: ["$items.price", 0] },
                      { $ifNull: ["$items.quantity", 0] },
                    ],
                  },
                ],
              },
        },
      },
      {
        $addFields: {
          _analyticsDiscount: {
            $multiply: [
              "$_analyticsGross",
              {
                $min: [
                  1,
                  {
                    $divide: [
                      {
                        $add: [
                          { $ifNull: ["$discount", 0] },
                          { $ifNull: ["$additionalDiscount", 0] },
                        ],
                      },
                      { $max: [{ $ifNull: ["$subtotal", 0] }, 1] },
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
      {
        $group: {
          _id: "$_id",
          user: { $first: "$user" },
          createdAt: { $first: "$createdAt" },
          orderStatus: { $first: "$orderStatus" },
          paymentStatus: { $first: "$paymentStatus" },
          paymentProvider: { $first: "$paymentProvider" },
          coupon: { $first: "$coupon" },
          subtotal: { $first: "$subtotal" },
          discount: { $first: "$discount" },
          additionalDiscount: { $first: "$additionalDiscount" },
          shippingCharge: { $first: "$shippingCharge" },
          tax: { $first: "$tax" },
          totalAmount: { $first: "$totalAmount" },
          matchedSubtotal: { $sum: "$_analyticsGross" },
          matchedDiscount: { $sum: "$_analyticsDiscount" },
          matchedQuantity: { $sum: "$_analyticsQuantity" },
          matchedItemCount: { $sum: 1 },
        },
      }
    );
  } else {
    pipeline.push({
      $addFields: {
        matchedSubtotal: { $ifNull: ["$subtotal", 0] },
        matchedDiscount: {
          $add: [
            { $ifNull: ["$discount", 0] },
            { $ifNull: ["$additionalDiscount", 0] },
          ],
        },
        matchedQuantity: {
          $reduce: {
            input: { $ifNull: ["$items", []] },
            initialValue: 0,
            in: {
              $add: ["$$value", { $ifNull: ["$$this.quantity", 0] }],
            },
          },
        },
        matchedItemCount: {
          $size: { $ifNull: ["$items", []] },
        },
      },
    });
  }

  pipeline.push({
    $addFields: {
      matchedNet: buildNetMerchandiseExpression(
        "$matchedSubtotal",
        "$matchedDiscount"
      ),
    },
  });
  return pipeline;
};

const buildOrderFacetPipeline = (filters, range) => [
  ...buildScopedOrderPipeline(filters, { range }),
  {
    $facet: {
      summary: [
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            paidOrders: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] },
            },
            refundedOrders: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "refunded"] }, 1, 0],
              },
            },
            failedOrders: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "failed"] }, 1, 0] },
            },
            pendingPayments: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "pending"] }, 1, 0] },
            },
            cancelledOrders: {
              $sum: { $cond: [{ $eq: ["$orderStatus", "cancelled"] }, 1, 0] },
            },
            deliveredOrders: {
              $sum: { $cond: [{ $eq: ["$orderStatus", "delivered"] }, 1, 0] },
            },
            grossMerchandiseSales: {
              $sum: {
                $cond: [
                  { $in: ["$paymentStatus", ["paid", "refunded"]] },
                  "$matchedSubtotal",
                  0,
                ],
              },
            },
            recordedDiscounts: {
              $sum: {
                $cond: [
                  { $in: ["$paymentStatus", ["paid", "refunded"]] },
                  "$matchedDiscount",
                  0,
                ],
              },
            },
            paidMerchandiseSales: {
              $sum: {
                $cond: [
                  { $eq: ["$paymentStatus", "paid"] },
                  "$matchedNet",
                  0,
                ],
              },
            },
            paidTransactionVolume: {
              $sum: {
                $cond: [
                  { $eq: ["$paymentStatus", "paid"] },
                  { $ifNull: ["$totalAmount", 0] },
                  0,
                ],
              },
            },
            unitsSold: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ["$paymentStatus", "paid"] },
                      { $ne: ["$orderStatus", "cancelled"] },
                    ],
                  },
                  "$matchedQuantity",
                  0,
                ],
              },
            },
            paidBuyers: {
              $addToSet: {
                $cond: [
                  { $eq: ["$paymentStatus", "paid"] },
                  "$user",
                  null,
                ],
              },
            },
          },
        },
        {
          $project: {
            _id: 0,
            totalOrders: 1,
            paidOrders: 1,
            refundedOrders: 1,
            failedOrders: 1,
            pendingPayments: 1,
            cancelledOrders: 1,
            deliveredOrders: 1,
            grossMerchandiseSales: 1,
            recordedDiscounts: 1,
            paidMerchandiseSales: 1,
            paidTransactionVolume: 1,
            unitsSold: 1,
            paidBuyerCount: {
              $size: {
                $filter: {
                  input: "$paidBuyers",
                  as: "buyer",
                  cond: { $ne: ["$$buyer", null] },
                },
              },
            },
          },
        },
      ],
      orderStatuses: [
        { $group: { _id: "$orderStatus", count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ],
      paymentStatuses: [
        { $group: { _id: "$paymentStatus", count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ],
      providers: [
        {
          $group: {
            _id: { $ifNull: ["$paymentProvider", "Unknown"] },
            orderCount: { $sum: 1 },
            paidOrders: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] },
            },
            refundedOrders: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "refunded"] }, 1, 0],
              },
            },
            failedOrders: {
              $sum: { $cond: [{ $eq: ["$paymentStatus", "failed"] }, 1, 0] },
            },
            paidVolume: {
              $sum: {
                $cond: [
                  { $eq: ["$paymentStatus", "paid"] },
                  { $ifNull: ["$totalAmount", 0] },
                  0,
                ],
              },
            },
          },
        },
        { $sort: { paidVolume: -1, _id: 1 } },
      ],
    },
  },
];

const getOrderSummary = async (filters, range) => {
  const result = await Order.aggregate(
    buildOrderFacetPipeline(filters, range)
  )
    .allowDiskUse(true)
    .exec();
  const facets = result[0] || {};
  const summary = facets.summary?.[0] || {
    totalOrders: 0,
    paidOrders: 0,
    refundedOrders: 0,
    failedOrders: 0,
    pendingPayments: 0,
    cancelledOrders: 0,
    deliveredOrders: 0,
    grossMerchandiseSales: 0,
    recordedDiscounts: 0,
    paidMerchandiseSales: 0,
    paidTransactionVolume: 0,
    unitsSold: 0,
    paidBuyerCount: 0,
  };
  return {
    ...summary,
    averageOrderValue: summary.paidOrders
      ? summary.paidMerchandiseSales / summary.paidOrders
      : 0,
    orderStatuses: facets.orderStatuses || [],
    paymentStatuses: facets.paymentStatuses || [],
    providers: facets.providers || [],
  };
};

const resolveGranularity = (filters) => {
  if (filters.granularity !== "auto") return filters.granularity;
  if (filters.range.days <= 45) return "day";
  if (filters.range.days <= 180) return "week";
  if (filters.range.days <= 366) return "month";
  return "year";
};

const bucketKey = (date, granularity) => {
  const utcDate = new Date(date);
  if (granularity === "year") {
    return String(utcDate.getUTCFullYear());
  }
  if (granularity === "month") {
    return utcDate.toISOString().slice(0, 7);
  }
  if (granularity === "week") {
    const weekday = utcDate.getUTCDay() || 7;
    utcDate.setUTCDate(utcDate.getUTCDate() - weekday + 1);
  }
  return utcDate.toISOString().slice(0, 10);
};

const bucketLabel = (key, granularity, index) => {
  if (granularity === "year") return key;
  const date = new Date(`${key.length === 7 ? `${key}-01` : key}T00:00:00.000Z`);
  if (granularity === "week") return `Week ${index + 1}`;
  if (granularity === "month") {
    return new Intl.DateTimeFormat("en-IN", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
  }
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(date);
};

const buildBuckets = (range, granularity, dailyRows) => {
  const keys = [];
  const grouped = new Map();
  for (const row of dailyRows) {
    const key = bucketKey(new Date(`${row._id}T00:00:00.000Z`), granularity);
    const bucket = grouped.get(key) || {
      grossSales: 0,
      discounts: 0,
      paidMerchandiseSales: 0,
      paidOrders: 0,
      unitsSold: 0,
    };
    bucket.grossSales += row.grossSales;
    bucket.discounts += row.discounts;
    bucket.paidMerchandiseSales += row.paidMerchandiseSales;
    bucket.paidOrders += row.paidOrders;
    bucket.unitsSold += row.unitsSold;
    grouped.set(key, bucket);
  }
  for (let cursor = new Date(range.start); cursor < range.end; ) {
    const key = bucketKey(cursor, granularity);
    if (keys[keys.length - 1] !== key) keys.push(key);
    cursor = new Date(cursor.getTime() + DAY_MS);
  }

  return keys.map((key, index) => {
    return {
      key,
      label: bucketLabel(key, granularity, index),
      ...(grouped.get(key) || {
        grossSales: 0,
        discounts: 0,
        paidMerchandiseSales: 0,
        paidOrders: 0,
        unitsSold: 0,
      }),
    };
  });
};

const buildCountBuckets = (range, granularity, dailyRows) => {
  const keys = [];
  const grouped = new Map();
  for (const row of dailyRows) {
    const key = bucketKey(new Date(`${row._id}T00:00:00.000Z`), granularity);
    grouped.set(key, (grouped.get(key) || 0) + row.count);
  }
  for (let cursor = new Date(range.start); cursor < range.end; ) {
    const key = bucketKey(cursor, granularity);
    if (keys[keys.length - 1] !== key) keys.push(key);
    cursor = new Date(cursor.getTime() + DAY_MS);
  }
  return keys.map((key, index) => ({
    key,
    label: bucketLabel(key, granularity, index),
    count: grouped.get(key) || 0,
  }));
};

const getDailyTrend = async (filters, range) =>
  Order.aggregate([
    ...buildScopedOrderPipeline(filters, {
      range,
      paidOnly: true,
    }),
    {
      $group: {
        _id: {
          $dateToString: {
            format: "%Y-%m-%d",
            date: "$createdAt",
            timezone: "UTC",
          },
        },
        grossSales: { $sum: "$matchedSubtotal" },
        discounts: { $sum: "$matchedDiscount" },
        paidMerchandiseSales: { $sum: "$matchedNet" },
        paidOrders: { $sum: 1 },
        unitsSold: {
          $sum: {
            $cond: [
              { $ne: ["$orderStatus", "cancelled"] },
              "$matchedQuantity",
              0,
            ],
          },
        },
      },
    },
    { $sort: { _id: 1 } },
  ])
    .allowDiskUse(true)
    .exec();

const getRevenueTrend = async (filters) => {
  const granularity = resolveGranularity(filters);
  const previousRange = filters.compare
    ? getPreviousRange(filters.range)
    : null;
  const [currentRows, previousRows] = await Promise.all([
    getDailyTrend(filters, filters.range),
    previousRange
      ? getDailyTrend(filters, previousRange)
      : Promise.resolve([]),
  ]);
  const current = buildBuckets(filters.range, granularity, currentRows);
  const previous = previousRange
    ? buildBuckets(previousRange, granularity, previousRows)
    : [];
  const length = Math.max(current.length, previous.length);
  const trend = Array.from({ length }, (_, index) => ({
    label: current[index]?.label || `Period ${index + 1}`,
    current: current[index] || null,
    previous: previous[index] || null,
  }));
  return {
    granularity,
    current,
    previous,
    comparison: trend,
  };
};

const buildProductRowsPipeline = (filters) => {
  const productMatch = {};
  if (filters.categoryId) productMatch.category = filters.categoryId;
  if (filters.productId) productMatch._id = filters.productId;
  if (filters.productSearchRegex) {
    productMatch.$or = [
      { title: filters.productSearchRegex },
      { sku: filters.productSearchRegex },
      { brand: filters.productSearchRegex },
    ];
  }

  const orderMatch = getOrderMatch(filters, filters.range, {
    paidOnly: true,
    excludeCancelled: true,
  });
  const lookupPipeline = [
    { $match: orderMatch },
    { $unwind: "$items" },
    { $match: { $expr: { $eq: ["$items.product", "$$productId"] } } },
  ];
  if (filters.warehouseId) {
    lookupPipeline.push(
      { $unwind: "$items.allocations" },
      {
        $match: {
          "items.allocations.warehouseId": filters.warehouseId,
        },
      }
    );
  }
  lookupPipeline.push(
    {
      $addFields: {
        _analyticsQuantity: filters.warehouseId
          ? "$items.allocations.quantity"
          : "$items.quantity",
        _analyticsGross: filters.warehouseId
          ? {
              $multiply: [
                { $ifNull: ["$items.price", 0] },
                { $ifNull: ["$items.allocations.quantity", 0] },
              ],
            }
          : {
              $ifNull: [
                "$items.subtotal",
                {
                  $multiply: [
                    { $ifNull: ["$items.price", 0] },
                    { $ifNull: ["$items.quantity", 0] },
                  ],
                },
              ],
            },
      },
    },
    {
      $addFields: {
        _analyticsDiscount: {
          $multiply: [
            "$_analyticsGross",
            {
              $min: [
                1,
                {
                  $divide: [
                    {
                      $add: [
                        { $ifNull: ["$discount", 0] },
                        { $ifNull: ["$additionalDiscount", 0] },
                      ],
                    },
                    { $max: [{ $ifNull: ["$subtotal", 0] }, 1] },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
    {
      $group: {
        _id: "$items.variantId",
        variantSku: { $first: "$items.sku" },
        attributes: { $first: "$items.attributes" },
        unitsSold: { $sum: "$_analyticsQuantity" },
        grossSales: { $sum: "$_analyticsGross" },
        discounts: { $sum: "$_analyticsDiscount" },
        netSales: {
          $sum: {
            $max: [
              0,
              { $subtract: ["$_analyticsGross", "$_analyticsDiscount"] },
            ],
          },
        },
        orderIds: { $addToSet: "$_id" },
        hasSales: { $first: true },
      },
    }
  );

  return [
    { $match: productMatch },
    {
      $lookup: {
        from: Category.collection.name,
        localField: "category",
        foreignField: "_id",
        as: "_analyticsCategory",
      },
    },
    {
      $lookup: {
        from: Order.collection.name,
        localField: "_id",
        foreignField: "items.product",
        let: { productId: "$_id" },
        pipeline: lookupPipeline,
        as: "_analyticsSales",
      },
    },
    {
      $unwind: {
        path: "$_analyticsSales",
        preserveNullAndEmptyArrays: true,
      },
    },
    {
      $group: {
        _id: "$_id",
        title: { $first: "$title" },
        sku: { $first: "$sku" },
        isActive: { $first: "$isActive" },
        image: { $first: { $arrayElemAt: ["$images.url", 0] } },
        categoryId: { $first: "$category" },
        categoryName: {
          $first: {
            $ifNull: [
              { $arrayElemAt: ["$_analyticsCategory.name", 0] },
              "Uncategorized",
            ],
          },
        },
        unitsSold: {
          $sum: { $ifNull: ["$_analyticsSales.unitsSold", 0] },
        },
        grossSales: {
          $sum: { $ifNull: ["$_analyticsSales.grossSales", 0] },
        },
        discounts: {
          $sum: { $ifNull: ["$_analyticsSales.discounts", 0] },
        },
        netSales: { $sum: { $ifNull: ["$_analyticsSales.netSales", 0] } },
        orderSets: {
          $push: { $ifNull: ["$_analyticsSales.orderIds", []] },
        },
        variantSales: {
          $push: {
            variantId: "$_analyticsSales._id",
            sku: "$_analyticsSales.variantSku",
            attributes: "$_analyticsSales.attributes",
            unitsSold: "$_analyticsSales.unitsSold",
            netSales: "$_analyticsSales.netSales",
            hasSales: { $ifNull: ["$_analyticsSales.hasSales", false] },
          },
        },
      },
    },
    {
      $addFields: {
        orderIds: {
          $reduce: {
            input: "$orderSets",
            initialValue: [],
            in: { $setUnion: ["$$value", "$$this"] },
          },
        },
      },
    },
    {
      $addFields: {
        orderCount: { $size: "$orderIds" },
      },
    },
    {
      $project: {
        _id: 1,
        title: 1,
        sku: 1,
        isActive: 1,
        image: 1,
        categoryId: 1,
        categoryName: 1,
        unitsSold: 1,
        grossSales: 1,
        discounts: 1,
        netSales: 1,
        orderCount: 1,
        variantSales: {
          $filter: {
            input: "$variantSales",
            as: "variant",
            cond: { $eq: ["$$variant.hasSales", true] },
          },
        },
      },
    },
  ];
};

const productSort = (sort) => {
  if (sort === "unitsAsc") return { unitsSold: 1, title: 1 };
  if (sort === "nameAsc") return { title: 1, _id: 1 };
  if (sort === "unitsDesc") return { unitsSold: -1, title: 1 };
  return { netSales: -1, title: 1 };
};

const getProductReport = async (filters) => {
  const offset = (filters.page - 1) * filters.limit;
  const [result] = await Product.aggregate([
    ...buildProductRowsPipeline(filters),
    {
      $facet: {
        data: [
          { $sort: productSort(filters.productSort) },
          { $skip: offset },
          { $limit: filters.limit },
        ],
        pagination: [{ $count: "total" }],
      },
    },
  ])
    .allowDiskUse(true)
    .exec();
  const total = result?.pagination?.[0]?.total || 0;
  return {
    data: result?.data || [],
    pagination: {
      total,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
};

const getProductHighlights = async (filters) => {
  const [result] = await Product.aggregate([
    ...buildProductRowsPipeline(filters),
    {
      $facet: {
        topProducts: [
          { $sort: { netSales: -1, title: 1 } },
          { $limit: 5 },
        ],
        lowProducts: [
          { $match: { unitsSold: { $gte: 0 } } },
          { $sort: { unitsSold: 1, title: 1 } },
          { $limit: 5 },
        ],
        noSales: [
          { $match: { unitsSold: 0 } },
          { $count: "count" },
        ],
      },
    },
  ])
    .allowDiskUse(true)
    .exec();
  return {
    topProducts: result?.topProducts || [],
    lowProducts: result?.lowProducts || [],
    noSalesCount: result?.noSales?.[0]?.count || 0,
  };
};

const buildCategoryRowsPipeline = (filters) => {
  const orderMatch = getOrderMatch(filters, filters.range, {
    paidOnly: true,
    excludeCancelled: true,
  });
  const pipeline = [
    { $match: orderMatch },
    { $unwind: "$items" },
  ];
  if (filters.productId) {
    pipeline.push({ $match: { "items.product": filters.productId } });
  }
  if (filters.productSearchRegex) {
    pipeline.push({
      $match: {
        $or: [
          { "items.title": filters.productSearchRegex },
          { "items.sku": filters.productSearchRegex },
        ],
      },
    });
  }
  pipeline.push(
    {
      $lookup: {
        from: Product.collection.name,
        localField: "items.product",
        foreignField: "_id",
        as: "_analyticsProduct",
      },
    },
    { $unwind: "$_analyticsProduct" }
  );
  if (filters.categoryId) {
    pipeline.push({
      $match: { "_analyticsProduct.category": filters.categoryId },
    });
  }
  if (filters.warehouseId) {
    pipeline.push(
      { $unwind: "$items.allocations" },
      {
        $match: {
          "items.allocations.warehouseId": filters.warehouseId,
        },
      }
    );
  }
  pipeline.push(
    {
      $addFields: {
        _analyticsGross: filters.warehouseId
          ? {
              $multiply: [
                { $ifNull: ["$items.price", 0] },
                { $ifNull: ["$items.allocations.quantity", 0] },
              ],
            }
          : { $ifNull: ["$items.subtotal", 0] },
        _analyticsQuantity: filters.warehouseId
          ? "$items.allocations.quantity"
          : "$items.quantity",
      },
    },
    {
      $addFields: {
        _analyticsDiscount: {
          $multiply: [
            "$_analyticsGross",
            {
              $min: [
                1,
                {
                  $divide: [
                    {
                      $add: [
                        { $ifNull: ["$discount", 0] },
                        { $ifNull: ["$additionalDiscount", 0] },
                      ],
                    },
                    { $max: [{ $ifNull: ["$subtotal", 0] }, 1] },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
    {
      $group: {
        _id: "$_analyticsProduct.category",
        grossSales: { $sum: "$_analyticsGross" },
        discounts: { $sum: "$_analyticsDiscount" },
        netSales: {
          $sum: {
            $max: [
              0,
              { $subtract: ["$_analyticsGross", "$_analyticsDiscount"] },
            ],
          },
        },
        unitsSold: { $sum: "$_analyticsQuantity" },
        orderIds: { $addToSet: "$_id" },
      },
    },
    {
      $lookup: {
        from: Category.collection.name,
        localField: "_id",
        foreignField: "_id",
        as: "_analyticsCategory",
      },
    },
    {
      $project: {
        _id: 1,
        name: {
          $ifNull: [
            { $arrayElemAt: ["$_analyticsCategory.name", 0] },
            "Uncategorized",
          ],
        },
        grossSales: 1,
        discounts: 1,
        netSales: 1,
        unitsSold: 1,
        orderCount: { $size: "$orderIds" },
      },
    },
    { $sort: { netSales: -1, name: 1 } }
  );
  return pipeline;
};

const getCategoryReport = async (filters) => {
  const rows = await Order.aggregate(buildCategoryRowsPipeline(filters))
    .allowDiskUse(true)
    .exec();
  const totalNetSales = rows.reduce((total, row) => total + row.netSales, 0);
  return rows.map((row) => ({
    ...row,
    contributionPercent: totalNetSales
      ? (row.netSales / totalNetSales) * 100
      : 0,
  }));
};

const getCouponAnalyticsPipeline = (filters) => [
  ...buildScopedOrderPipeline(filters, {
    paidOnly: true,
    excludeCancelled: true,
  }),
  { $match: { coupon: { $ne: null } } },
  {
    $group: {
      _id: "$coupon",
      paidUses: { $sum: 1 },
      recordedCouponDiscounts: { $sum: { $ifNull: ["$discount", 0] } },
      paidTransactionVolume: { $sum: { $ifNull: ["$totalAmount", 0] } },
      customers: { $addToSet: "$user" },
    },
  },
  {
    $lookup: {
      from: Coupon.collection.name,
      localField: "_id",
      foreignField: "_id",
      as: "_analyticsCoupon",
    },
  },
  {
    $project: {
      _id: 1,
      code: {
        $ifNull: [
          { $arrayElemAt: ["$_analyticsCoupon.code", 0] },
          "Coupon unavailable",
        ],
      },
      paidUses: 1,
      recordedCouponDiscounts: 1,
      paidTransactionVolume: 1,
      customerCount: { $size: "$customers" },
    },
  },
  { $sort: { paidUses: -1, recordedCouponDiscounts: -1, code: 1 } },
];

const getCouponAnalytics = async (filters) =>
  Order.aggregate(getCouponAnalyticsPipeline(filters))
    .allowDiskUse(true)
    .exec();

const getCustomerReportPipeline = (filters) => {
  const userMatch = { ...CUSTOMER_MATCH };
  if (filters.customerStatus === "active") {
    userMatch.isBlocked = { $ne: true };
  }
  if (filters.customerStatus === "blocked") userMatch.isBlocked = true;
  if (filters.customerSearchRegex) {
    userMatch.$or = [
      { fullName: filters.customerSearchRegex },
      { email: filters.customerSearchRegex },
      { phone: filters.customerSearchRegex },
    ];
  }

  const orderPipeline = buildScopedOrderPipeline(filters, {
    paidOnly: true,
    userExpression: { $eq: ["$user", "$$customerId"] },
  });
  orderPipeline.push(
    { $sort: { createdAt: -1 } },
    {
      $project: {
        createdAt: 1,
        totalAmount: 1,
        orderStatus: 1,
        paymentStatus: 1,
        matchedNet: 1,
        matchedQuantity: 1,
      },
    }
  );

  const orderSort = {
    newest: { createdAt: -1, _id: -1 },
    oldest: { createdAt: 1, _id: 1 },
    nameAsc: { fullName: 1, _id: 1 },
    nameDesc: { fullName: -1, _id: 1 },
    highestSpend: { periodSpend: -1, fullName: 1 },
    mostOrders: { periodOrderCount: -1, fullName: 1 },
  }[filters.customerSort];

  const pipeline = [
    { $match: userMatch },
    {
      $lookup: {
        from: Order.collection.name,
        let: { customerId: "$_id" },
        pipeline: orderPipeline,
        as: "_analyticsOrders",
      },
    },
    {
      $addFields: {
        periodOrderCount: { $size: "$_analyticsOrders" },
        periodSpend: {
          $sum: "$_analyticsOrders.totalAmount",
        },
        lastOrderAt: {
          $arrayElemAt: ["$_analyticsOrders.createdAt", 0],
        },
      },
    },
  ];

  if (filters.orderPresence === "withOrders") {
    pipeline.push({ $match: { periodOrderCount: { $gt: 0 } } });
  } else if (filters.orderPresence === "withoutOrders") {
    pipeline.push({ $match: { periodOrderCount: 0 } });
  }
  return { pipeline, orderSort };
};

const getCustomerReport = async (filters) => {
  const { pipeline, orderSort } = getCustomerReportPipeline(filters);
  const projection = {
    _id: 1,
    fullName: 1,
    email: 1,
    phone: 1,
    profileImage: 1,
    createdAt: 1,
    isBlocked: 1,
    periodOrderCount: 1,
    periodSpend: 1,
    lastOrderAt: 1,
  };
  const lookupIndex = pipeline.findIndex((stage) => stage.$lookup);
  const sortCanUseUserFields = [
    "newest",
    "oldest",
    "nameAsc",
    "nameDesc",
  ].includes(filters.customerSort);
  const canLookupAfterPage =
    sortCanUseUserFields && filters.orderPresence === "all";
  const reportPipeline = canLookupAfterPage
    ? [
        ...pipeline.slice(0, lookupIndex),
        {
          $facet: {
            data: [
              { $sort: orderSort },
              { $skip: (filters.page - 1) * filters.limit },
              { $limit: filters.limit },
              ...pipeline.slice(lookupIndex),
              { $project: projection },
            ],
            pagination: [{ $count: "total" }],
          },
        },
      ]
    : [
        ...pipeline,
        {
          $facet: {
            data: [
              { $sort: orderSort },
              { $skip: (filters.page - 1) * filters.limit },
              { $limit: filters.limit },
              { $project: projection },
            ],
            pagination: [{ $count: "total" }],
          },
        },
      ];
  const [result] = await User.aggregate([
    ...reportPipeline,
  ])
    .allowDiskUse(true)
    .exec();
  const total = result?.pagination?.[0]?.total || 0;
  return {
    data: result?.data || [],
    pagination: {
      total,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
};

const getTopCustomers = async (filters) => {
  const userMatch = {
    "_analyticsCustomer.role": "customer",
    "_analyticsCustomer.deletedAt": null,
  };
  if (filters.customerStatus === "active") {
    userMatch["_analyticsCustomer.isBlocked"] = { $ne: true };
  } else if (filters.customerStatus === "blocked") {
    userMatch["_analyticsCustomer.isBlocked"] = true;
  }
  if (filters.customerSearchRegex) {
    userMatch.$or = [
      { "_analyticsCustomer.fullName": filters.customerSearchRegex },
      { "_analyticsCustomer.email": filters.customerSearchRegex },
      { "_analyticsCustomer.phone": filters.customerSearchRegex },
    ];
  }
  return Order.aggregate([
    ...buildScopedOrderPipeline(filters, { paidOnly: true }),
    {
      $group: {
        _id: "$user",
        periodOrderCount: { $sum: 1 },
        periodSpend: { $sum: "$totalAmount" },
        lastOrderAt: { $max: "$createdAt" },
      },
    },
    {
      $lookup: {
        from: User.collection.name,
        localField: "_id",
        foreignField: "_id",
        as: "_analyticsCustomer",
      },
    },
    { $unwind: "$_analyticsCustomer" },
    { $match: userMatch },
    { $sort: { periodSpend: -1, _id: 1 } },
    { $limit: 5 },
    {
      $project: {
        _id: "$_analyticsCustomer._id",
        fullName: "$_analyticsCustomer.fullName",
        email: "$_analyticsCustomer.email",
        phone: "$_analyticsCustomer.phone",
        profileImage: "$_analyticsCustomer.profileImage",
        createdAt: "$_analyticsCustomer.createdAt",
        isBlocked: "$_analyticsCustomer.isBlocked",
        periodOrderCount: 1,
        periodSpend: 1,
        lastOrderAt: 1,
      },
    },
  ])
    .allowDiskUse(true)
    .exec();
};

const getCustomerAnalytics = async (filters) => {
  const [
    customerCounts,
    registrations,
    buyersResult,
    lifetimeResult,
    topCustomers,
  ] =
    await Promise.all([
      User.aggregate([
        { $match: CUSTOMER_MATCH },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            blocked: {
              $sum: { $cond: ["$isBlocked", 1, 0] },
            },
            active: {
              $sum: { $cond: [{ $ne: ["$isBlocked", true] }, 1, 0] },
            },
            newCustomers: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $gte: ["$createdAt", filters.range.start] },
                      { $lt: ["$createdAt", filters.range.end] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]).exec(),
      User.aggregate([
        {
          $match: {
            ...CUSTOMER_MATCH,
            createdAt: {
              $gte: filters.range.start,
              $lt: filters.range.end,
            },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$createdAt",
                timezone: "UTC",
              },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]).exec(),
      Order.aggregate([
        ...buildScopedOrderPipeline(filters, { paidOnly: true }),
        {
          $group: {
            _id: "$user",
            orderCount: { $sum: 1 },
          },
        },
        {
          $lookup: {
            from: User.collection.name,
            localField: "_id",
            foreignField: "_id",
            as: "_analyticsCustomer",
          },
        },
        { $unwind: "$_analyticsCustomer" },
        {
          $match: {
            "_analyticsCustomer.role": "customer",
            "_analyticsCustomer.deletedAt": null,
          },
        },
        {
          $group: {
            _id: null,
            buyers: { $sum: 1 },
            repeatBuyers: {
              $sum: { $cond: [{ $gt: ["$orderCount", 1] }, 1, 0] },
            },
          },
        },
      ])
        .allowDiskUse(true)
        .exec(),
      Order.aggregate([
        { $match: { paymentStatus: "paid" } },
        {
          $group: {
            _id: "$user",
            paidOrderCount: { $sum: 1 },
            paidOrderTotal: { $sum: "$totalAmount" },
          },
        },
        {
          $lookup: {
            from: User.collection.name,
            localField: "_id",
            foreignField: "_id",
            as: "_analyticsCustomer",
          },
        },
        { $unwind: "$_analyticsCustomer" },
        {
          $match: {
            "_analyticsCustomer.role": "customer",
            "_analyticsCustomer.deletedAt": null,
          },
        },
        {
          $group: {
            _id: null,
            lifetimeBuyers: { $sum: 1 },
            totalLifetimePaidAmount: { $sum: "$paidOrderTotal" },
          },
        },
        {
          $project: {
            _id: 0,
            lifetimeBuyers: 1,
            totalLifetimePaidAmount: 1,
            averageLifetimeValue: {
              $cond: [
                { $gt: ["$lifetimeBuyers", 0] },
                {
                  $divide: [
                    "$totalLifetimePaidAmount",
                    "$lifetimeBuyers",
                  ],
                },
                0,
              ],
            },
          },
        },
      ])
        .allowDiskUse(true)
        .exec(),
      getTopCustomers(filters),
    ]);

  const counts = customerCounts[0] || {
    total: 0,
    active: 0,
    blocked: 0,
    newCustomers: 0,
  };
  const buyers = buyersResult[0] || { buyers: 0, repeatBuyers: 0 };
  const lifetime = lifetimeResult[0] || {
    lifetimeBuyers: 0,
    totalLifetimePaidAmount: 0,
    averageLifetimeValue: 0,
  };
  return {
    ...counts,
    buyers: buyers.buyers,
    repeatBuyers: buyers.repeatBuyers,
    lifetimeBuyers: lifetime.lifetimeBuyers,
    totalLifetimePaidAmount: lifetime.totalLifetimePaidAmount,
    averageLifetimeValue: lifetime.averageLifetimeValue,
    repeatPurchaseRate: buyers.buyers
      ? (buyers.repeatBuyers / buyers.buyers) * 100
      : 0,
    registrations: buildCountBuckets(
      filters.range,
      resolveGranularity(filters),
      registrations
    ).map((entry) => ({
      date: entry.key,
      label: entry.label,
      count: entry.count,
    })),
    topCustomers,
  };
};

const stockItemsProjection = {
  $cond: [
    { $eq: ["$hasVariants", true] },
    {
      $map: {
        input: { $ifNull: ["$variants", []] },
        as: "variant",
        in: {
          sku: "$$variant.sku",
          attributes: "$$variant.attributes",
          stock: { $ifNull: ["$$variant.stock", 0] },
          costPrice: { $ifNull: ["$$variant.costPrice", 0] },
          currentPrice: {
            $cond: [
              { $gt: [{ $ifNull: ["$$variant.salePrice", 0] }, 0] },
              "$$variant.salePrice",
              { $ifNull: ["$$variant.price", 0] },
            ],
          },
          lowStockThreshold: { $ifNull: ["$lowStockThreshold", 0] },
        },
      },
    },
    [
      {
        sku: "$sku",
        attributes: null,
        stock: { $ifNull: ["$stock", 0] },
        costPrice: { $ifNull: ["$costPrice", 0] },
        currentPrice: {
          $cond: [
            { $gt: [{ $ifNull: ["$salePrice", 0] }, 0] },
            "$salePrice",
            { $ifNull: ["$price", 0] },
          ],
        },
        lowStockThreshold: { $ifNull: ["$lowStockThreshold", 0] },
      },
    ],
  ],
};

const getProductStockSummary = async (filters) => {
  const match = {};
  if (filters.categoryId) match.category = filters.categoryId;
  if (filters.productId) match._id = filters.productId;
  if (filters.productSearchRegex) {
    match.$or = [
      { title: filters.productSearchRegex },
      { sku: filters.productSearchRegex },
      { brand: filters.productSearchRegex },
    ];
  }
  const [summary] = await Product.aggregate([
    { $match: match },
    { $project: { hasVariants: 1, variants: 1, stock: 1, costPrice: 1, price: 1, salePrice: 1, lowStockThreshold: 1 } },
    { $project: { stockItems: stockItemsProjection } },
    { $unwind: "$stockItems" },
    {
      $group: {
        _id: null,
        totalStockUnits: { $sum: "$stockItems.stock" },
        stockItemCount: { $sum: 1 },
        lowStockItems: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $gt: ["$stockItems.stock", 0] },
                  {
                    $lte: [
                      "$stockItems.stock",
                      "$stockItems.lowStockThreshold",
                    ],
                  },
                ],
              },
              1,
              0,
            ],
          },
        },
        outOfStockItems: {
          $sum: { $cond: [{ $eq: ["$stockItems.stock", 0] }, 1, 0] },
        },
        currentSellingValue: {
          $sum: {
            $multiply: [
              "$stockItems.stock",
              "$stockItems.currentPrice",
            ],
          },
        },
        recordedCostValue: {
          $sum: {
            $cond: [
              { $gt: ["$stockItems.costPrice", 0] },
              {
                $multiply: [
                  "$stockItems.stock",
                  "$stockItems.costPrice",
                ],
              },
              0,
            ],
          },
        },
        costCoveredUnits: {
          $sum: {
            $cond: [
              { $gt: ["$stockItems.costPrice", 0] },
              "$stockItems.stock",
              0,
            ],
          },
        },
      },
    },
  ])
    .allowDiskUse(true)
    .exec();
  return summary || {
    totalStockUnits: 0,
    onHandStockUnits: 0,
    reservedStockUnits: 0,
    availableStockUnits: 0,
    stockItemCount: 0,
    lowStockItems: 0,
    outOfStockItems: 0,
    currentSellingValue: 0,
    recordedCostValue: 0,
    costCoveredUnits: 0,
  };
};

  const getWarehouseProductStockSummary = async (filters) => {
    const productStages = [];
    if (filters.categoryId) {
      productStages.push({
        $match: { "_analyticsProduct.category": filters.categoryId },
      });
    }
    if (filters.productId) {
      productStages.push({ $match: { product: filters.productId } });
    }
    if (filters.productSearchRegex) {
      productStages.push({
        $match: {
          $or: [
            { "_analyticsProduct.title": filters.productSearchRegex },
            { "_analyticsProduct.sku": filters.productSearchRegex },
            { "_analyticsProduct.brand": filters.productSearchRegex },
          ],
        },
      });
    }
    const [summary] = await Inventory.aggregate([
      {
        $match: {
          isActive: true,
          warehouse: filters.warehouseId,
        },
      },
      {
        $lookup: {
          from: Warehouse.collection.name,
          localField: "warehouse",
          foreignField: "_id",
          as: "_analyticsWarehouse",
        },
      },
      { $unwind: "$_analyticsWarehouse" },
      { $match: { "_analyticsWarehouse.isActive": true } },
      {
        $lookup: {
          from: Product.collection.name,
          localField: "product",
          foreignField: "_id",
          as: "_analyticsProduct",
        },
      },
      { $unwind: "$_analyticsProduct" },
      ...productStages,
      {
        $addFields: {
          _variant: {
            $first: {
              $filter: {
                input: { $ifNull: ["$_analyticsProduct.variants", []] },
                as: "variant",
                cond: { $eq: ["$$variant._id", "$variantId"] },
              },
            },
          },
        },
      },
      {
        $group: {
          _id: { product: "$product", variantId: "$variantId" },
          quantity: { $sum: "$quantity" },
          reservedQuantity: {
            $sum: { $ifNull: ["$reservedQuantity", 0] },
          },
          availableQuantity: {
            $sum: {
              $max: [
                0,
                {
                  $subtract: [
                    "$quantity",
                    { $ifNull: ["$reservedQuantity", 0] },
                  ],
                },
              ],
            },
          },
          product: { $first: "$_analyticsProduct" },
          variant: { $first: "$_variant" },
        },
      },
      {
        $project: {
          quantity: 1,
          reservedQuantity: 1,
          availableQuantity: 1,
          lowStockThreshold: {
            $ifNull: ["$product.lowStockThreshold", 0],
          },
          costPrice: {
            $ifNull: ["$variant.costPrice", "$product.costPrice"],
          },
          currentPrice: {
            $cond: [
              {
                $gt: [
                  { $ifNull: ["$variant.salePrice", "$product.salePrice"] },
                  0,
                ],
              },
              { $ifNull: ["$variant.salePrice", "$product.salePrice"] },
              { $ifNull: ["$variant.price", "$product.price"] },
            ],
          },
        },
      },
      {
        $group: {
          _id: null,
          totalStockUnits: { $sum: "$availableQuantity" },
          onHandStockUnits: { $sum: "$quantity" },
          reservedStockUnits: { $sum: "$reservedQuantity" },
          availableStockUnits: { $sum: "$availableQuantity" },
          stockItemCount: { $sum: 1 },
          lowStockItems: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gt: ["$availableQuantity", 0] },
                    {
                      $lte: [
                        "$availableQuantity",
                        "$lowStockThreshold",
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },
          outOfStockItems: {
            $sum: {
              $cond: [{ $eq: ["$availableQuantity", 0] }, 1, 0],
            },
          },
          currentSellingValue: {
            $sum: { $multiply: ["$availableQuantity", "$currentPrice"] },
          },
          recordedCostValue: {
            $sum: {
              $cond: [
                { $gt: ["$costPrice", 0] },
                { $multiply: ["$availableQuantity", "$costPrice"] },
                0,
              ],
            },
          },
          costCoveredUnits: {
            $sum: {
              $cond: [
                { $gt: ["$costPrice", 0] },
                "$availableQuantity",
                0,
              ],
            },
          },
        },
      },
    ])
      .allowDiskUse(true)
      .exec();
    return summary || {
      totalStockUnits: 0,
      onHandStockUnits: 0,
      reservedStockUnits: 0,
      availableStockUnits: 0,
      stockItemCount: 0,
      lowStockItems: 0,
      outOfStockItems: 0,
      currentSellingValue: 0,
      recordedCostValue: 0,
      costCoveredUnits: 0,
    };
  };

const getWarehouseStockRows = async (filters) => {
  const [warehouses, warehouseRows, productLevelStock] = await Promise.all([
    Warehouse.find({
      isActive: true,
      ...(filters.warehouseId ? { _id: filters.warehouseId } : {}),
    })
      .select("_id name code")
      .sort({ name: 1 })
      .lean(),
    Inventory.aggregate([
      {
        $match: compactObject({
          isActive: true,
          ...(filters.warehouseId ? { warehouse: filters.warehouseId } : {}),
        }),
      },
      {
        $lookup: {
          from: Warehouse.collection.name,
          localField: "warehouse",
          foreignField: "_id",
          as: "_analyticsWarehouse",
        },
      },
      { $unwind: "$_analyticsWarehouse" },
      { $match: { "_analyticsWarehouse.isActive": true } },
      {
        $lookup: {
          from: Product.collection.name,
          localField: "product",
          foreignField: "_id",
          as: "_analyticsProduct",
        },
      },
      { $unwind: "$_analyticsProduct" },
      ...(filters.categoryId
        ? [{ $match: { "_analyticsProduct.category": filters.categoryId } }]
        : []),
      ...(filters.productId
        ? [{ $match: { product: filters.productId } }]
        : []),
      ...(filters.productSearchRegex
        ? [
            {
              $match: {
                $or: [
                  { "_analyticsProduct.title": filters.productSearchRegex },
                  { "_analyticsProduct.sku": filters.productSearchRegex },
                  { "_analyticsProduct.brand": filters.productSearchRegex },
                ],
              },
            },
          ]
        : []),
      {
        $group: {
          _id: "$warehouse",
          name: { $first: "$_analyticsWarehouse.name" },
          code: { $first: "$_analyticsWarehouse.code" },
          units: { $sum: "$quantity" },
          reservedUnits: {
            $sum: { $ifNull: ["$reservedQuantity", 0] },
          },
          availableUnits: {
            $sum: {
              $max: [
                0,
                {
                  $subtract: [
                    "$quantity",
                    { $ifNull: ["$reservedQuantity", 0] },
                  ],
                },
              ],
            },
          },
          assignmentCount: { $sum: 1 },
        },
      },
      { $sort: { name: 1 } },
    ])
      .allowDiskUse(true)
      .exec(),
    filters.warehouseId
      ? Promise.resolve(null)
      : Product.aggregate([
          {
            $match: compactObject({
              inventoryMode: { $in: ["legacy", null] },
              ...(filters.categoryId ? { category: filters.categoryId } : {}),
              ...(filters.productId ? { _id: filters.productId } : {}),
              ...(filters.productSearchRegex
                ? {
                    $or: [
                      { title: filters.productSearchRegex },
                      { sku: filters.productSearchRegex },
                      { brand: filters.productSearchRegex },
                    ],
                  }
                : {}),
            }),
          },
          { $group: { _id: null, units: { $sum: "$stock" } } },
        ]).exec(),
  ]);

  const rowsById = new Map(
    warehouseRows.map((row) => [String(row._id), row])
  );
  const rows = warehouses.map((warehouse) => {
    const row = rowsById.get(String(warehouse._id));
    return {
      warehouseId: warehouse._id,
      name: warehouse.name,
      code: warehouse.code,
      units: row?.units || 0,
      reservedUnits: row?.reservedUnits || 0,
      availableUnits: row?.availableUnits ?? row?.units ?? 0,
      assignmentCount: row?.assignmentCount || 0,
    };
  });
  if (!filters.warehouseId) {
    rows.push({
      warehouseId: null,
      name: "Legacy / unassigned stock",
      code: null,
      units: productLevelStock?.[0]?.units || 0,
      reservedUnits: 0,
      availableUnits: productLevelStock?.[0]?.units || 0,
      assignmentCount: null,
    });
  }
  return rows;
};

const getInventoryAdjustments = async (filters) => {
  const pipeline = [
    {
      $match: compactObject({
        createdAt: {
          $gte: filters.range.start,
          $lt: filters.range.end,
        },
        ...(filters.warehouseId ? { warehouse: filters.warehouseId } : {}),
        ...(filters.productId ? { product: filters.productId } : {}),
      }),
    },
  ];
  if (filters.categoryId || filters.productSearchRegex) {
    pipeline.push(
      {
        $lookup: {
          from: Product.collection.name,
          localField: "product",
          foreignField: "_id",
          as: "_analyticsProduct",
        },
      },
      { $unwind: "$_analyticsProduct" }
    );
    if (filters.categoryId) {
      pipeline.push({
        $match: { "_analyticsProduct.category": filters.categoryId },
      });
    }
    if (filters.productSearchRegex) {
      pipeline.push({
        $match: {
          $or: [
            { "_analyticsProduct.title": filters.productSearchRegex },
            { "_analyticsProduct.sku": filters.productSearchRegex },
          ],
        },
      });
    }
  }
  pipeline.push(
    {
      $group: {
        _id: "$adjustmentType",
        adjustments: { $sum: 1 },
        changedUnits: {
          $sum: {
            $abs: { $subtract: ["$newQuantity", "$previousQuantity"] },
          },
        },
      },
    },
    { $sort: { adjustments: -1, _id: 1 } },
  );
  return InventoryAdjustment.aggregate(pipeline).exec();
};

const getInventorySummary = async (filters) => {
  const [summary, stockByWarehouse, activeWarehouseCount] = await Promise.all([
    filters.warehouseId
      ? getWarehouseProductStockSummary(filters)
      : getProductStockSummary(filters),
    getWarehouseStockRows(filters),
    filters.warehouseId
      ? Warehouse.countDocuments({
          _id: filters.warehouseId,
          isActive: true,
        })
      : Warehouse.countDocuments({ isActive: true }),
  ]);
  const reservedStockUnits =
    summary.reservedStockUnits ??
    stockByWarehouse.reduce((total, row) => total + row.reservedUnits, 0);
  const availableStockUnits =
    summary.availableStockUnits ?? summary.totalStockUnits;
  return {
    ...summary,
    totalStockUnits: availableStockUnits,
    onHandStockUnits:
      summary.onHandStockUnits ?? availableStockUnits + reservedStockUnits,
    reservedStockUnits,
    availableStockUnits,
    activeWarehouseCount,
    stockByWarehouse,
  };
};

const getInventoryAnalytics = async (filters) => {
  const [summary, adjustments] = await Promise.all([
    getInventorySummary(filters),
    getInventoryAdjustments(filters),
  ]);
  return {
    ...summary,
    adjustments,
  };
};

const percentChange = (current, previous) => {
  if (!previous) return current ? null : 0;
  return ((current - previous) / Math.abs(previous)) * 100;
};

const makeMetric = (current, previous, compare) => ({
  value: current,
  previousValue: compare ? previous : null,
  changePercent: compare ? percentChange(current, previous) : null,
});

const buildInsights = ({
  current,
  previous,
  productHighlights,
  customerAnalytics,
  inventoryAnalytics,
}) => {
  const insights = [];
  if (current.paidOrders === 0) {
    insights.push({
      type: "neutral",
      title: "No paid orders in this period",
      detail:
        "Revenue metrics are based on orders currently marked as paid.",
    });
  } else if (previous && previous.paidMerchandiseSales > 0) {
    const change = percentChange(
      current.paidMerchandiseSales,
      previous.paidMerchandiseSales
    );
    insights.push({
      type: change >= 0 ? "positive" : "warning",
      title: `Paid merchandise sales ${change >= 0 ? "increased" : "decreased"}`,
      detail: `${Math.abs(change).toFixed(1)}% compared with the previous period.`,
    });
  }
  if (current.refundedOrders > 0) {
    insights.push({
      type: "warning",
      title: `${current.refundedOrders} order(s) marked refunded`,
      detail:
        "Refund amounts and refund dates are not recorded, so net refunded value is unavailable.",
    });
  }
  if (productHighlights.noSalesCount > 0) {
    insights.push({
      type: "neutral",
      title: `${productHighlights.noSalesCount} product(s) had no recorded sales`,
      detail:
        "This count uses paid, non-cancelled order items in the selected period.",
    });
  }
  if (inventoryAnalytics.lowStockItems > 0) {
    insights.push({
      type: "warning",
      title: `${inventoryAnalytics.lowStockItems} low-stock item(s)`,
      detail:
        "Inventory totals use current product and variant stock values.",
    });
  }
  if (customerAnalytics.repeatBuyers > 0) {
    insights.push({
      type: "positive",
      title: `${customerAnalytics.repeatBuyers} repeat buyer(s)`,
      detail:
        "A repeat buyer placed more than one currently-paid order during this period.",
    });
  }
  return insights;
};

const getDashboard = async (filters) => {
  const previousRange = filters.compare
    ? getPreviousRange(filters.range)
    : null;
  const [
    current,
    previous,
    revenueTrend,
    productHighlights,
    categories,
    couponAnalytics,
    customerAnalytics,
    inventoryAnalytics,
  ] = await Promise.all([
    getOrderSummary(filters, filters.range),
    previousRange
      ? getOrderSummary(filters, previousRange)
      : Promise.resolve(null),
    getRevenueTrend(filters),
    getProductHighlights(filters),
    getCategoryReport(filters),
    getCouponAnalytics(filters),
    getCustomerAnalytics(filters),
    getInventoryAnalytics(filters),
  ]);
  const metrics = {
    paidMerchandiseSales: makeMetric(
      current.paidMerchandiseSales,
      previous?.paidMerchandiseSales || 0,
      filters.compare
    ),
    totalOrders: makeMetric(
      current.totalOrders,
      previous?.totalOrders || 0,
      filters.compare
    ),
    paidOrders: makeMetric(
      current.paidOrders,
      previous?.paidOrders || 0,
      filters.compare
    ),
    averageOrderValue: makeMetric(
      current.averageOrderValue,
      previous?.averageOrderValue || 0,
      filters.compare
    ),
    newCustomers: customerAnalytics.newCustomers,
    repeatBuyers: customerAnalytics.repeatBuyers,
    unitsSold: current.unitsSold,
    uniqueBuyers: current.paidBuyerCount,
  };
  return {
    period: {
      from: filters.range.from,
      to: filters.range.to,
      previousFrom: previousRange?.from || null,
      previousTo: previousRange?.to || null,
      granularity: revenueTrend.granularity,
      timezone: "UTC",
      compare: filters.compare,
    },
    metrics,
    financial: {
      grossMerchandiseSales: current.grossMerchandiseSales,
      recordedDiscounts: current.recordedDiscounts,
      paidMerchandiseSales: current.paidMerchandiseSales,
      paidTransactionVolume: current.paidTransactionVolume,
      refundedOrders: current.refundedOrders,
      refundAmount: null,
      netRevenue: null,
      profit: null,
      note:
        "Paid merchandise sales are current paid-order subtotal less recorded discounts. Refunded orders are excluded from that figure; exact refund amounts are not stored.",
    },
    orderAnalytics: {
      totalOrders: current.totalOrders,
      paidOrders: current.paidOrders,
      refundedOrders: current.refundedOrders,
      failedOrders: current.failedOrders,
      pendingPayments: current.pendingPayments,
      cancelledOrders: current.cancelledOrders,
      deliveredOrders: current.deliveredOrders,
      statuses: current.orderStatuses,
    },
    revenueTrend,
    productAnalytics: productHighlights,
    categoryAnalytics: categories,
    couponAnalytics,
    customerAnalytics,
    paymentAnalytics: {
      statuses: current.paymentStatuses,
      providers: current.providers,
      successRate: current.paidOrders +
        current.refundedOrders +
        current.failedOrders +
        current.pendingPayments
        ? ((current.paidOrders + current.refundedOrders) /
            (current.paidOrders +
              current.refundedOrders +
              current.failedOrders +
              current.pendingPayments)) *
          100
        : 0,
      note:
        "Payment outcomes are counted per order; individual payment attempts and provider fees are not stored.",
    },
    inventoryAnalytics,
    capabilities: [
      {
        key: "conversionRate",
        available: false,
        reason:
          "No reliable visitor/session tracking write path exists.",
      },
      {
        key: "profit",
        available: false,
        reason:
          "Historical order items do not snapshot product or variant cost.",
      },
      {
        key: "refundAmounts",
        available: false,
        reason:
          "Orders store a refunded status but no refund amount or refund date.",
      },
      {
        key: "paymentFees",
        available: false,
        reason: "Payment provider fees are not stored.",
      },
      {
        key: "paymentSettlementDate",
        available: false,
        reason:
          "Orders have no paid timestamp; trends use order creation time in UTC.",
      },
      {
        key: "warehouseUtilization",
        available: false,
        reason: "Warehouse capacity is not recorded.",
      },
      {
        key: "historicalCategory",
        available: false,
        reason:
          "Order items do not snapshot category; category reports use the product's current category.",
      },
      {
        key: "inventoryCostValue",
        available: true,
        reason:
          "Estimated from current product/variant cost for items with a recorded cost.",
      },
    ],
    insights: buildInsights({
      current,
      previous,
      productHighlights,
      customerAnalytics,
      inventoryAnalytics,
    }),
  };
};

const getOrdersReport = async (filters) => {
  const pipeline = buildScopedOrderPipeline(filters);
  pipeline.push(
    {
      $lookup: {
        from: User.collection.name,
        localField: "user",
        foreignField: "_id",
        pipeline: [{ $project: { fullName: 1 } }],
        as: "_analyticsCustomer",
      },
    },
    {
      $project: {
        _id: 1,
        createdAt: 1,
        orderStatus: 1,
        paymentStatus: 1,
        paymentProvider: 1,
        matchedQuantity: 1,
        matchedItemCount: 1,
        matchedSubtotal: 1,
        matchedDiscount: 1,
        matchedNet: 1,
        shippingCharge: 1,
        tax: 1,
        totalAmount: 1,
        customerName: {
          $ifNull: [
            { $arrayElemAt: ["$_analyticsCustomer.fullName", 0] },
            "Unavailable",
          ],
        },
      },
    },
    { $sort: filters.orderSort === "oldest" ? { createdAt: 1, _id: 1 } : { createdAt: -1, _id: -1 } },
    {
      $facet: {
        data: [
          { $skip: (filters.page - 1) * filters.limit },
          { $limit: filters.limit },
        ],
        pagination: [{ $count: "total" }],
      },
    }
  );
  const [result] = await Order.aggregate(pipeline)
    .allowDiskUse(true)
    .exec();
  const total = result?.pagination?.[0]?.total || 0;
  return {
    data: result?.data || [],
    pagination: {
      total,
      page: filters.page,
      limit: filters.limit,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
};

const getExportFinancialRows = async (filters) => {
  const current = await getOrderSummary(filters, filters.range);
  return [
    { metric: "Gross merchandise sales", value: current.grossMerchandiseSales, availability: "Available; paid and refunded orders before discounts" },
    { metric: "Recorded discounts", value: current.recordedDiscounts, availability: "Available; recorded coupon and automatic discounts" },
    { metric: "Paid merchandise sales", value: current.paidMerchandiseSales, availability: "Available; current paid orders less recorded discounts" },
    { metric: "Refunded orders", value: current.refundedOrders, availability: "Count only; no refund amount or refund date is stored" },
    { metric: "Net revenue after refunds", value: null, availability: "Unavailable; refund amounts are not stored" },
    { metric: "Profit", value: null, availability: "Unavailable; historical cost prices are not stored on order items" },
    { metric: "Payment provider fees", value: null, availability: "Unavailable; provider fees are not stored" },
  ];
};

const getRevenueExportPipeline = (filters) => [
  ...buildScopedOrderPipeline(filters, { paidOnly: true }),
  {
    $group: {
      _id: {
        $dateToString: {
          format: "%Y-%m-%d",
          date: "$createdAt",
          timezone: "UTC",
        },
      },
      paidOrders: { $sum: 1 },
      grossMerchandiseSales: { $sum: "$matchedSubtotal" },
      recordedDiscounts: { $sum: "$matchedDiscount" },
      paidMerchandiseSales: { $sum: "$matchedNet" },
    },
  },
  { $sort: { _id: 1 } },
];

const getPaymentExportPipeline = (filters) => [
  ...buildScopedOrderPipeline(filters),
  {
    $group: {
      _id: {
        provider: { $ifNull: ["$paymentProvider", "Unknown"] },
        status: { $ifNull: ["$paymentStatus", "Unknown"] },
      },
      orders: { $sum: 1 },
      transactionVolume: {
        $sum: {
          $cond: [
            { $eq: ["$paymentStatus", "paid"] },
            { $ifNull: ["$totalAmount", 0] },
            0,
          ],
        },
      },
    },
  },
  { $sort: { "_id.provider": 1, "_id.status": 1 } },
];

const getCouponExportPipeline = (filters) =>
  getCouponAnalyticsPipeline(filters);

const getInventoryExportPipeline = (filters) => {
  const match = compactObject({
    ...(filters.productId ? { _id: filters.productId } : {}),
    ...(filters.categoryId ? { category: filters.categoryId } : {}),
    ...(filters.productSearchRegex
      ? {
          $or: [
            { title: filters.productSearchRegex },
            { sku: filters.productSearchRegex },
            { brand: filters.productSearchRegex },
          ],
        }
      : {}),
  });
  const pipeline = [
    { $match: match },
    {
      $lookup: {
        from: Inventory.collection.name,
        let: { productId: "$_id" },
        pipeline: [
          {
            $match: {
              isActive: true,
              ...(filters.warehouseId
                ? { warehouse: filters.warehouseId }
                : {}),
              $expr: { $eq: ["$product", "$$productId"] },
            },
          },
          {
            $lookup: {
              from: Warehouse.collection.name,
              localField: "warehouse",
              foreignField: "_id",
              as: "_warehouse",
            },
          },
          { $unwind: "$_warehouse" },
          { $match: { "_warehouse.isActive": true } },
          {
            $project: {
              warehouseName: "$_warehouse.name",
              warehouseCode: "$_warehouse.code",
              variantId: 1,
              quantity: 1,
            },
          },
        ],
        as: "_inventoryRows",
      },
    },
    { $unwind: "$_inventoryRows" },
    {
      $addFields: {
        _variant: {
          $first: {
            $filter: {
              input: { $ifNull: ["$variants", []] },
              as: "variant",
              cond: { $eq: ["$$variant._id", "$_inventoryRows.variantId"] },
            },
          },
        },
      },
    },
    {
      $project: {
        product: "$title",
        sku: {
          $ifNull: ["$_variant.sku", "$sku"],
        },
        warehouse: "$_inventoryRows.warehouseName",
        warehouseCode: "$_inventoryRows.warehouseCode",
        quantity: "$_inventoryRows.quantity",
        variant: {
          $ifNull: ["$_variant.attributes", null],
        },
        inventoryMode: 1,
      },
    },
    { $sort: { product: 1, sku: 1, warehouse: 1 } },
  ];
  if (!filters.warehouseId) {
    pipeline.push({
      $unionWith: {
        coll: Product.collection.name,
        pipeline: [
          {
            $match: {
              ...match,
              inventoryMode: { $in: ["legacy", null] },
            },
          },
          { $project: { title: 1, sku: 1, hasVariants: 1, variants: 1, stock: 1, costPrice: 1, price: 1, salePrice: 1, lowStockThreshold: 1 } },
          { $project: { title: 1, sku: 1, stockItems: stockItemsProjection } },
          { $unwind: "$stockItems" },
          {
            $project: {
              product: "$title",
              sku: { $ifNull: ["$stockItems.sku", "$sku"] },
              warehouse: { $literal: "Legacy / unassigned stock" },
              warehouseCode: { $literal: "" },
              variant: "$stockItems.attributes",
              quantity: "$stockItems.stock",
              inventoryMode: { $literal: "legacy" },
            },
          },
        ],
      },
    });
    pipeline.push({ $sort: { product: 1, sku: 1, warehouse: 1 } });
  }
  return pipeline;
};

const createAggregateCursor = (Model, pipeline) =>
  Model.aggregate(pipeline)
    .allowDiskUse(true)
    .cursor({ batchSize: 500 });

const getExportDefinition = (report) => {
  const definitions = {
    revenue: {
      columns: [
        "date",
        "paidOrders",
        "grossMerchandiseSales",
        "recordedDiscounts",
        "paidMerchandiseSales",
      ],
      cursor: (filters) =>
        createAggregateCursor(Order, getRevenueExportPipeline(filters)),
      map: (row) => ({
        date: row._id,
        paidOrders: row.paidOrders,
        grossMerchandiseSales: row.grossMerchandiseSales,
        recordedDiscounts: row.recordedDiscounts,
        paidMerchandiseSales: row.paidMerchandiseSales,
      }),
    },
    orders: {
      columns: [
        "orderId",
        "createdAt",
        "customerName",
        "orderStatus",
        "paymentStatus",
        "paymentProvider",
        "itemCount",
        "units",
        "merchandiseSubtotal",
        "discounts",
        "paidMerchandiseAmount",
        "shippingCharge",
        "tax",
        "totalAmount",
      ],
      cursor: (filters) => {
        const pipeline = buildScopedOrderPipeline(filters);
        pipeline.push(
          {
            $lookup: {
              from: User.collection.name,
              localField: "user",
              foreignField: "_id",
              pipeline: [{ $project: { fullName: 1 } }],
              as: "_customer",
            },
          },
          { $sort: { createdAt: -1, _id: -1 } },
          {
            $project: {
              _id: 1,
              createdAt: 1,
              orderStatus: 1,
              paymentStatus: 1,
              paymentProvider: 1,
              matchedItemCount: 1,
              matchedQuantity: 1,
              matchedSubtotal: 1,
              matchedDiscount: 1,
              matchedNet: 1,
              shippingCharge: 1,
              tax: 1,
              totalAmount: 1,
              customerName: {
                $ifNull: [{ $arrayElemAt: ["$_customer.fullName", 0] }, "Unavailable"],
              },
            },
          }
        );
        return createAggregateCursor(Order, pipeline);
      },
      map: (row) => ({
        orderId: String(row._id),
        createdAt: row.createdAt,
        customerName: row.customerName,
        orderStatus: row.orderStatus,
        paymentStatus: row.paymentStatus,
        paymentProvider: row.paymentProvider,
        itemCount: row.matchedItemCount,
        units: row.matchedQuantity,
        merchandiseSubtotal: row.matchedSubtotal,
        discounts: row.matchedDiscount,
        paidMerchandiseAmount: row.matchedNet,
        shippingCharge: row.shippingCharge,
        tax: row.tax,
        totalAmount: row.totalAmount,
      }),
    },
    products: {
      columns: [
        "product",
        "sku",
        "category",
        "active",
        "unitsSold",
        "orders",
        "grossSales",
        "discounts",
        "paidMerchandiseSales",
        "variantBreakdown",
      ],
      cursor: (filters) => {
        const pipeline = buildProductRowsPipeline(filters);
        pipeline.push({ $sort: productSort(filters.productSort) });
        return createAggregateCursor(Product, pipeline);
      },
      map: (row) => ({
        product: row.title,
        sku: row.sku,
        category: row.categoryName,
        active: row.isActive,
        unitsSold: row.unitsSold,
        orders: row.orderCount,
        grossSales: row.grossSales,
        discounts: row.discounts,
        paidMerchandiseSales: row.netSales,
        variantBreakdown: row.variantSales,
      }),
    },
    categories: {
      columns: [
        "category",
        "unitsSold",
        "orders",
        "grossSales",
        "discounts",
        "paidMerchandiseSales",
        "contributionPercent",
      ],
      rows: getCategoryReport,
      map: (row) => ({
        category: row.name,
        unitsSold: row.unitsSold,
        orders: row.orderCount,
        grossSales: row.grossSales,
        discounts: row.discounts,
        paidMerchandiseSales: row.netSales,
        contributionPercent: row.contributionPercent,
      }),
    },
    customers: {
      columns: [
        "customer",
        "email",
        "phone",
        "registeredAt",
        "blocked",
        "paidOrders",
        "paidOrderTotal",
        "lastOrderAt",
      ],
      cursor: (filters) => {
        const { pipeline, orderSort } = getCustomerReportPipeline(filters);
        pipeline.push(
          { $sort: orderSort },
          {
            $project: {
              fullName: 1,
              email: 1,
              phone: 1,
              createdAt: 1,
              isBlocked: 1,
              periodOrderCount: 1,
              periodSpend: 1,
              lastOrderAt: 1,
            },
          }
        );
        return createAggregateCursor(User, pipeline);
      },
      map: (row) => ({
        customer: row.fullName,
        email: row.email,
        phone: row.phone,
        registeredAt: row.createdAt,
        blocked: row.isBlocked,
        paidOrders: row.periodOrderCount,
        paidOrderTotal: row.periodSpend,
        lastOrderAt: row.lastOrderAt,
      }),
    },
    payments: {
      columns: ["provider", "paymentStatus", "orders", "paidTransactionVolume"],
      cursor: (filters) =>
        createAggregateCursor(Order, getPaymentExportPipeline(filters)),
      map: (row) => ({
        provider: row._id.provider,
        paymentStatus: row._id.status,
        orders: row.orders,
        paidTransactionVolume: row.transactionVolume,
      }),
    },
    inventory: {
      columns: [
        "product",
        "sku",
        "warehouse",
        "warehouseCode",
        "variant",
        "quantity",
        "inventoryMode",
      ],
      cursor: (filters) =>
        createAggregateCursor(Product, getInventoryExportPipeline(filters)),
      map: (row) => ({
        product: row.product,
        sku: row.sku,
        warehouse: row.warehouse,
        warehouseCode: row.warehouseCode,
        variant: row.variant,
        quantity: row.quantity,
        inventoryMode: row.inventoryMode,
      }),
    },
    financial: {
      columns: ["metric", "value", "availability"],
      rows: getExportFinancialRows,
      map: (row) => row,
    },
    coupons: {
      columns: [
        "couponCode",
        "paidUses",
        "customers",
        "recordedCouponDiscounts",
        "paidTransactionVolume",
      ],
      cursor: (filters) =>
        createAggregateCursor(Order, getCouponExportPipeline(filters)),
      map: (row) => ({
        couponCode: row.code,
        paidUses: row.paidUses,
        customers: row.customerCount,
        recordedCouponDiscounts: row.recordedCouponDiscounts,
        paidTransactionVolume: row.paidTransactionVolume,
      }),
    },
  };
  return definitions[report];
};

const getExportRows = async function* (report, filters) {
  const definition = getExportDefinition(report);
  if (!definition) {
    const error = new Error("Analytics export is not supported.");
    error.statusCode = 400;
    throw error;
  }
  if (definition.rows) {
    for (const row of await definition.rows(filters)) {
      yield definition.map(row);
    }
    return;
  }
  const cursor = await definition.cursor(filters);
  try {
    for await (const row of cursor) {
      yield definition.map(row);
    }
  } finally {
    await cursor.close();
  }
};

const getReportColumns = (report) =>
  getExportDefinition(report)?.columns || [];

module.exports = {
  buildNetMerchandiseExpression,
  buildBuckets,
  buildCountBuckets,
  buildCategoryRowsPipeline,
  buildOrderFacetPipeline,
  buildProductRowsPipeline,
  buildScopedOrderPipeline,
  getCategoryReport,
  getCustomerAnalytics,
  getCustomerReport,
  getDashboard,
  getExportRows,
  getInventoryAnalytics,
  getInventorySummary,
  getOrdersReport,
  getProductReport,
  getReportColumns,
  getRevenueTrend,
  percentChange,
};
