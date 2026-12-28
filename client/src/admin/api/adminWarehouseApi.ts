import { adminApi as api } from "../../api/axios";

export interface AdminWarehouse {
  _id: string;
  name: string;
  code: string;
  contactPerson: string;
  phone: string;
  email: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  delhiveryPickupLocationName?: string | null;
  delhiveryPickupLocationVerifiedAt?: string | null;
  delhiveryPickupLocationVerifiedBy?: string | null;
  delhiveryPickupLocationReviewRequiredAt?: string | null;
  delhiveryPickupLocationReviewReason?: "CLIENT_WAREHOUSE_NOT_FOUND" | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseInput {
  name: string;
  code: string;
  contactPerson: string;
  phone: string;
  email: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  delhiveryPickupLocationName: string;
  delhiveryPickupLocationVerified: boolean;
  isActive: boolean;
}

export interface WarehouseFilters {
  search?: string;
  status?: "all" | "active" | "inactive";
  page?: number;
  limit?: number;
}

export interface WarehouseListResponse {
  success: boolean;
  data: AdminWarehouse[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export async function getAdminWarehouses(
  filters: WarehouseFilters = {}
): Promise<WarehouseListResponse> {
  const response = await api.get<WarehouseListResponse>(
    "/admin/warehouses",
    { params: filters }
  );
  return response.data;
}

export async function getAllActiveAdminWarehouses() {
  return getAllAdminWarehouses("active");
}

export async function getAllAdminWarehouses(
  status: "all" | "active" | "inactive" = "all"
) {
  const firstPage = await getAdminWarehouses({
    status,
    page: 1,
    limit: 100,
  });
  const remainingPages = await Promise.all(
    Array.from(
      { length: Math.max(0, firstPage.pagination.totalPages - 1) },
      (_, index) =>
        getAdminWarehouses({
          status,
          page: index + 2,
          limit: 100,
        })
    )
  );
  return [
    ...firstPage.data,
    ...remainingPages.flatMap((page) => page.data),
  ];
}

export async function createAdminWarehouse(input: WarehouseInput) {
  const response = await api.post<{
    success: boolean;
    data: AdminWarehouse;
  }>("/admin/warehouses", input);
  return response.data.data;
}

export async function updateAdminWarehouse(
  id: string,
  input: Partial<WarehouseInput>
) {
  const response = await api.patch<{
    success: boolean;
    data: AdminWarehouse;
  }>(`/admin/warehouses/${id}`, input);
  return response.data.data;
}

export interface WarehouseDeletionPreview {
  warehouse: {
    id: string;
    name: string;
    code: string;
    isActive: boolean;
  };
  stockUnits: number;
  reservedUnits: number;
  inventoryRecords: unknown[];
  activeReservations: unknown[];
  unresolvedOrders: unknown[];
  activeShipments: unknown[];
  packagingProfiles: unknown[];
  blocked: boolean;
  canArchive: boolean;
}

export async function getWarehouseDeletionPreview(id: string) {
  const response = await api.get<{
    success: boolean;
    data: WarehouseDeletionPreview;
  }>(`/admin/warehouses/${id}/deletion-preview`);
  return response.data.data;
}

export async function deleteAdminWarehouse(id: string) {
  const response = await api.delete<{
    success: boolean;
    message: string;
  }>(`/admin/warehouses/${id}`);
  return response.data;
}
