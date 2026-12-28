import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { FiPlus, FiShuffle } from "react-icons/fi";
import { isAxiosError } from "axios";
import { toast } from "react-toastify";
import AdminProductsMobile from "./AdminProductsMobile";

import { useAdminProduct } from "../../hooks/useAdminProduct";
import ProductViewModal from "./components/productView/ProductViewModal";

import ProductFormModal from "./components/productEditor/ProductFormModal";
import ProductDeleteModal from "./components/deleteProduct/ProductDeleteModal";
import ProductStats from "./components/ProductStats";
import ProductFilters from "./components/ProductFilters";
import ProductsTable from "./components/ProductsTable";
import ProductArrangementPanel from "./components/ProductArrangementPanel";
import ShippingMeasurementsPanel from "./components/ShippingMeasurementsPanel";
import ShippingReadinessPanel from "./components/ShippingReadinessPanel";
import ShippingPackagingProfilesPanel from "./components/ShippingPackagingProfilesPanel";

import { useProducts } from "../../../user/features/products/hooks/useProducts";
import { useCategories } from "../../../user/features/categories/hooks/useCategories";


import {
  useCreateProduct,
  useDeleteProduct,
  useUpdateProduct,
} from "../../hooks/useAdminProductMutations";
import {
  buildAdminProductFormData,
  getProductDeletionPreview,
  type ProductDeletionPreview,
} from "../../api/adminProductApi";
import { useAllActiveAdminWarehouses } from "../../hooks/useAdminWarehouses";

import type { Product } from "../../../shared/types/product";
import type { AdminProduct } from "./components/productEditor/types";

type AdminProductSection =
  | "products"
  | "shipping-readiness"
  | "shipping-measurements"
  | "shipping-packaging";

const adminProductSections: AdminProductSection[] = [
  "products",
  "shipping-readiness",
  "shipping-measurements",
  "shipping-packaging",
];

function AdminProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const createRequested = searchParams.get("create") === "true";
  const requestedEditId = searchParams.get("edit");
  const editRequested = Boolean(requestedEditId);
  const requestedSection = searchParams.get("section");
  const activeSection: AdminProductSection =
    adminProductSections.includes(requestedSection as AdminProductSection)
      ? (requestedSection as AdminProductSection)
      : "products";
  const sectionTabListRef = useRef<HTMLDivElement>(null);
  const sectionTabRefs = useRef<
    Partial<Record<AdminProductSection, HTMLButtonElement>>
  >({});
  const [isArrangementMode, setIsArrangementMode] =
    useState(false);
  const isProductModalOpen = createRequested || editRequested;
  const formMode = createRequested
    ? "create"
    : editRequested
      ? "edit"
      : "create";

  const navigateToSection = (section: AdminProductSection) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set("section", section);
      return next;
    });
  };

  useEffect(() => {
    const container = sectionTabListRef.current;
    const selectedTab = sectionTabRefs.current[activeSection];
    if (!container || !selectedTab) return;

    const containerRect = container.getBoundingClientRect();
    const tabRect = selectedTab.getBoundingClientRect();
    if (tabRect.left < containerRect.left) {
      container.scrollLeft -= containerRect.left - tabRect.left;
    } else if (tabRect.right > containerRect.right) {
      container.scrollLeft += tabRect.right - containerRect.right;
    }
  }, [activeSection]);

  /* ===================================== */
  /* MODAL STATE */
  /* ===================================== */

  const [isViewModalOpen, setIsViewModalOpen] =
  useState(false);

const [viewProductId, setViewProductId] =
  useState<string | null>(null);

  const [isDeleteModalOpen, setIsDeleteModalOpen] =
    useState(false);

  const [selectedProduct, setSelectedProduct] =
    useState<Product | null>(null);
  const [deletePreview, setDeletePreview] =
    useState<ProductDeletionPreview | null>(null);
  const [deleteError, setDeleteError] = useState("");

  /* ===================================== */
  /* FILTER STATE */
  /* ===================================== */

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] =
    useState("");
  const [statusFilter, setStatusFilter] =
    useState("");

  /* ===================================== */
  /* PRODUCTS */
  /* ===================================== */

  const {
    data,
    isLoading,
    isError,
    error,
  } = useProducts({
    page: 1,
    limit: 50,
    search: search || undefined,
    category: categoryFilter || undefined,
  });

  const products = useMemo(
    () => data?.data ?? [],
    [data?.data]
  );
  
  const {
  data: viewedProduct,
  isLoading: isViewLoading,
} = useAdminProduct(viewProductId);
  const {
    data: editingProduct,
    isLoading: isEditingProductLoading,
    isError: isEditingProductError,
    error: editingProductError,
  } = useAdminProduct(
    isProductModalOpen && formMode === "edit"
      ? requestedEditId ?? selectedProduct?._id ?? null
      : null
  );

  /* ===================================== */
  /* CATEGORIES */
  /* ===================================== */

  const {
    data: categories = [],
  } = useCategories();

  const {
    data: activeWarehouses = [],
    isLoading: areWarehousesLoading,
    isError: areWarehousesError,
  } = useAllActiveAdminWarehouses();

  /* ===================================== */
  /* PRODUCT MUTATIONS */
  /* ===================================== */

  const createProductMutation =
    useCreateProduct();

  const updateProductMutation =
    useUpdateProduct();

  const deleteProductMutation =
    useDeleteProduct();

  /* ===================================== */
  /* FILTERED PRODUCTS */
  /* ===================================== */

  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      if (!statusFilter) {
        return true;
      }

      if (statusFilter === "active") {
        return product.isActive === true;
      }

      if (statusFilter === "inactive") {
        return product.isActive === false;
      }

      if (statusFilter === "low-stock") {
        const threshold =
          product.lowStockThreshold ?? 5;

        return (
          product.stock > 0 &&
          product.stock <= threshold
        );
      }

      if (statusFilter === "out-of-stock") {
        return product.stock === 0;
      }

      return true;
    });
  }, [products, statusFilter]);

  /* ===================================== */
  /* STATISTICS */
  /* ===================================== */

  const totalProducts = products.length;

  const activeProducts = products.filter(
    (product) => product.isActive
  ).length;

  const lowStockProducts =
    products.filter((product) => {
      const threshold =
        product.lowStockThreshold ?? 5;

      return (
        product.stock > 0 &&
        product.stock <= threshold
      );
    }).length;

  const outOfStockProducts =
    products.filter(
      (product) => product.stock === 0
    ).length;

  /* ===================================== */
  /* ADD PRODUCT */
  /* ===================================== */

  const handleAddProduct = () => {
    setSelectedProduct(null);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set("section", "products");
      next.set("create", "true");
      next.delete("edit");
      next.delete("assignments");
      return next;
    });
  };

  /* ===================================== */
  /* VIEW PRODUCT */
  /* ===================================== */

  const handleViewProduct = (
    product: Product
  ) => {
    setViewProductId(product._id);
    setIsViewModalOpen(true);
  };

  const handleCloseViewModal = () => {
  setIsViewModalOpen(false);
  setViewProductId(null);
};

  /* ===================================== */
  /* EDIT PRODUCT */
  /* ===================================== */

  const openProductEditor = (
    productId: string,
    section: AdminProductSection,
    product?: Product
  ) => {
    setSelectedProduct(product ?? null);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set("section", section);
      next.set("edit", productId);
      next.delete("create");
      if (section !== "shipping-packaging") {
        next.delete("assignments");
      }
      return next;
    });
  };

  const handleEditProduct = (product: Product) => {
    openProductEditor(product._id, "products", product);
  };

  const handleEditProductById = (productId: string) => {
    openProductEditor(productId, activeSection);
  };

  /* ===================================== */
  /* DELETE PRODUCT */
  /* ===================================== */

  const handleDeleteProduct = (
    product: Product
  ) => {
    setSelectedProduct(product);
    setDeletePreview(null);
    setDeleteError("");
    void getProductDeletionPreview(product._id)
      .then(setDeletePreview)
      .catch((error) => {
        setDeleteError(
          isAxiosError<{ message?: string }>(error)
            ? error.response?.data?.message ?? "Unable to load deletion dependencies."
            : "Unable to load deletion dependencies."
        );
      });
    setIsDeleteModalOpen(true);
  };

  /* ===================================== */
  /* CLOSE DELETE MODAL */
  /* ===================================== */

  const handleCloseDeleteModal = () => {
    if (deleteProductMutation.isPending) {
      return;
    }

    setIsDeleteModalOpen(false);
    setSelectedProduct(null);
    setDeletePreview(null);
    setDeleteError("");
  };

  /* ===================================== */
  /* CONFIRM DELETE */
  /* ===================================== */

  const handleConfirmDelete = async () => {
    if (!selectedProduct?._id) {
      return;
    }

    try {
      await deleteProductMutation.mutateAsync(
        selectedProduct._id
      );

      setIsDeleteModalOpen(false);
      setSelectedProduct(null);
    } catch (error) {
      setDeleteError(
        isAxiosError<{ message?: string }>(error)
          ? error.response?.data?.message ?? "Unable to delete product."
          : "Unable to delete product."
      );
    }
  };

  /* ===================================== */
  /* CLOSE PRODUCT MODAL */
  /* ===================================== */

  const handleCloseModal = () => {
    if (
      createProductMutation.isPending ||
      updateProductMutation.isPending
    ) {
      return;
    }

    setSelectedProduct(null);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("create");
        next.delete("edit");
        return next;
      },
      { replace: true }
    );
  };

  /* ===================================== */
  /* FORM SUBMIT */
  /* ===================================== */

  const handleFormSubmit = async (
    form: Partial<AdminProduct>,
    files: File[],
    remainingExistingImages: Product["images"],
    imageOrder?: string[]
  ) => {
    if (
      createProductMutation.isPending ||
      updateProductMutation.isPending
    ) {
      return;
    }

    const formData = buildAdminProductFormData(
      form,
      formMode === "edit" ? remainingExistingImages : [],
      files,
      imageOrder
    );

    /* ===================================== */
    /* SUBMIT */
    /* ===================================== */

    try {
      /* ===================================== */
      /* CREATE */
      /* ===================================== */

      if (formMode === "create") {
        await createProductMutation.mutateAsync(
          formData
        );
      }

      /* ===================================== */
      /* EDIT */
      /* ===================================== */

      else if (formMode === "edit") {
        const productId = requestedEditId || selectedProduct?._id;
        if (!productId) {
          throw new Error("The product to update could not be identified.");
        }
        await updateProductMutation.mutateAsync({
          id: productId,
          data: formData,
        });
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ["admin-shipping-packaging-profile-assignments"],
          }),
          queryClient.invalidateQueries({
            queryKey: ["admin-shipping-packaging-profiles"],
          }),
          queryClient.invalidateQueries({
            queryKey: ["admin-shipping-measurements"],
          }),
        ]);
      }

      /* ===================================== */
      /* CLOSE AFTER SUCCESS */
      /* ===================================== */

      setSelectedProduct(null);
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("create");
          next.delete("edit");
          return next;
        },
        { replace: true }
      );
    } catch (error: unknown) {
      const message = isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message ||
          "Failed to save product. Please try again."
        : error instanceof Error
          ? error.message
          : "Failed to save product. Please try again.";
      toast.error(message);
      throw new Error(message, { cause: error });
    }
  };

  /* ===================================== */
  /* CLEAR FILTERS */
  /* ===================================== */

  const handleClearFilters = () => {
    setSearch("");
    setCategoryFilter("");
    setStatusFilter("");
  };

  /* ===================================== */
  /* SUBMITTING STATE */
  /* ===================================== */

  const isSubmitting =
    createProductMutation.isPending ||
    updateProductMutation.isPending;

  if (isArrangementMode) {
    return (
      <ProductArrangementPanel
        categories={categories}
        onCancel={() => setIsArrangementMode(false)}
      />
    );
  }

  /* ===================================== */
  /* RENDER */
  /* ===================================== */

  return (

  <div className="space-y-6">

    <div
      ref={sectionTabListRef}
      role="tablist"
      aria-label="Product management sections"
      className="flex min-w-0 max-w-full gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <button
        ref={(element) => {
          if (element) sectionTabRefs.current["shipping-readiness"] = element;
        }}
        type="button"
        role="tab"
        aria-selected={activeSection === "shipping-readiness"}
        onClick={() => navigateToSection("shipping-readiness")}
        className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-4 text-sm font-medium ${
          activeSection === "shipping-readiness"
            ? "bg-violet-600 text-white"
            : "border border-white/10 text-gray-300 hover:bg-white/5"
        }`}
      >
        Shipping Overview
      </button>
      <button
        ref={(element) => {
          if (element) sectionTabRefs.current["shipping-packaging"] = element;
        }}
        type="button"
        role="tab"
        aria-selected={activeSection === "shipping-packaging"}
        onClick={() => navigateToSection("shipping-packaging")}
        className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-4 text-sm font-medium ${
          activeSection === "shipping-packaging"
            ? "bg-violet-600 text-white"
            : "border border-white/10 text-gray-300 hover:bg-white/5"
        }`}
      >
        Packaging Profiles
      </button>
      <button
        ref={(element) => {
          if (element) sectionTabRefs.current.products = element;
        }}
        type="button"
        role="tab"
        aria-selected={activeSection === "products"}
        onClick={() => navigateToSection("products")}
        className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-4 text-sm font-medium ${
          activeSection === "products"
            ? "bg-violet-600 text-white"
            : "border border-white/10 text-gray-300 hover:bg-white/5"
        }`}
      >
        Products
      </button>
      <button
        ref={(element) => {
          if (element) {
            sectionTabRefs.current["shipping-measurements"] = element;
          }
        }}
        type="button"
        role="tab"
        aria-selected={activeSection === "shipping-measurements"}
        onClick={() => navigateToSection("shipping-measurements")}
        className={`min-h-11 shrink-0 whitespace-nowrap rounded-lg px-4 text-sm font-medium ${
          activeSection === "shipping-measurements"
            ? "bg-violet-600 text-white"
            : "border border-white/10 text-gray-300 hover:bg-white/5"
        }`}
      >
        Shipping Measurements
      </button>
    </div>

    {activeSection === "shipping-readiness" ? (
      <ShippingReadinessPanel onNavigateSection={navigateToSection} />
    ) : activeSection === "shipping-measurements" ? (
      <ShippingMeasurementsPanel
        onOpenProductEditor={handleEditProductById}
      />
    ) : activeSection === "shipping-packaging" ? (
      <ShippingPackagingProfilesPanel />
    ) : (
      <>
    {/* =====================================
        DESKTOP
    ===================================== */}

    <div className="hidden md:block">

      {/* HEADER */}

      <div
        className="
          flex flex-col gap-4
          sm:flex-row
          sm:items-center
          sm:justify-between
        "
      >
        <div>
          <h1 className="text-2xl font-bold text-white">
            Products
          </h1>

          <p className="mt-1 text-sm text-gray-400">
            Manage your store products and
            inventory.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => setIsArrangementMode(true)}
            className="
              inline-flex
              items-center
              justify-center
              gap-2
              rounded-xl
              border border-white/10
              bg-slate-800/70
              px-5
              py-3
              text-sm
              font-semibold
              text-gray-200
              transition
              hover:border-violet-500/40
              hover:bg-slate-800
            "
          >
            <FiShuffle size={17} />
            Arrange Products
          </button>
          <button
            type="button"
            onClick={handleAddProduct}
            className="
              inline-flex
              items-center
              justify-center
              gap-2
              rounded-xl
              bg-violet-600
              px-5
              py-3
              text-sm
              font-semibold
              text-white
              transition
              hover:bg-violet-500
            "
          >
            <FiPlus size={18} />
            Add Product
          </button>
        </div>
      </div>

      {/* STATS */}

      <ProductStats
        total={totalProducts}
        active={activeProducts}
        lowStock={lowStockProducts}
        outOfStock={outOfStockProducts}
      />

      {/* FILTERS */}

      <ProductFilters
        search={search}
        category={categoryFilter}
        status={statusFilter}
        categories={categories}
        onSearchChange={setSearch}
        onCategoryChange={setCategoryFilter}
        onStatusChange={setStatusFilter}
        onClear={handleClearFilters}
      />

      {/* ERROR */}

      {isError && (
        <div
          className="
            rounded-2xl
            border border-red-500/20
            bg-red-500/5
            p-6
            text-center
          "
        >
          <p className="text-sm text-red-400">
            {error instanceof Error
              ? error.message
              : "Failed to load products."}
          </p>
        </div>
      )}

      {/* PRODUCTS TABLE */}

      {!isError && (
        <ProductsTable
          products={filteredProducts}
          isLoading={isLoading}
          onView={handleViewProduct}
          onEdit={handleEditProduct}
          onDelete={handleDeleteProduct}
        />
      )}

    </div>

    {/* =====================================
        MOBILE
    ===================================== */}

    <div className="block md:hidden">

      {isError ? (
        <div
          className="
            rounded-2xl
            border border-red-500/20
            bg-red-500/5
            p-6
            text-center
          "
        >
          <p className="text-sm text-red-400">
            {error instanceof Error
              ? error.message
              : "Failed to load products."}
          </p>
        </div>
      ) : (
        <AdminProductsMobile
          products={filteredProducts}
          isLoading={isLoading}
          search={search}
          category={categoryFilter}
          status={statusFilter}
          categories={categories}
          total={totalProducts}
          active={activeProducts}
          lowStock={lowStockProducts}
          outOfStock={outOfStockProducts}
          onSearchChange={setSearch}
          onCategoryChange={setCategoryFilter}
          onStatusChange={setStatusFilter}
          onClear={handleClearFilters}
          onArrange={() => setIsArrangementMode(true)}
          onAdd={handleAddProduct}
          onView={handleViewProduct}
          onEdit={handleEditProduct}
          onDelete={handleDeleteProduct}
        />
      )}

    </div>

      </>
    )}

    {/* =====================================
        MODALS
    ===================================== */}

    <ProductViewModal
      isOpen={isViewModalOpen}
      product={viewedProduct ?? null}
      isLoading={isViewLoading}
      onClose={handleCloseViewModal}
    />

    <ProductFormModal
      isOpen={isProductModalOpen}
      mode={formMode}
      product={
        formMode === "edit"
          ? editingProduct ?? null
          : null
      }
      isLoadingProduct={isEditingProductLoading}
      productLoadError={
        isEditingProductError
          ? isAxiosError<{ message?: string }>(editingProductError)
            ? editingProductError.response?.data?.message ??
              "Failed to load product details."
            : editingProductError instanceof Error
              ? editingProductError.message
              : "Failed to load product details."
          : undefined
      }
      categories={categories}
      warehouses={activeWarehouses}
      isLoadingWarehouses={areWarehousesLoading}
      warehouseError={areWarehousesError}
      isSubmitting={isSubmitting}
      onClose={handleCloseModal}
      onSubmit={handleFormSubmit}
    />

    <ProductDeleteModal
      isOpen={isDeleteModalOpen}
      product={selectedProduct}
      preview={deletePreview}
      error={deleteError}
      isDeleting={
        deleteProductMutation.isPending
      }
      onClose={handleCloseDeleteModal}
      onConfirm={handleConfirmDelete}
    />

  </div>
);
}

export default AdminProductsPage;