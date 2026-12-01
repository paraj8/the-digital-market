import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import {
  getAdminCustomerDetails,
  getAdminCustomerStatistics,
  getAdminCustomers,
  setAdminCustomerBlocked,
  type AdminCustomerFilters,
} from "../api/adminCustomerApi";

const CUSTOMER_LIST_KEY = ["admin-customers"] as const;
const CUSTOMER_STATS_KEY = ["admin-customer-statistics"] as const;
const CUSTOMER_DETAILS_KEY = ["admin-customer"] as const;

export function useAdminCustomers(filters: AdminCustomerFilters) {
  return useQuery({
    queryKey: [...CUSTOMER_LIST_KEY, filters],
    queryFn: () => getAdminCustomers(filters),
  });
}

export function useAdminCustomerStatistics() {
  return useQuery({
    queryKey: CUSTOMER_STATS_KEY,
    queryFn: getAdminCustomerStatistics,
    staleTime: 30_000,
  });
}

export function useAdminCustomer(customerId: string | null) {
  return useQuery({
    queryKey: [...CUSTOMER_DETAILS_KEY, customerId],
    queryFn: async () => {
      if (!customerId) {
        throw new Error("Customer ID is required");
      }

      const response = await getAdminCustomerDetails(customerId);
      return response.data;
    },
    enabled: Boolean(customerId),
  });
}

export function useSetAdminCustomerBlocked() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      customerId,
      isBlocked,
    }: {
      customerId: string;
      isBlocked: boolean;
    }) => setAdminCustomerBlocked(customerId, isBlocked),
    onSuccess: (_response, variables) => {
      queryClient.invalidateQueries({ queryKey: CUSTOMER_LIST_KEY });
      queryClient.invalidateQueries({ queryKey: CUSTOMER_STATS_KEY });
      queryClient.invalidateQueries({
        queryKey: [...CUSTOMER_DETAILS_KEY, variables.customerId],
      });
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] });
    },
  });
}
