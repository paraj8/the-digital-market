import { adminApi as api } from "../../api/axios";

export type DashboardOrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled";

export type DashboardPaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "refunded";

export interface DashboardCustomer {
  _id: string;
  fullName: string;
  email: string;
  profileImage?: string;
  createdAt: string;
  totalOrders: number;
}

export interface DashboardOrder {
  _id: string;
  createdAt: string;
  totalAmount: number;
  paymentStatus: DashboardPaymentStatus;
  orderStatus: DashboardOrderStatus;
  customerName: string;
}

export interface DashboardInventoryAlert {
  productId: string;
  title: string;
  sku: string;
  variantId: string | null;
  attributes: Record<string, string> | null;
  quantity: number;
  threshold: number;
  inventoryMode: "legacy" | "warehouse";
  warehouses: Array<{
    name: string;
    code: string;
    quantity: number;
  }>;
}

export interface DashboardAdjustment {
  _id: string;
  productTitle: string;
  productSku: string;
  variantSku: string;
  warehouseName: string;
  previousQuantity: number;
  newQuantity: number;
  adjustmentType: string;
  createdAt: string;
}

export interface DashboardActivity {
  id: string;
  type: "order" | "customer" | "inventory" | "warehouse";
  title: string;
  description: string;
  createdAt: string;
  href: string;
}

export interface AdminDashboardData {
  generatedAt: string;
  timezone: "UTC";
  overview: {
    revenue: {
      total: number;
      today: number;
      month: number;
    };
    orders: {
      total: number;
      today: number;
      pending: number;
      requiringAttention: number;
      paidToday: number;
      pendingPaymentToday: number;
      cancelledToday: number;
      statuses: Array<{ status: DashboardOrderStatus; count: number }>;
      paymentStatuses: Array<{
        status: DashboardPaymentStatus;
        count: number;
      }>;
    };
    customers: {
      total: number;
      newToday: number;
      recent: DashboardCustomer[];
    };
    products: {
      totalProducts: number;
      activeProducts: number;
      inactiveProducts: number;
      outOfStockProducts: number;
    };
    averageOrderValue: number;
  };
  inventory: {
    activeWarehouses: number;
    totalStockUnits: number;
    lowStockItems: number;
    outOfStockItems: number;
    stockByWarehouse: Array<{
      warehouseId: string | null;
      name: string;
      code: string | null;
      units: number;
      assignmentCount: number | null;
    }>;
    alerts: {
      lowStock: DashboardInventoryAlert[];
      outOfStock: DashboardInventoryAlert[];
    };
    recentAdjustments: DashboardAdjustment[];
  };
  recentOrders: DashboardOrder[];
  recentActivity: DashboardActivity[];
}

export const getAdminDashboard = async (): Promise<AdminDashboardData> => {
  const response = await api.get<{
    success: boolean;
    data: AdminDashboardData;
  }>("/admin/dashboard");
  return response.data.data;
};
