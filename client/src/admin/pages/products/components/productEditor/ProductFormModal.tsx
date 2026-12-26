import type { Product } from "../../../../../shared/types/product";
import type { AdminProduct } from "./types";
import type { AdminWarehouse } from "../../../../api/adminWarehouseApi";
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
  ) => void;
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
          max-h-[100dvh]
          w-full
          max-w-7xl
          flex-col
          overflow-hidden
          rounded-none
          border
          border-white/10
          bg-slate-950
          shadow-2xl
          sm:max-h-[92dvh]
          sm:rounded-2xl
        "
      >
        {/* Header */}
        <div
          className="
            flex
            shrink-0
            items-center
            justify-between
            border-b
            border-white/10
            px-6
            py-5
          "
        >
          <div>
            <h2 className="text-lg font-semibold text-white">
              {mode === "create"
                ? "Add Product"
                : "Edit Product"}
            </h2>

            <p className="mt-1 text-xs text-gray-400">
              {mode === "create"
                ? "Create a new product for your store."
                : "Update the product information."}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close"
            className="
              flex
              h-9
              w-9
              items-center
              justify-center
              rounded-lg
              border
              border-white/10
              text-gray-400
              transition
              hover:bg-white/5
              hover:text-white
              disabled:cursor-not-allowed
              disabled:opacity-50
            "
          >
            ×
          </button>
        </div>

        {/* Form */}
        <div className="overflow-y-auto px-6 py-6">
          {isLoadingProduct ? (
            <div
              role="status"
              className="h-64 animate-pulse rounded-xl bg-white/5"
            >
              <span className="sr-only">Loading product details…</span>
            </div>
          ) : productLoadError ? (
            <div className="space-y-4 rounded-xl border border-red-500/20 bg-red-500/5 p-5">
              <p role="alert" className="text-sm text-red-300">
                {productLoadError}
              </p>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-white/10 px-4 py-2 text-sm text-gray-200 hover:bg-white/5"
              >
                Close
              </button>
            </div>
          ) : mode === "edit" && !product ? (
            <div
              role="status"
              className="h-64 animate-pulse rounded-xl bg-white/5"
            >
              <span className="sr-only">Loading product details…</span>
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