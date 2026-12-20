import { adminApi as api } from "../../api/axios";

export interface InventoryItem {
  _id: string;
  quantity: number;
  reservedQuantity?: number;
  availableQuantity?: number;
  isActive: boolean;
  updatedAt: string;
  variantId: string | null;
  product: {
    _id: string;
    title: string;
    sku: string;
    isActive: boolean;
    lowStockThreshold: number;
  };
  variant?: {
    _id?: string;
    sku?: string;
    attributes?: Record<string, string>;
  };
  warehouse: {
    _id: string;
    name: string;
    code: string;
    isActive: boolean;
  };
}

export interface InventoryFilters {
  warehouseId?: string;
  search?: string;
  status?: "all" | "low-stock" | "out-of-stock";
  page?: number;
  limit?: number;
}

export interface InventoryListResponse {
  success: boolean;
  data: InventoryItem[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface InventoryAdjustment {
  _id: string;
  productTitle: string;
  productSku: string;
  variantSku: string;
  warehouseName: string;
  warehouseCode: string;
  previousQuantity: number;
  newQuantity: number;
  adjustmentType: string;
  reason: string;
  createdAt: string;
  adminUser?: {
    _id: string;
    fullName: string;
    email: string;
  } | null;
}

export interface InventoryAdjustmentsResponse {
  success: boolean;
  data: InventoryAdjustment[];
  pagination: InventoryListResponse["pagination"];
}

export async function getAdminInventory(
  filters: InventoryFilters = {}
) {
  const response = await api.get<InventoryListResponse>(
    "/admin/inventory",
    { params: filters }
  );
  return response.data;
}

export async function getAdminInventoryAdjustments(
  filters: Pick<InventoryFilters, "warehouseId" | "page" | "limit"> = {}
) {
  const response = await api.get<InventoryAdjustmentsResponse>(
    "/admin/inventory/adjustments",
    { params: filters }
  );
  return response.data;
}

export async function adjustAdminInventory(input: {
  productId: string;
  variantId: string | null;
  warehouseId: string;
  delta: number;
  reason: string;
}) {
  const response = await api.post<{
    success: boolean;
    data: InventoryItem;
  }>("/admin/inventory/adjustments", input);
  return response.data.data;
}
