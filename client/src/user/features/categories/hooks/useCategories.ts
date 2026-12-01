import { useQuery } from "@tanstack/react-query";
import { getCategories } from "../api/categoryApi";

export const useCategories = (enabled = true) => {
  return useQuery({
    queryKey: ["categories"],
    queryFn: getCategories,
    staleTime: 1000 * 60 * 5,
    enabled,
  });
};