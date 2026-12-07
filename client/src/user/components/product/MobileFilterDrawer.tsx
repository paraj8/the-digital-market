import {
  useEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { FiFilter, FiX } from "react-icons/fi";

import type {
  FilterOptions,
  ProductFiltersState,
} from "../../features/products/types/filter";
import { getActiveFilterCount } from "./filterUtils";

interface MobileFilterDrawerProps {
  open: boolean;
  options?: FilterOptions;
  filters: ProductFiltersState;
  onClose: () => void;
  onApply: (filters: ProductFiltersState) => void;
}

type FilterSection =
  | "categories"
  | "brands"
  | "price"
  | "rating"
  | "availability"
  | "sort";

const EMPTY_FILTERS: ProductFiltersState = {
  categories: [],
  brands: [],
  ratings: [],
  availability: [],
  sort: [],
  minPrice: undefined,
  maxPrice: undefined,
};

function MobileFilterDrawer({
  open,
  options,
  filters,
  onClose,
  onApply,
}: MobileFilterDrawerProps) {
  const [draft, setDraft] =
    useState<ProductFiltersState>(filters);
  const [section, setSection] =
    useState<FilterSection>("categories");
  const [search, setSearch] =
    useState("");

  useEffect(() => {
    if (!open) return;

    const previousOverflow =
      document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown =
      (event: KeyboardEvent) => {
        if (event.key === "Escape")
          onClose();
      };
    const handlePopState =
      () => onClose();

    window.addEventListener(
      "keydown",
      handleKeyDown
    );
    window.addEventListener(
      "popstate",
      handlePopState
    );

    return () => {
      document.body.style.overflow =
        previousOverflow;
      window.removeEventListener(
        "keydown",
        handleKeyDown
      );
      window.removeEventListener(
        "popstate",
        handlePopState
      );
    };
  }, [open, onClose]);

  const toggleArrayValue =
    (
      key:
        | "categories"
        | "brands"
        | "ratings"
        | "availability"
        | "sort",
      value: string
    ) => {
      setDraft((current) => {
        const selected =
          current[key];
        const next =
          selected.includes(value)
            ? selected.filter(
                (item) => item !== value
              )
            : [...selected, value];
        return {
          ...current,
          [key]: next,
        };
      });
    };

  const counts: Record<FilterSection, number> = {
    categories: draft.categories.length,
    brands: draft.brands.length,
    price:
      draft.minPrice !== undefined ||
      draft.maxPrice !== undefined
        ? 1
        : 0,
    rating: draft.ratings.length,
    availability: draft.availability.length,
    sort: draft.sort.length,
  };

  const filteredCategories =
    useMemo(
      () =>
        (options?.categories ?? []).filter(
          (category) =>
            category.name
              .toLowerCase()
              .includes(search.toLowerCase())
        ),
      [options?.categories, search]
    );

  const filteredBrands =
    useMemo(
      () =>
        (options?.brands ?? []).filter(
          (brand) =>
            brand
              .toLowerCase()
              .includes(search.toLowerCase())
        ),
      [options?.brands, search]
    );

  if (!open) return null;

  const sections:
    Array<{ key: FilterSection; label: string }> =
      [
        { key: "categories", label: "Categories" },
        { key: "brands", label: "Brand" },
        { key: "price", label: "Price" },
        { key: "rating", label: "Rating" },
        { key: "availability", label: "Availability" },
        { key: "sort", label: "Sort By" },
      ];

  const renderCheckboxList =
    (
      values: Array<{ label: string; value: string }>,
      key:
        | "categories"
        | "brands"
        | "ratings"
        | "availability"
        | "sort"
    ) =>
      values.map((item) => (
        <label
          key={item.value}
          className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-white/5"
        >
          <input
            type={key === "ratings" || key === "availability" || key === "sort"
              ? "radio"
              : "checkbox"}
            checked={draft[key].includes(item.value)}
            onChange={() => {
              if (
                key === "ratings" ||
                key === "availability" ||
                key === "sort"
              ) {
                setDraft((current) => ({
                  ...current,
                  [key]: [item.value],
                }));
              } else {
                toggleArrayValue(key, item.value);
              }
            }}
            className="h-4 w-4 accent-violet-600"
          />
          <span>{item.label}</span>
        </label>
      ));

  const renderRightPane = () => {
    if (section === "categories" || section === "brands") {
      const values =
        section === "categories"
          ? filteredCategories.map((item) => ({
              label: item.name,
              value: item._id,
            }))
          : filteredBrands.map((brand) => ({
              label: brand,
              value: brand,
            }));

      return (
        <>
          <input
            type="search"
            value={search}
            onChange={(event) =>
              setSearch(event.target.value)
            }
            placeholder={`Search ${section === "categories" ? "categories" : "brands"}...`}
            className="mb-2 h-10 w-full rounded-lg border border-white/10 bg-[#1b2436] px-3 text-sm outline-none focus:border-violet-500"
          />
          <div className="overflow-y-auto">
            {values.length > 0
              ? renderCheckboxList(
                  values,
                  section
                )
              : (
                <p className="py-6 text-center text-xs text-slate-400">
                  No options found
                </p>
              )}
          </div>
        </>
      );
    }

    if (section === "price") {
      const min =
        options?.priceRange.min ?? 0;
      const max =
        options?.priceRange.max ?? 0;

      return (
        <div className="space-y-3">
          <label className="block text-xs text-slate-400">
            Minimum
            <input
              type="number"
              value={draft.minPrice ?? ""}
              min={min}
              max={draft.maxPrice ?? max}
              onChange={(event) => {
                const value =
                  event.target.value === ""
                    ? undefined
                    : Number(event.target.value);
                setDraft((current) => ({
                  ...current,
                  minPrice: value,
                }));
              }}
              className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#1b2436] px-3 text-sm outline-none"
            />
          </label>
          <label className="block text-xs text-slate-400">
            Maximum
            <input
              type="number"
              value={draft.maxPrice ?? ""}
              min={draft.minPrice ?? min}
              max={max}
              onChange={(event) => {
                const value =
                  event.target.value === ""
                    ? undefined
                    : Number(event.target.value);
                setDraft((current) => ({
                  ...current,
                  maxPrice: value,
                }));
              }}
              className="mt-1 h-10 w-full rounded-lg border border-white/10 bg-[#1b2436] px-3 text-sm outline-none"
            />
          </label>
          {draft.minPrice !== undefined &&
            draft.maxPrice !== undefined &&
            draft.minPrice > draft.maxPrice && (
              <p className="text-xs text-red-400">
                Minimum price cannot exceed maximum price.
              </p>
            )}
        </div>
      );
    }

    if (section === "rating") {
      return renderCheckboxList(
        (options?.ratings ?? []).map((rating) => ({
          label: `${rating} stars and above`,
          value: String(rating),
        })),
        "ratings"
      );
    }

    if (section === "availability") {
      return renderCheckboxList(
        [{ label: "In Stock", value: "true" }],
        "availability"
      );
    }

    return renderCheckboxList(
      (options?.sortOptions ?? []).map((sort) => ({
        label: sort.label,
        value: sort.value,
      })),
      "sort"
    );
  };

  const validPriceRange =
    draft.minPrice === undefined ||
    draft.maxPrice === undefined ||
    draft.minPrice <= draft.maxPrice;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end bg-black/60 md:hidden"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget)
          onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Product filters"
        className="flex h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-white/10 bg-[#0f172a] pb-[env(safe-area-inset-bottom)]"
      >
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/10 px-4">
          <div className="flex items-center gap-2 font-semibold">
            <FiFilter />
            <span>Filters ({getActiveFilterCount(draft)})</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close filters"
            className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-white/5"
          >
            <FiX size={20} />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-[35%_65%]">
          <nav
            aria-label="Filter properties"
            className="overflow-y-auto border-r border-white/10 bg-[#121826] p-1"
          >
            {sections.map((item) => (
              <button
                type="button"
                key={item.key}
                onClick={() => {
                  setSection(item.key);
                  setSearch("");
                }}
                className={`flex min-h-11 w-full items-center justify-between px-2 text-left text-xs ${
                  section === item.key
                    ? "border-l-2 border-violet-500 bg-violet-500/10 font-semibold text-violet-300"
                    : "text-slate-300"
                }`}
              >
                <span>{item.label}</span>
                {counts[item.key] > 0 && (
                  <span className="rounded-full bg-violet-600 px-1.5 py-0.5 text-[10px] text-white">
                    {counts[item.key]}
                  </span>
                )}
              </button>
            ))}
          </nav>
          <div className="min-h-0 overflow-y-auto p-3">
            {renderRightPane()}
          </div>
        </div>

        <footer className="flex h-16 shrink-0 items-center justify-between border-t border-white/10 bg-[#0f172a] px-3">
          <button
            type="button"
            onClick={() => setDraft(EMPTY_FILTERS)}
            className="h-11 rounded-xl border border-white/10 px-4 text-sm"
          >
            Clear All
          </button>
          <button
            type="button"
            disabled={!validPriceRange}
            onClick={() => onApply(draft)}
            className="h-11 rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            Apply Filters
          </button>
        </footer>
      </section>
    </div>,
    document.body
  );
}

export default MobileFilterDrawer;
