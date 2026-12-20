import { adminApi as api } from "../../api/axios";

export type AnalyticsGranularity =
  | "auto"
  | "day"
  | "week"
  | "month"
  | "year";

export interface AnalyticsFilters {
  from: string;
  to: string;
  compare: boolean;
  granularity: AnalyticsGranularity;
  categoryId?: string;
  productSearch?: string;
  customerSearch?: string;
  warehouseId?: string;
  orderStatus?: string;
  paymentProvider?: string;
  productSort?: "revenueDesc" | "unitsDesc" | "unitsAsc" | "nameAsc";
  customerSort?:
    | "newest"
    | "oldest"
    | "nameAsc"
    | "nameDesc"
    | "highestSpend"
    | "mostOrders";
  orderSort?: "newest" | "oldest";
  customerStatus?: "all" | "active" | "blocked";
  orderPresence?: "all" | "withOrders" | "withoutOrders";
}

export interface AnalyticsMetric {
  value: number;
  previousValue: number | null;
  changePercent: number | null;
}

export interface AnalyticsTrendBucket {
  key: string;
  label: string;
  grossSales: number;
  discounts: number;
  paidMerchandiseSales: number;
  paidOrders: number;
  unitsSold: number;
}

export interface AnalyticsDashboard {
  period: {
    from: string;
    to: string;
    previousFrom: string | null;
    previousTo: string | null;
    granularity: Exclude<AnalyticsGranularity, "auto">;
    timezone: string;
    compare: boolean;
  };
  metrics: {
    paidMerchandiseSales: AnalyticsMetric;
    totalOrders: AnalyticsMetric;
    paidOrders: AnalyticsMetric;
    averageOrderValue: AnalyticsMetric;
    newCustomers: number;
    repeatBuyers: number;
    unitsSold: number;
    uniqueBuyers: number;
  };
  financial: {
    grossMerchandiseSales: number;
    recordedDiscounts: number;
    paidMerchandiseSales: number;
    paidTransactionVolume: number;
    refundedOrders: number;
    refundAmount: null;
    netRevenue: null;
    profit: null;
    note: string;
  };
  orderAnalytics: {
    totalOrders: number;
    paidOrders: number;
    refundedOrders: number;
    failedOrders: number;
    pendingPayments: number;
    cancelledOrders: number;
    deliveredOrders: number;
    statuses: Array<{ _id: string; count: number }>;
  };
  revenueTrend: {
    granularity: string;
    current: AnalyticsTrendBucket[];
    previous: AnalyticsTrendBucket[];
    comparison: Array<{
      label: string;
      current: AnalyticsTrendBucket | null;
      previous: AnalyticsTrendBucket | null;
    }>;
  };
  productAnalytics: {
    topProducts: AnalyticsProductRow[];
    lowProducts: AnalyticsProductRow[];
    noSalesCount: number;
  };
  categoryAnalytics: Array<{
    _id: string;
    name: string;
    grossSales: number;
    discounts: number;
    netSales: number;
    unitsSold: number;
    orderCount: number;
    contributionPercent: number;
  }>;
  couponAnalytics: Array<{
    _id: string;
    code: string;
    paidUses: number;
    recordedCouponDiscounts: number;
    paidTransactionVolume: number;
    customerCount: number;
  }>;
  customerAnalytics: {
    total: number;
    blocked: number;
    active: number;
    newCustomers: number;
    buyers: number;
    repeatBuyers: number;
    repeatPurchaseRate: number;
    lifetimeBuyers: number;
    totalLifetimePaidAmount: number;
    averageLifetimeValue: number;
    registrations: Array<{ date: string; label: string; count: number }>;
    topCustomers: AnalyticsCustomerRow[];
  };
  paymentAnalytics: {
    statuses: Array<{ _id: string; count: number }>;
    providers: Array<{
      _id: string;
      orderCount: number;
      paidOrders: number;
      refundedOrders: number;
      failedOrders: number;
      paidVolume: number;
    }>;
    successRate: number;
    note: string;
  };
  inventoryAnalytics: {
    totalStockUnits: number;
    onHandStockUnits: number;
    reservedStockUnits: number;
    availableStockUnits: number;
    stockItemCount: number;
    lowStockItems: number;
    outOfStockItems: number;
    currentSellingValue: number;
    recordedCostValue: number;
    costCoveredUnits: number;
    activeWarehouseCount: number;
    stockByWarehouse: Array<{
      warehouseId: string | null;
      name: string;
      code: string | null;
      units: number;
      reservedUnits: number;
      availableUnits: number;
      assignmentCount: number | null;
    }>;
    adjustments: Array<{
      _id: string;
      adjustments: number;
      changedUnits: number;
    }>;
  };
  capabilities: Array<{
    key: string;
    available: boolean;
    reason: string;
  }>;
  insights: Array<{
    type: "positive" | "warning" | "neutral";
    title: string;
    detail: string;
  }>;
}

export interface AnalyticsProductRow {
  _id: string;
  title: string;
  sku: string;
  image?: string;
  categoryName: string;
  isActive: boolean;
  unitsSold: number;
  orderCount: number;
  grossSales: number;
  discounts: number;
  netSales: number;
  variantSales: Array<{
    variantId: string | null;
    sku: string;
    attributes: Record<string, string> | null;
    unitsSold: number;
    netSales: number;
    hasSales: boolean;
  }>;
}

export interface AnalyticsCustomerRow {
  _id: string;
  fullName: string;
  email: string;
  phone: string;
  profileImage?: string;
  createdAt: string;
  isBlocked: boolean;
  periodOrderCount: number;
  periodSpend: number;
  lastOrderAt: string | null;
}

export interface AnalyticsOrderRow {
  _id: string;
  createdAt: string;
  customerName: string;
  orderStatus: string;
  paymentStatus: string;
  paymentProvider: string | null;
  matchedQuantity: number;
  matchedItemCount: number;
  matchedSubtotal: number;
  matchedDiscount: number;
  matchedNet: number;
  shippingCharge: number;
  tax: number;
  totalAmount: number;
}

export interface AnalyticsPagination {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AnalyticsReportResponse<T> {
  success: boolean;
  data: T[];
  pagination: AnalyticsPagination;
}

export type AnalyticsExportReport =
  | "revenue"
  | "orders"
  | "products"
  | "categories"
  | "customers"
  | "payments"
  | "inventory"
  | "financial"
  | "coupons";

export const getAdminAnalyticsDashboard = async (
  filters: AnalyticsFilters
): Promise<AnalyticsDashboard> => {
  const response = await api.get<{ success: boolean; data: AnalyticsDashboard }>(
    "/admin/analytics/dashboard",
    { params: filters }
  );
  return response.data.data;
};

export const getAdminAnalyticsProducts = async (
  filters: AnalyticsFilters,
  page: number
): Promise<AnalyticsReportResponse<AnalyticsProductRow>> => {
  const response = await api.get<AnalyticsReportResponse<AnalyticsProductRow>>(
    "/admin/analytics/products",
    { params: { ...filters, page, limit: 10 } }
  );
  return response.data;
};

export const getAdminAnalyticsCustomers = async (
  filters: AnalyticsFilters,
  page: number
): Promise<AnalyticsReportResponse<AnalyticsCustomerRow>> => {
  const response = await api.get<AnalyticsReportResponse<AnalyticsCustomerRow>>(
    "/admin/analytics/customers",
    { params: { ...filters, page, limit: 10 } }
  );
  return response.data;
};

export const getAdminAnalyticsOrders = async (
  filters: AnalyticsFilters,
  page: number
): Promise<AnalyticsReportResponse<AnalyticsOrderRow>> => {
  const response = await api.get<AnalyticsReportResponse<AnalyticsOrderRow>>(
    "/admin/analytics/orders",
    { params: { ...filters, page, limit: 10 } }
  );
  return response.data;
};

export const downloadAdminAnalyticsReport = async (
  report: AnalyticsExportReport,
  format: "csv" | "xlsx",
  filters: AnalyticsFilters
): Promise<Blob> => {
  const response = await api.get<Blob>(
    `/admin/analytics/export/${report}`,
    {
      params: { ...filters, format },
      responseType: "blob",
    }
  );
  return response.data;
};
