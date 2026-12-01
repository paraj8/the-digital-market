import { createElement, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiArrowRight, FiRefreshCw } from "react-icons/fi";

import { useCategories } from "../../features/categories/hooks/useCategories";
import type { Category } from "../../../shared/types/category";
import { getCategoryIcon } from "../../../shared/utils/categoryIcons";

interface CategoryCardProps {
  category: Category;
}

function CategoryCard({ category }: CategoryCardProps) {
  const [imageUnavailable, setImageUnavailable] = useState(false);

  return (
    <Link
      to={`/categories/${category.slug}`}
      className="
        group
        overflow-hidden
        rounded-2xl
        border
        border-white/10
        bg-[#121826]
        transition
        hover:-translate-y-1
        hover:border-violet-500/40
        hover:shadow-lg
        hover:shadow-violet-950/20
      "
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-gradient-to-br from-violet-600/20 via-blue-600/10 to-cyan-500/10">
        {category.image?.url && !imageUnavailable ? (
          <img
            src={category.image.url}
            alt={category.name}
            loading="lazy"
            onError={() => setImageUnavailable(true)}
            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-gray-400">
            Image coming soon
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
        <span className="absolute left-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-black/45 text-white shadow-sm backdrop-blur-sm">
          {createElement(getCategoryIcon(category.icon), {
            size: 18,
            "aria-hidden": true,
          })}
        </span>
      </div>

      <div className="flex min-h-28 items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <h2 className="break-words text-base font-semibold text-white transition group-hover:text-violet-300 sm:text-lg">
            {category.name}
          </h2>
          {category.description && (
            <p className="mt-1 line-clamp-2 text-sm leading-5 text-slate-400">
              {category.description}
            </p>
          )}
        </div>
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-slate-400 transition group-hover:border-violet-500/30 group-hover:bg-violet-500/10 group-hover:text-violet-300">
          <FiArrowRight size={15} />
        </span>
      </div>
    </Link>
  );
}

function AllCategoriesPage() {
  const {
    data: categories,
    isLoading,
    error,
    refetch,
  } = useCategories();

  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Explore All Categories | The Digital Market";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  const activeCategories =
    categories?.filter((category) => category.isActive) ?? [];

  return (
    <main className="mx-auto max-w-screen-2xl px-4 py-8 sm:py-12 lg:px-6">
      <header className="mx-auto mb-8 max-w-3xl text-center sm:mb-10">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-violet-400">
          Find your next favorite
        </p>
        <h1 className="mt-3 text-3xl font-bold sm:text-4xl">
          Explore All Categories
        </h1>
        <p className="mt-3 text-base leading-7 text-slate-400">
          Browse our collections and discover products selected for every part of your day.
        </p>
      </header>

      {isLoading ? (
        <div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <div
              key={index}
              className="animate-pulse overflow-hidden rounded-2xl border border-white/10 bg-[#121826]"
            >
              <div className="aspect-[4/3] bg-white/5" />
              <div className="space-y-3 p-4">
                <div className="h-5 w-2/3 rounded bg-white/5" />
                <div className="h-3 rounded bg-white/5" />
                <div className="h-3 w-1/2 rounded bg-white/5" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="mx-auto max-w-xl rounded-2xl border border-red-500/20 bg-red-500/10 p-8 text-center">
          <h2 className="text-xl font-semibold">Categories couldn’t be loaded</h2>
          <p className="mt-2 text-slate-400">
            Please check your connection and try again.
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 font-semibold text-white transition hover:bg-violet-500"
          >
            <FiRefreshCw />
            Try again
          </button>
        </div>
      ) : activeCategories.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#121826] px-6 py-12 text-center">
          <h2 className="text-xl font-semibold">No categories are available yet</h2>
          <p className="mt-2 text-slate-400">
            Please check back soon to explore our collections.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
          {activeCategories.map((category) => (
            <CategoryCard
              key={`${category._id}:${category.image?.url ?? ""}`}
              category={category}
            />
          ))}
        </div>
      )}
    </main>
  );
}

export default AllCategoriesPage;
