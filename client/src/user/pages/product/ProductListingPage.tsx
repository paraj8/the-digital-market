import ProductFilterBar from "../../components/product/ProductFilterBar";
import { useSearchParams } from "react-router-dom";

import ProductGrid from "../../components/product/ProductGrid";
import ProductPagination from "../../components/product/ProductPagination";
import MobileFilterDrawer from "../../components/product/MobileFilterDrawer";
import { getActiveFilterCount } from "../../components/product/filterUtils";
import { useState } from "react";
import { FiFilter } from "react-icons/fi";

import { useProducts } from "../../features/products/hooks/useProducts";
import { useFilterOptions } from "../../features/products/hooks/useFilterOptions";
import { useProductFilters } from "../../features/products/hooks/useProductFilters";

type ArrayFilterKey =
  | "categories"
  | "brands"
  | "ratings"
  | "availability"
  | "sort";

function ProductListingPage() {
  const [searchParams] = useSearchParams();
  const categoryParam = searchParams.get("category") ?? "";
  return <ProductListingContent key={categoryParam} />;
}

function ProductListingContent() {
  const [searchParams] = useSearchParams();
  const search = searchParams.get("search") ?? "";

  const {
    query,
    filters,
    page,
    setPage,
    updateFilter,
    updatePrice,
    clearFilters,
    applyFilters,
  } = useProductFilters();
  const [filterDrawerOpen, setFilterDrawerOpen] =
    useState(false);

  const {
    data: productData,
    isLoading,
    error,
  } = useProducts({
    ...query,
    search: search.trim() || undefined,
  });

  const {
    data: filterOptions,
  } = useFilterOptions();

const removeFilter = (
  key: ArrayFilterKey,
  value: string
) => {
  updateFilter(
    key,
    filters[key].filter(
      (item) => item !== value
    )
  );
};

  const products =
    productData?.data ?? [];

  const pagination =
    productData?.pagination;

  const totalProducts =
    pagination?.total ??
    products.length;

return (
<section className="mx-auto max-w-screen-2xl px-2 py-3 md:px-6 md:py-8">

    {/* Filters */}

<div className="hidden md:block">
  <ProductFilterBar
  options={filterOptions}
  filters={filters}
  page={page}
  limit={query.limit ?? 12}
  totalProducts={totalProducts}
  currentCount={products.length}
  onFilterChange={(key, values) =>
    updateFilter(key, values as never)
  }
  onPriceChange={updatePrice}
  onRemoveFilter={removeFilter}
  onClearFilters={clearFilters}
/>
  </div>

  <div className="mb-2 flex h-10 items-center justify-between md:hidden">
    <p className="min-w-0 truncate text-xs text-slate-400">
      {totalProducts === 0
        ? "Showing 0 of 0 products"
        : `Showing ${(page - 1) * (query.limit ?? 12) + 1}-${Math.min(
            page * (query.limit ?? 12),
            totalProducts
          )} of ${totalProducts} products`}
    </p>
    <button
      type="button"
      onClick={() => setFilterDrawerOpen(true)}
      className="ml-2 flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-[#121826] px-3 text-xs font-medium"
      aria-label={`Open filters, ${getActiveFilterCount(filters)} active`}
    >
      <FiFilter size={15} />
      <span>Filters</span>
      {getActiveFilterCount(filters) > 0 && (
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-600 px-1 text-[10px] text-white">
          {getActiveFilterCount(filters)}
        </span>
      )}
    </button>
  </div>

  <MobileFilterDrawer
    key={filterDrawerOpen ? "open" : "closed"}
    open={filterDrawerOpen}
    options={filterOptions}
    filters={filters}
    onClose={() => setFilterDrawerOpen(false)}
    onApply={(draft) => {
      applyFilters(draft);
      setFilterDrawerOpen(false);
    }}
  />

    {/* Products */}

    <ProductGrid
      products={products}
      loading={isLoading}
      error={!!error}
    />

    {/* Pagination */}

    {pagination && (
      <div className="mt-10">
        <ProductPagination
          page={page}
          totalPages={pagination.totalPages}
          onPageChange={setPage}
        />
      </div>
    )}
  </section>
);
}

export default ProductListingPage;