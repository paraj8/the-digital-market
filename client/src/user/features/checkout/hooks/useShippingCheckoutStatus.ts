import { useQuery } from "@tanstack/react-query";

import { getShippingCheckoutStatus } from "../api/shippingApi";

export function useShippingCheckoutStatus() {
  const query = useQuery({
    queryKey: ["shipping-checkout-status"],
    queryFn: getShippingCheckoutStatus,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: false,
  });

  const available = query.isSuccess && !query.isFetching;

  return {
    ...query,
    enabled: available && query.data.enabled === true,
    available,
  };
}
