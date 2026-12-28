import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createAdminWarehouse,
  getAllAdminWarehouses,
  getAdminWarehouses,
  getAllActiveAdminWarehouses,
  updateAdminWarehouse,
  deleteAdminWarehouse,
  type WarehouseFilters,
  type WarehouseInput,
} from "../api/adminWarehouseApi";

const WAREHOUSE_KEY = ["admin-warehouses"] as const;
const ACTIVE_WAREHOUSE_KEY = ["admin-active-warehouses"] as const;

export function useAdminWarehouses(filters: WarehouseFilters) {
  return useQuery({
    queryKey: [...WAREHOUSE_KEY, filters],
    queryFn: () => getAdminWarehouses(filters),
  });
}

export function useAllActiveAdminWarehouses() {
  return useQuery({
    queryKey: ACTIVE_WAREHOUSE_KEY,
    queryFn: getAllActiveAdminWarehouses,
    staleTime: 30_000,
  });
}

export function useAllAdminWarehouses(
  status: "all" | "active" | "inactive" = "all"
) {
  return useQuery({
    queryKey: [...WAREHOUSE_KEY, "all", status],
    queryFn: () => getAllAdminWarehouses(status),
    staleTime: 30_000,
  });
}

export function useCreateAdminWarehouse() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: WarehouseInput) => createAdminWarehouse(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: WAREHOUSE_KEY });
      queryClient.invalidateQueries({ queryKey: ACTIVE_WAREHOUSE_KEY });
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    },
  });
}

export function useUpdateAdminWarehouse() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      input,
    }: {
      id: string;
      input: Partial<WarehouseInput>;
    }) => updateAdminWarehouse(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: WAREHOUSE_KEY });
      queryClient.invalidateQueries({ queryKey: ACTIVE_WAREHOUSE_KEY });
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["admin-inventory"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["admin-product"] });
    },
  });
}

export function useDeleteAdminWarehouse() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteAdminWarehouse(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: WAREHOUSE_KEY });
      queryClient.invalidateQueries({ queryKey: ACTIVE_WAREHOUSE_KEY });
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["admin-inventory"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
    },
  });
}
