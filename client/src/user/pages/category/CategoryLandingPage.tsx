import { createElement, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { FiArrowLeft, FiArrowRight, FiRefreshCw } from "react-icons/fi";

import ProductCard from "../../components/product/ProductCard";
import ProductCardSkeleton from "../../components/common/ProductCardSkeleton";
import { useCategories } from "../../features/categories/hooks/useCategories";
import { useProducts } from "../../features/products/hooks/useProducts";
import type { Category } from "../../../shared/types/category";
import { getCategoryIcon } from "../../../shared/utils/categoryIcons";

function CategoryLandingPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const {
    data: categories,
    isLoading: categoriesLoading,
    error: categoriesError,
    refetch: refetchCategories,
  } = useCategories();
  const category = categories?.find(
    (item: Category) => item.slug === slug && item.isActive
  );
  const {
    data: productData,
    isLoading: productsLoading,
    error: productsError,
    refetch: refetchProducts,
  } = useProducts(
    { category: category?._id, limit: 8 },
    Boolean(category)
  );
  const [failedImageKey, setFailedImageKey] = useState<string | null>(null);
  const imageKey = category
    ? `${category.slug}:${category.image?.url ?? ""}`
    : "";
  const imageUnavailable = failedImageKey === imageKey;

  useEffect(() => {
    if (!category) {
      return;
    }

    const previousTitle = document.title;
    document.title = `${category.name} | The Digital Market`;
    return () => {
      document.title = previousTitle;
    };
  }, [category]);

  const products = productData?.data ?? [];
  const productCount = productData?.pagination.total ?? products.length;

  if (categoriesLoading) {
    return (
      <section className="mx-auto max-w-screen-2xl px-4 py-10 lg:px-6">
        <div className="animate-pulse space-y-8">
          <div className="h-72 rounded-3xl bg-[#121826] sm:h-96" />
          <div className="h-8 w-56 rounded bg-[#121826]" />
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, index) => (
              <ProductCardSkeleton key={index} />
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (categoriesError) {
    return (
      <section className="mx-auto max-w-screen-2xl px-4 py-20 text-center lg:px-6">
        <div className="mx-auto max-w-xl rounded-3xl border border-white/10 bg-[#121826] p-8">
          <h1 className="text-2xl font-semibold">We couldn’t load this category</h1>
          <p className="mt-3 text-slate-400">
            Please check your connection and try again.
          </p>
          <button
            type="button"
            onClick={() => void refetchCategories()}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-semibold text-white transition hover:bg-violet-500"
          >
            <FiRefreshCw />
            Try again
          </button>
        </div>
      </section>
    );
  }

  if (!category) {
    return (
      <section className="mx-auto max-w-screen-2xl px-4 py-20 text-center lg:px-6">
        <div className="mx-auto max-w-xl rounded-3xl border border-white/10 bg-[#121826] p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-violet-400">
            Category not found
          </p>
          <h1 className="mt-3 text-3xl font-bold">This collection isn’t available</h1>
          <p className="mt-3 text-slate-400">
            It may have moved or is no longer available. Explore our categories from the home page.
          </p>
          <Link
            to="/"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-semibold text-white transition hover:bg-violet-500"
          >
            <FiArrowLeft />
            Back to home
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-screen-2xl px-4 py-6 sm:py-10 lg:px-6">
      <section className="relative isolate flex min-h-[320px] overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-violet-950 via-slate-900 to-[#0B0F19] sm:min-h-[400px]">
        {category.image?.url && !imageUnavailable && (
          <img
            key={category.image.url}
            src={category.image.url}
            alt={category.name}
            onError={() => setFailedImageKey(imageKey)}
            className="absolute inset-0 -z-20 h-full w-full object-cover object-center"
          />
        )}
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#0B0F19]/95 via-[#0B0F19]/75 to-[#0B0F19]/20" />
        <div className="flex w-full flex-col items-start justify-center p-6 sm:p-10 lg:max-w-3xl lg:p-14">
          <span className="inline-flex items-center gap-2 rounded-full border border-violet-300/30 bg-violet-500/15 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-violet-200">
            {createElement(getCategoryIcon(category.icon), {
              size: 15,
              "aria-hidden": true,
            })}
            Explore the collection
          </span>
          <h1 className="mt-5 max-w-full break-words text-4xl font-bold leading-tight text-white sm:text-5xl lg:text-6xl">
            {category.name}
          </h1>
          {category.description && (
            <p className="mt-4 max-w-2xl text-base leading-7 text-slate-200 sm:text-lg">
              {category.description}
            </p>
          )}
          <button
            type="button"
            onClick={() => navigate(`/products?category=${category._id}`)}
            className="mt-7 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-semibold text-white shadow-lg shadow-violet-950/30 transition hover:bg-violet-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400"
          >
            View all products
            <FiArrowRight />
          </button>
        </div>
      </section>

      <section className="py-10 sm:py-14">
        <div className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.16em] text-violet-400">
              Curated for you
            </p>
            <h2 className="mt-2 text-2xl font-bold sm:text-3xl">
              Explore {category.name}
            </h2>
            {!productsLoading && !productsError && (
              <p className="mt-2 text-sm text-slate-400">
                {productCount} {productCount === 1 ? "product" : "products"} in this collection
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => navigate(`/products?category=${category._id}`)}
            className="inline-flex w-fit items-center gap-2 rounded-xl border border-violet-500/40 px-4 py-2.5 font-semibold text-violet-300 transition hover:border-violet-400 hover:bg-violet-500/10"
          >
            View All Products
            <FiArrowRight />
          </button>
        </div>

        {productsLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, index) => (
              <ProductCardSkeleton key={index} />
            ))}
          </div>
        ) : productsError ? (
          <div className="rounded-2xl border border-red-500/20 bg-red-500/10 p-8 text-center">
            <h3 className="text-xl font-semibold">Featured products couldn’t be loaded</h3>
            <p className="mt-2 text-slate-400">Please try again in a moment.</p>
            <button
              type="button"
              onClick={() => void refetchProducts()}
              className="mt-5 inline-flex items-center gap-2 rounded-xl border border-white/15 px-4 py-2.5 font-medium transition hover:bg-white/10"
            >
              <FiRefreshCw />
              Try again
            </button>
          </div>
        ) : products.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#121826] px-6 py-12 text-center">
            <h3 className="text-xl font-semibold">New products are on the way</h3>
            <p className="mt-2 text-slate-400">
              There are no products in this collection just yet. Please check back soon.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {products.map((product) => (
              <ProductCard key={product._id} product={product} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default CategoryLandingPage;
