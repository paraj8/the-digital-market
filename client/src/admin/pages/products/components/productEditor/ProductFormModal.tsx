import { useEffect } from "react";
import type { Product } from "../../../../../shared/types/product";
import type { AdminProduct } from "./types";
import type { AdminWarehouse } from "../../../../api/adminWarehouseApi";
import { X } from "lucide-react";
import ProductForm from "./ProductForm";

interface ProductFormModalProps {
  isOpen: boolean;
  mode: "create" | "edit";
  product?: Product | null;
  isSubmitting?: boolean;
  isLoadingProduct?: boolean;
  productLoadError?: string;

  categories?: {
    _id: string;
    name: string;
  }[];
  warehouses?: AdminWarehouse[];
  isLoadingWarehouses?: boolean;
  warehouseError?: boolean;

  onClose: () => void;

  onSubmit: (
    data: Partial<AdminProduct>,
    files: File[],
    remainingExistingImages: Product["images"],
    imageOrder?: string[]
  ) => Promise<void>;
}

function ProductFormModal({
  isOpen,
  mode,
  product,
  isSubmitting = false,
  isLoadingProduct = false,
  productLoadError,
  categories = [],
  warehouses = [],
  isLoadingWarehouses = false,
  warehouseError = false,
  onClose,
  onSubmit,
}: ProductFormModalProps) {
  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="
        fixed
        inset-0
        z-50
        flex
        items-end
        justify-center
        bg-black/70
        p-0
        backdrop-blur-sm
        sm:items-center
        sm:p-4
      "
    >
      <div
        className="
          flex
          h-screen
          h-[100dvh]
          w-full
          max-w-full
          flex-col
          overflow-hidden
          rounded-none
          border
          border-white/10
          bg-slate-950
          shadow-2xl
          sm:h-[92dvh]
          sm:max-w-7xl
          sm:rounded-2xl
        "
      >
        <div className="flex min-h-0 w-full min-w-0 max-w-full flex-1">
          {isLoadingProduct ? (
            <div className="flex w-full flex-col">
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
                <h2 className="text-base font-semibold text-white">Loading product</h2>
                <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-gray-400">
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
              <div role="status" className="m-4 h-64 animate-pulse rounded-xl bg-white/5">
                <span className="sr-only">Loading product details…</span>
              </div>
            </div>
          ) : productLoadError ? (
            <div className="flex w-full flex-col">
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
                <h2 className="text-base font-semibold text-white">Product unavailable</h2>
                <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-gray-400">
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
              <div className="m-4 space-y-4 rounded-xl border border-red-500/20 bg-red-500/5 p-5">
                <p role="alert" className="text-sm text-red-300">{productLoadError}</p>
              </div>
            </div>
          ) : mode === "edit" && !product ? (
            <div className="flex w-full flex-col">
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
                <h2 className="text-base font-semibold text-white">Loading product</h2>
                <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-gray-400">
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
              <div role="status" className="m-4 h-64 animate-pulse rounded-xl bg-white/5">
                <span className="sr-only">Loading product details…</span>
              </div>
            </div>
          ) : (
            <ProductForm
              key={`${mode}-${product?._id ?? "new"}`}
              product={product}
              mode={mode}
              isSubmitting={isSubmitting}
              categories={categories}
              warehouses={warehouses}
              isLoadingWarehouses={isLoadingWarehouses}
              warehouseError={warehouseError}
              onSubmit={onSubmit}
              onClose={onClose}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export default ProductFormModal;