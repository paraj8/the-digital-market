import { useQuery } from "@tanstack/react-query";

import { getAddresses } from "../api/addressApi";

export const useAddresses = (options?: {
  enabled?: boolean;
  accountKey?: string;
}) => {
  const enabled = options?.enabled ?? true;
  const accountKey = options?.accountKey ?? "anonymous";
  return useQuery({
    queryKey: ["addresses", accountKey],
    queryFn: getAddresses,
    enabled,
  });
};