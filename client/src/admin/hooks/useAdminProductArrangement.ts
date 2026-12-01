import {
  useMutation,
  useQuery,
} from "@tanstack/react-query";

import {
  getCompleteProductArrangement,
  saveProductArrangement,
  type ProductArrangementScope,
  type SaveProductArrangementRequest,
} from "../api/adminProductApi";

export const useAdminProductArrangement = (
  scope: ProductArrangementScope,
  categoryId?: string
) => {
  return useQuery({
    queryKey: [
      "admin-product-arrangement",
      scope,
      scope === "category" ? categoryId : undefined,
    ],
    queryFn: () =>
      getCompleteProductArrangement(scope, categoryId),
    enabled: scope === "global" || Boolean(categoryId),
    retry: false,
    refetchOnWindowFocus: false,
  });
};

export const useSaveProductArrangement = () =>
  useMutation({
    mutationFn: (request: SaveProductArrangementRequest) =>
      saveProductArrangement(request),
  });
