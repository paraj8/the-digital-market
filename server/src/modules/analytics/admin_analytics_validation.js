const mongoose = require("mongoose");

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGE_DAYS = 731;
const VALID_GRANULARITIES = new Set([
  "auto",
  "day",
  "week",
  "month",
  "year",
]);
const VALID_ORDER_STATUSES = new Set([
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
]);
const VALID_PAYMENT_PROVIDERS = new Set([
  "CashFree",
  "Razorpay",
]);
const VALID_PRODUCT_SORTS = new Set([
  "revenueDesc",
  "unitsDesc",
  "unitsAsc",
  "nameAsc",
]);
const VALID_CUSTOMER_SORTS = new Set([
  "newest",
  "oldest",
  "nameAsc",
  "nameDesc",
  "highestSpend",
  "mostOrders",
]);
const VALID_ORDER_SORTS = new Set([
  "newest",
  "oldest",
]);
const VALID_REPORTS = new Set([
  "revenue",
  "orders",
  "products",
  "categories",
  "customers",
  "payments",
  "inventory",
  "financial",
  "coupons",
]);

class AnalyticsValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "AnalyticsValidationError";
    this.statusCode = 400;
  }
}

const isValidDateOnly = (value) => {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
};

const parseDateRange = (query = {}, now = new Date()) => {
  const today = now.toISOString().slice(0, 10);
  const endDate = query.to || today;
  const defaultStart = new Date(`${endDate}T00:00:00.000Z`);
  defaultStart.setUTCDate(defaultStart.getUTCDate() - 29);
  const startDate = query.from || defaultStart.toISOString().slice(0, 10);

  if (!isValidDateOnly(startDate) || !isValidDateOnly(endDate)) {
    throw new AnalyticsValidationError(
      "Date filters must use valid YYYY-MM-DD values."
    );
  }

  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const days = (end.getTime() - start.getTime()) / 86400000;

  if (days < 1) {
    throw new AnalyticsValidationError(
      "The start date must be on or before the end date."
    );
  }
  if (days > MAX_RANGE_DAYS) {
    throw new AnalyticsValidationError(
      `Analytics date ranges cannot exceed ${MAX_RANGE_DAYS} days.`
    );
  }

  return {
    from: startDate,
    to: endDate,
    start,
    end,
    days,
  };
};

const parseBoolean = (value, defaultValue, fieldName) => {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  throw new AnalyticsValidationError(
    `${fieldName} must be true or false.`
  );
};

const parseObjectId = (value, fieldName) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (
    typeof value !== "string" ||
    !mongoose.isValidObjectId(value) ||
    value.length !== 24
  ) {
    throw new AnalyticsValidationError(
      `${fieldName} must be a valid ID.`
    );
  }
  return new mongoose.Types.ObjectId(value);
};

const parseInteger = (value, defaultValue, minimum, maximum, fieldName) => {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new AnalyticsValidationError(
      `${fieldName} must be an integer between ${minimum} and ${maximum}.`
    );
  }
  return parsed;
};

const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parseAnalyticsFilters = (query = {}, now = new Date()) => {
  const range = parseDateRange(query, now);
  const granularity = query.granularity || "auto";
  if (!VALID_GRANULARITIES.has(granularity)) {
    throw new AnalyticsValidationError(
      "Granularity must be auto, day, week, month, or year."
    );
  }

  const orderStatus = query.orderStatus || null;
  if (orderStatus && !VALID_ORDER_STATUSES.has(orderStatus)) {
    throw new AnalyticsValidationError("Order status is not supported.");
  }

  const paymentProvider = query.paymentProvider || null;
  if (
    paymentProvider &&
    !VALID_PAYMENT_PROVIDERS.has(paymentProvider)
  ) {
    throw new AnalyticsValidationError(
      "Payment provider is not supported."
    );
  }

  const productSearch =
    typeof query.productSearch === "string"
      ? query.productSearch.trim().slice(0, 100)
      : "";
  const customerSearch =
    typeof query.customerSearch === "string"
      ? query.customerSearch.trim().slice(0, 100)
      : "";
  const productSort = query.productSort || "revenueDesc";
  const customerSort = query.customerSort || "newest";
  const orderSort = query.orderSort || "newest";
  const customerStatus = query.customerStatus || "all";
  const orderPresence = query.orderPresence || "all";

  if (!VALID_PRODUCT_SORTS.has(productSort)) {
    throw new AnalyticsValidationError("Product sort is not supported.");
  }
  if (!VALID_CUSTOMER_SORTS.has(customerSort)) {
    throw new AnalyticsValidationError("Customer sort is not supported.");
  }
  if (!VALID_ORDER_SORTS.has(orderSort)) {
    throw new AnalyticsValidationError("Order sort is not supported.");
  }
  if (!["all", "active", "blocked"].includes(customerStatus)) {
    throw new AnalyticsValidationError(
      "Customer status filter is not supported."
    );
  }
  if (!["all", "withOrders", "withoutOrders"].includes(orderPresence)) {
    throw new AnalyticsValidationError(
      "Customer order filter is not supported."
    );
  }

  return {
    range,
    compare: parseBoolean(query.compare, true, "compare"),
    granularity,
    categoryId: parseObjectId(query.categoryId, "categoryId"),
    productId: parseObjectId(query.productId, "productId"),
    warehouseId: parseObjectId(query.warehouseId, "warehouseId"),
    productSearch,
    productSearchRegex: productSearch
      ? new RegExp(escapeRegex(productSearch), "i")
      : null,
    customerSearch,
    customerSearchRegex: customerSearch
      ? new RegExp(escapeRegex(customerSearch), "i")
      : null,
    orderStatus,
    paymentProvider,
    productSort,
    customerSort,
    orderSort,
    customerStatus,
    orderPresence,
    page: parseInteger(query.page, 1, 1, 10000, "page"),
    limit: parseInteger(query.limit, 10, 1, 100, "limit"),
  };
};

const getPreviousRange = (range) => {
  const duration = range.end.getTime() - range.start.getTime();
  const end = new Date(range.start);
  const start = new Date(range.start.getTime() - duration);
  const to = new Date(end.getTime() - 86400000);
  return {
    from: start.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    start,
    end,
    days: range.days,
  };
};

const parseReport = (value) => {
  if (!VALID_REPORTS.has(value)) {
    throw new AnalyticsValidationError(
      "Report must be revenue, orders, products, categories, customers, payments, inventory, financial, or coupons."
    );
  }
  return value;
};

module.exports = {
  AnalyticsValidationError,
  MAX_RANGE_DAYS,
  escapeRegex,
  getPreviousRange,
  parseAnalyticsFilters,
  parseDateRange,
  parseReport,
};
