import type { ProductFiltersState } from "../../features/products/types/filter";

export function getActiveFilterCount(
  filters: ProductFiltersState
) {
  return (
    filters.categories.length +
    filters.brands.length +
    filters.ratings.length +
    filters.availability.length +
    filters.sort.length +
    (filters.minPrice !== undefined ||
    filters.maxPrice !== undefined
      ? 1
      : 0)
  );
}
