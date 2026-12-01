import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  adjustAdminInventory,
  getAdminInventory,
  getAdminInventoryAdjustments,
  type InventoryFilters,
} from "../api/adminInventoryApi";

const INVENTORY_KEY = ["admin-inventory"] as const;
const ADJUSTMENT_KEY = ["admin-inventory-adjustments"] as const;

export function useAdminInventory(filters: InventoryFilters) {
  return useQuery({
    queryKey: [...INVENTORY_KEY, filters],
    queryFn: () => getAdminInventory(filters),
  });
}

export function useAdminInventoryAdjustments(
  filters: Pick<InventoryFilters, "warehouseId" | "page" | "limit">
) {
  return useQuery({
    queryKey: [...ADJUSTMENT_KEY, filters],
    queryFn: () => getAdminInventoryAdjustments(filters),
  });
}

export function useAdjustAdminInventory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: adjustAdminInventory,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: INVENTORY_KEY });
      queryClient.invalidateQueries({ queryKey: ADJUSTMENT_KEY });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["admin-product"] });
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    },
  });
}
