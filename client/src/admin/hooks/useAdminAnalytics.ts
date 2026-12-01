import { useQuery } from "@tanstack/react-query";
import {
  getAdminAnalyticsCustomers,
  getAdminAnalyticsDashboard,
  getAdminAnalyticsOrders,
  getAdminAnalyticsProducts,
  type AnalyticsFilters,
} from "../api/adminAnalyticsApi";

export function useAdminAnalyticsDashboard(filters: AnalyticsFilters) {
  const dashboardFilters: AnalyticsFilters = {
    from: filters.from,
    to: filters.to,
    compare: filters.compare,
    granularity: filters.granularity,
    categoryId: filters.categoryId,
    productSearch: filters.productSearch,
    customerSearch: filters.customerSearch,
    warehouseId: filters.warehouseId,
    orderStatus: filters.orderStatus,
    paymentProvider: filters.paymentProvider,
    customerStatus: filters.customerStatus,
  };
  return useQuery({
    queryKey: ["admin-analytics-dashboard", dashboardFilters],
    queryFn: () => getAdminAnalyticsDashboard(filters),
    staleTime: 30_000,
  });
}

export function useAdminAnalyticsProducts(
  filters: AnalyticsFilters,
  page: number,
  enabled: boolean
) {
  return useQuery({
    queryKey: ["admin-analytics-products", filters, page],
    queryFn: () => getAdminAnalyticsProducts(filters, page),
    enabled,
    staleTime: 30_000,
  });
}

export function useAdminAnalyticsCustomers(
  filters: AnalyticsFilters,
  page: number,
  enabled: boolean
) {
  return useQuery({
    queryKey: ["admin-analytics-customers", filters, page],
    queryFn: () => getAdminAnalyticsCustomers(filters, page),
    enabled,
    staleTime: 30_000,
  });
}

export function useAdminAnalyticsOrders(
  filters: AnalyticsFilters,
  page: number,
  enabled: boolean
) {
  return useQuery({
    queryKey: ["admin-analytics-orders", filters, page],
    queryFn: () => getAdminAnalyticsOrders(filters, page),
    enabled,
    staleTime: 30_000,
  });
}
