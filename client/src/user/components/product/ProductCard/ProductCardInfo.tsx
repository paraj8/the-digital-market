import { FiStar } from "react-icons/fi";

import type { Product } from "../../../../shared/types/product";

interface ProductCardInfoProps {
  product: Product;
}

function ProductCardInfo({
  product,
}: ProductCardInfoProps) {
  const activeVariants =
    product.variants?.filter((variant) => variant.isActive) ?? [];
  const hasAvailableVariant = activeVariants.some(
    (variant) =>
      !product.trackInventory ||
      product.allowBackorder ||
      variant.stock > 0
  );
  const isAvailable = product.hasVariants
    ? hasAvailableVariant
    : !product.trackInventory ||
      product.allowBackorder ||
      product.stock > 0;
  const isBackorder =
    product.allowBackorder &&
    (product.hasVariants
      ? activeVariants.length > 0 &&
        activeVariants.every((variant) => variant.stock <= 0)
      : product.stock <= 0);

  return (
    <>
      <h3
        className="
          line-clamp-2
          text-xs
          md:text-sm
          font-medium
        "
      >
        {product.title}
      </h3>

      {product.brand && (
        <p className="mt-1 text-[10px] text-slate-400 md:mt-2 md:text-xs">
          {product.brand}
        </p>
      )}

      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1 text-amber-400">
          <FiStar size={13} className="fill-current" />
          {product.ratingsCount > 0
            ? `${product.ratingsAverage.toFixed(1)} (${product.ratingsCount})`
            : "No ratings"}
        </span>
        <span
          className={
            isAvailable
              ? "text-emerald-400"
              : "text-red-400"
          }
        >
          {isBackorder
            ? "Backorder"
            : product.hasVariants && isAvailable
              ? "Options available"
              : isAvailable
                ? "In stock"
                : "Out of stock"}
        </span>
      </div>
    </>
  );
}

export default ProductCardInfo;