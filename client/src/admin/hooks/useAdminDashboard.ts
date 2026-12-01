import { useQuery } from "@tanstack/react-query";
import { getAdminDashboard } from "../api/adminDashboardApi";

export function useAdminDashboard() {
  return useQuery({
    queryKey: ["admin-dashboard"],
    queryFn: getAdminDashboard,
    staleTime: 30_000,
  });
}
