const mongoose = require("mongoose");

const User = require("../users_model");
const Order = require("../../orders/order_model");
const Address = require("../../address/address_model");

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MAX_SEARCH_LENGTH = 100;
const CUSTOMER_FIELDS =
  "fullName email phone profileImage isBlocked createdAt";

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const parsePositiveInteger = (value, fallback, maximum, fieldName) => {
  if (value === undefined || value === "") {
    return fallback;
  }

  const parsedValue = Number(value);
  if (!Number.isSafeInteger(parsedValue) || parsedValue < 1) {
    throw createError(`${fieldName} must be a positive integer`);
  }

  return Math.min(parsedValue, maximum);
};

const parseDate = (value, fieldName) => {
  if (value === undefined || value === "") {
    return null;
  }

  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    throw createError(`${fieldName} must be a valid date`);
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw createError(`${fieldName} must be a valid date`);
  }

  return date;
};

const buildCustomerFilters = ({
  search,
  status = "all",
  orders = "all",
  registeredFrom,
  registeredTo,
} = {}) => {
  const filter = {
    role: "customer",
    deletedAt: null,
  };

  if (!["all", "active", "blocked"].includes(status)) {
    throw createError("Invalid customer status filter");
  }
  if (!["all", "with", "without"].includes(orders)) {
    throw createError("Invalid order filter");
  }

  if (status === "active") {
    filter.isBlocked = { $ne: true };
  } else if (status === "blocked") {
    filter.isBlocked = true;
  }

  if (search !== undefined && typeof search !== "string") {
    throw createError("Search must be a string");
  }
  const normalizedSearch = search?.trim() ?? "";
  if (normalizedSearch.length > MAX_SEARCH_LENGTH) {
    throw createError(
      `Search cannot exceed ${MAX_SEARCH_LENGTH} characters`
    );
  }
  if (normalizedSearch) {
    const escapedSearch = normalizedSearch.replace(
      /[.*+?^${}()|[\]\\]/g,
      "\\$&"
    );
    const searchRegex = new RegExp(escapedSearch, "i");
    filter.$or = [
      { fullName: searchRegex },
      { email: searchRegex },
      { phone: searchRegex },
    ];
  }

  const from = parseDate(registeredFrom, "Registration start date");
  const to = parseDate(registeredTo, "Registration end date");
  if (from && to && from > to) {
    throw createError("Registration start date must not be after end date");
  }
  if (from || to) {
    filter.createdAt = {};
    if (from) {
      filter.createdAt.$gte = from;
    }
    if (to) {
      const exclusiveEnd = new Date(to);
      exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
      filter.createdAt.$lt = exclusiveEnd;
    }
  }

  return { filter, orderFilter: orders };
};

const buildOrderStatisticsLookup = () => ({
  $lookup: {
    from: Order.collection.name,
    let: { customerId: "$_id" },
    pipeline: [
      {
        $match: {
          $expr: { $eq: ["$user", "$$customerId"] },
        },
      },
      { $sort: { createdAt: -1, _id: -1 } },
      {
        $project: {
          _id: 1,
          totalAmount: 1,
          orderStatus: 1,
          paymentStatus: 1,
          createdAt: 1,
        },
      },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalSpent: {
            $sum: {
              $cond: [
                { $eq: ["$paymentStatus", "paid"] },
                { $ifNull: ["$totalAmount", 0] },
                0,
              ],
            },
          },
          mostRecentOrder: {
            $first: {
              _id: "$_id",
              totalAmount: "$totalAmount",
              orderStatus: "$orderStatus",
              paymentStatus: "$paymentStatus",
              createdAt: "$createdAt",
            },
          },
        },
      },
    ],
    as: "orderStatistics",
  },
});

const buildCustomerListPipeline = ({
  filter,
  orderFilter,
  page,
  limit,
  sort,
}) => {
  const sortOptions = {
    newest: { createdAt: -1, _id: -1 },
    oldest: { createdAt: 1, _id: 1 },
    nameAsc: { customerNameSort: 1, _id: 1 },
    nameDesc: { customerNameSort: -1, _id: -1 },
    highestSpending: { totalSpent: -1, _id: 1 },
    mostOrders: { totalOrders: -1, _id: 1 },
  };
  if (!Object.hasOwn(sortOptions, sort)) {
    throw createError("Invalid customer sort order");
  }

  const skip = (page - 1) * limit;
  const pipeline = [
    { $match: filter },
    {
      $project: {
        _id: 1,
        fullName: 1,
        email: 1,
        phone: 1,
        profileImage: 1,
        isBlocked: 1,
        createdAt: 1,
      },
    },
    buildOrderStatisticsLookup(),
    {
      $addFields: {
        totalOrders: {
          $ifNull: [
            { $arrayElemAt: ["$orderStatistics.totalOrders", 0] },
            0,
          ],
        },
        totalSpent: {
          $ifNull: [
            { $arrayElemAt: ["$orderStatistics.totalSpent", 0] },
            0,
          ],
        },
        mostRecentOrder: {
          $ifNull: [
            { $arrayElemAt: ["$orderStatistics.mostRecentOrder", 0] },
            null,
          ],
        },
      },
    },
  ];

  if (orderFilter === "with") {
    pipeline.push({ $match: { totalOrders: { $gt: 0 } } });
  } else if (orderFilter === "without") {
    pipeline.push({ $match: { totalOrders: 0 } });
  }

  if (sort === "nameAsc" || sort === "nameDesc") {
    pipeline.push({
      $addFields: {
        customerNameSort: {
          $toLower: { $ifNull: ["$fullName", ""] },
        },
      },
    });
  }

  pipeline.push({
    $facet: {
      data: [
        { $sort: sortOptions[sort] },
        { $skip: skip },
        { $limit: limit },
        { $project: { orderStatistics: 0, customerNameSort: 0 } },
      ],
      pagination: [{ $count: "totalCustomers" }],
    },
  });

  return pipeline;
};

const getCustomers = async (query = {}) => {
  const page = parsePositiveInteger(
    query.page,
    DEFAULT_PAGE,
    1000000,
    "Page"
  );
  const limit = parsePositiveInteger(
    query.limit,
    DEFAULT_LIMIT,
    MAX_LIMIT,
    "Limit"
  );
  const sort = query.sort ?? "newest";
  const { filter, orderFilter } = buildCustomerFilters(query);
  const [result = { data: [], pagination: [] }] = await User.aggregate(
    buildCustomerListPipeline({
      filter,
      orderFilter,
      page,
      limit,
      sort,
    })
  );
  const totalCustomers = result.pagination[0]?.totalCustomers ?? 0;

  return {
    customers: result.data,
    pagination: {
      currentPage: page,
      limit,
      totalCustomers,
      totalPages: Math.ceil(totalCustomers / limit),
    },
  };
};

const getCustomerStatistics = async () => {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const [statistics = {}] = await User.aggregate([
    { $match: { role: "customer", deletedAt: null } },
    {
      $group: {
        _id: null,
        totalCustomers: { $sum: 1 },
        activeCustomers: {
          $sum: {
            $cond: [{ $ne: ["$isBlocked", true] }, 1, 0],
          },
        },
        blockedCustomers: {
          $sum: {
            $cond: [{ $eq: ["$isBlocked", true] }, 1, 0],
          },
        },
        newCustomers: {
          $sum: {
            $cond: [{ $gte: ["$createdAt", monthStart] }, 1, 0],
          },
        },
      },
    },
    { $project: { _id: 0 } },
  ]);

  return {
    totalCustomers: statistics.totalCustomers ?? 0,
    activeCustomers: statistics.activeCustomers ?? 0,
    blockedCustomers: statistics.blockedCustomers ?? 0,
    newCustomers: statistics.newCustomers ?? 0,
  };
};

const getCustomerDetails = async (customerId) => {
  if (!mongoose.Types.ObjectId.isValid(customerId)) {
    throw createError("Invalid customer ID");
  }

  const customer = await User.findOne({
    _id: customerId,
    role: "customer",
    deletedAt: null,
  })
    .select(CUSTOMER_FIELDS)
    .lean();

  if (!customer) {
    throw createError("Customer not found", 404);
  }

  const [orderStatistics = {}, addresses, orders] = await Promise.all([
    Order.aggregate([
      { $match: { user: customer._id } },
      { $sort: { createdAt: -1, _id: -1 } },
      {
        $project: {
          _id: 1,
          totalAmount: 1,
          orderStatus: 1,
          paymentStatus: 1,
          createdAt: 1,
        },
      },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalSpent: {
            $sum: {
              $cond: [
                { $eq: ["$paymentStatus", "paid"] },
                { $ifNull: ["$totalAmount", 0] },
                0,
              ],
            },
          },
          mostRecentOrder: {
            $first: {
              _id: "$_id",
              totalAmount: "$totalAmount",
              orderStatus: "$orderStatus",
              paymentStatus: "$paymentStatus",
              createdAt: "$createdAt",
            },
          },
        },
      },
      { $project: { _id: 0 } },
    ]),
    Address.find({ user: customer._id })
      .select(
        "fullName phone addressLine1 addressLine2 landmark city state country postalCode addressType isDefault"
      )
      .sort({ isDefault: -1, createdAt: -1 })
      .lean(),
    Order.find({ user: customer._id })
      .select("_id totalAmount orderStatus paymentStatus createdAt")
      .sort({ createdAt: -1, _id: -1 })
      .limit(20)
      .lean(),
  ]);

  return {
    ...customer,
    totalOrders: orderStatistics.totalOrders ?? 0,
    totalSpent: orderStatistics.totalSpent ?? 0,
    mostRecentOrder: orderStatistics.mostRecentOrder ?? null,
    addresses,
    orders,
  };
};

const setCustomerBlocked = async (
  customerId,
  isBlocked,
  actorId
) => {
  if (!mongoose.Types.ObjectId.isValid(customerId)) {
    throw createError("Invalid customer ID");
  }
  if (typeof isBlocked !== "boolean") {
    throw createError("isBlocked must be a boolean");
  }
  if (String(customerId) === String(actorId)) {
    throw createError("You cannot change your own account status", 403);
  }

  const customer = await User.findOneAndUpdate(
    {
      _id: customerId,
      role: "customer",
      deletedAt: null,
    },
    {
      $set: { isBlocked },
      $inc: { authVersion: 1 },
    },
    { new: true, runValidators: true }
  )
    .select(CUSTOMER_FIELDS)
    .lean();

  if (!customer) {
    throw createError("Customer not found", 404);
  }

  return customer;
};

module.exports = {
  buildCustomerFilters,
  buildCustomerListPipeline,
  getCustomers,
  getCustomerStatistics,
  getCustomerDetails,
  setCustomerBlocked,
};
