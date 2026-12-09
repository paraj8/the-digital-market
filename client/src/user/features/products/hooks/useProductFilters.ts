import {
  useMemo,
  useState,
} from "react";

import {
  useSearchParams,
} from "react-router-dom";

import type { ProductFiltersState } from "../types/filter";

export function useProductFilters() {
  const [searchParams, setSearchParams] =
    useSearchParams();

  const readFiltersFromParams =
    (): ProductFiltersState => {
      const csv =
        (key: string) =>
          searchParams
            .get(key)
            ?.split(",")
            .filter(Boolean) ?? [];
      const numberParam =
        (key: string) => {
          const value =
            searchParams.get(key);
          if (!value) return undefined;
          const parsed =
            Number(value);
          return Number.isFinite(parsed)
            ? parsed
            : undefined;
        };

      return {
        categories: csv("category"),
        brands: csv("brand"),
        ratings: csv("rating"),
        availability:
          searchParams.get("inStock") === "true"
            ? ["true"]
            : [],
        sort: csv("sort"),
        minPrice: numberParam("minPrice"),
        maxPrice: numberParam("maxPrice"),
      };
    };

  /* Search */

  const search =
    searchParams.get("search") ?? "";

  /* Pagination */

  const [page, setPage] =
    useState(1);

  const limit = 12;

  /* Filters */

  const filters =
    readFiltersFromParams();

  const syncParams =
    (nextFilters: ProductFiltersState) => {
      const next =
        new URLSearchParams(searchParams);
      const setCsv =
        (key: string, values: string[]) => {
          if (values.length > 0)
            next.set(key, values.join(","));
          else
            next.delete(key);
        };

      setCsv("category", nextFilters.categories);
      setCsv("brand", nextFilters.brands);
      setCsv("rating", nextFilters.ratings);
      setCsv("sort", nextFilters.sort);

      if (
        nextFilters.availability.includes("true")
      )
        next.set("inStock", "true");
      else
        next.delete("inStock");

      if (nextFilters.minPrice !== undefined)
        next.set(
          "minPrice",
          String(nextFilters.minPrice)
        );
      else
        next.delete("minPrice");

      if (nextFilters.maxPrice !== undefined)
        next.set(
          "maxPrice",
          String(nextFilters.maxPrice)
        );
      else
        next.delete("maxPrice");

      setSearchParams(next);
    };

  /* Update one filter */

  const updateFilter = <
    K extends keyof ProductFiltersState
  >(
    key: K,
    value: ProductFiltersState[K]
  ) => {
    setPage(1);
    const next = {
      ...filters,
      [key]: value,
    };
    syncParams(next);
  };

  /* Update price */

  const updatePrice = (
    minPrice?: number,
    maxPrice?: number
  ) => {
    setPage(1);
    const next = {
      ...filters,
      minPrice,
      maxPrice,
    };
    syncParams(next);
  };

  /* Reset */

  const clearFilters = () => {
    setPage(1);
    const next = {
      categories: [],
      brands: [],
      ratings: [],
      availability: [],
      sort: [],
      minPrice: undefined,
      maxPrice: undefined,
    };
    syncParams(next);
  };

  const applyFilters =
    (nextFilters: ProductFiltersState) => {
      setPage(1);
      syncParams(nextFilters);
  };

  /* Backend Query */

  const query = useMemo(() => {
    return {
      page,
      limit,

      search:
        search.trim() || undefined,

      category:
        filters.categories.length > 0
          ? filters.categories.join(",")
          : undefined,

      brand:
        filters.brands.length > 0
          ? filters.brands.join(",")
          : undefined,

      rating:
        filters.ratings.length > 0
          ? filters.ratings.join(",")
          : undefined,

      inStock:
        filters.availability.includes(
          "true"
        )
          ? true
          : undefined,

      sort:
        filters.sort.length > 0
          ? filters.sort[0]
          : undefined,

      minPrice:
        filters.minPrice,

      maxPrice:
        filters.maxPrice,
    };
  }, [
    page,
    limit,
    search,
    filters,
  ]);

  return {
    /* state */

    search,

    page,

    limit,

    filters,

    query,

    /* actions */

    setPage,

    updateFilter,

    updatePrice,

    clearFilters,
    applyFilters,
  };
}