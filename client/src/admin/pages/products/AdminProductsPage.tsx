import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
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
import { buildAdminProductFormData } from "../../api/adminProductApi";
import { useAllActiveAdminWarehouses } from "../../hooks/useAdminWarehouses";

import type { Product } from "../../../shared/types/product";
import type { AdminProduct } from "./components/productEditor/types";

function AdminProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const createRequested = searchParams.get("create") === "true";
  const [isArrangementMode, setIsArrangementMode] =
    useState(false);
  const requestedSection = searchParams.get("section");
  const initialSection =
    requestedSection === "shipping-readiness" ||
    requestedSection === "shipping-measurements" ||
    requestedSection === "shipping-packaging"
      ? requestedSection
      : "products";
  const [activeSection, setActiveSection] =
    useState<
      | "products"
      | "shipping-readiness"
      | "shipping-measurements"
      | "shipping-packaging"
    >(initialSection);

  /* ===================================== */
  /* MODAL STATE */
  /* ===================================== */

  const [isViewModalOpen, setIsViewModalOpen] =
  useState(false);

const [viewProductId, setViewProductId] =
  useState<string | null>(null);

  const [isProductModalOpenState, setIsProductModalOpenState] =
    useState(false);
  const setIsProductModalOpen = setIsProductModalOpenState;

  const [isDeleteModalOpen, setIsDeleteModalOpen] =
    useState(false);

  const [selectedProduct, setSelectedProduct] =
    useState<Product | null>(null);

  const [formModeState, setFormMode] =
    useState<"create" | "edit">("create");
  const isProductModalOpen = isProductModalOpenState || createRequested;
  const formMode = createRequested ? "create" : formModeState;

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
      ? selectedProduct?._id ?? null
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
    setFormMode("create");
    setIsProductModalOpen(true);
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

  const handleEditProduct = (
    product: Product
  ) => {
    setSelectedProduct(product);
    setFormMode("edit");
    setIsProductModalOpen(true);
  };

  /* ===================================== */
  /* DELETE PRODUCT */
  /* ===================================== */

  const handleDeleteProduct = (
    product: Product
  ) => {
    setSelectedProduct(product);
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
    } catch {
      /*
       * Keep modal open on error.
       */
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

    setIsProductModalOpen(false);
    setSelectedProduct(null);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("create");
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
    remainingExistingImages: Product["images"]
  ) => {
    const formData = buildAdminProductFormData(
      form,
      formMode === "edit" ? remainingExistingImages : [],
      files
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

      else if (
        formMode === "edit" &&
        selectedProduct?._id
      ) {
        await updateProductMutation.mutateAsync({
          id: selectedProduct._id,
          data: formData,
        });
      }

      /* ===================================== */
      /* CLOSE AFTER SUCCESS */
      /* ===================================== */

      setIsProductModalOpen(false);
      setSelectedProduct(null);
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("create");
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
      role="tablist"
      aria-label="Product management sections"
      className="flex flex-wrap gap-2"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeSection === "shipping-readiness"}
        onClick={() => setActiveSection("shipping-readiness")}
        className={`min-h-11 rounded-lg px-4 text-sm font-medium ${
          activeSection === "shipping-readiness"
            ? "bg-violet-600 text-white"
            : "border border-white/10 text-gray-300 hover:bg-white/5"
        }`}
      >
        Shipping Overview
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeSection === "shipping-packaging"}
        onClick={() => setActiveSection("shipping-packaging")}
        className={`min-h-11 rounded-lg px-4 text-sm font-medium ${
          activeSection === "shipping-packaging"
            ? "bg-violet-600 text-white"
            : "border border-white/10 text-gray-300 hover:bg-white/5"
        }`}
      >
        Packaging Profiles
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeSection === "products"}
        onClick={() => setActiveSection("products")}
        className={`min-h-11 rounded-lg px-4 text-sm font-medium ${
          activeSection === "products"
            ? "bg-violet-600 text-white"
            : "border border-white/10 text-gray-300 hover:bg-white/5"
        }`}
      >
        Products
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeSection === "shipping-measurements"}
        onClick={() => setActiveSection("shipping-measurements")}
        className={`min-h-11 rounded-lg px-4 text-sm font-medium ${
          activeSection === "shipping-measurements"
            ? "bg-violet-600 text-white"
            : "border border-white/10 text-gray-300 hover:bg-white/5"
        }`}
      >
        Shipping Measurements
      </button>
    </div>

    {activeSection === "shipping-readiness" ? (
      <ShippingReadinessPanel />
    ) : activeSection === "shipping-measurements" ? (
      <ShippingMeasurementsPanel />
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