import { useQuery } from "@tanstack/react-query";
import { getOrderTracking } from "../api/orderApi";

export const useOrderTracking = (orderId: string | undefined) =>
  useQuery({
    queryKey: ["order-tracking", orderId],
    queryFn: () => getOrderTracking(orderId!),
    enabled: Boolean(orderId),
  });
