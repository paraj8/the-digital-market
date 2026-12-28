import { adminApi as api } from "../../api/axios";
import { normalizeTags } from "../pages/products/components/productEditor/tagUtils";
import type { Product } from "../../shared/types/product";
import type { Category } from "../../shared/types/category";

export type ProductArrangementScope = "global" | "category";

export interface ArrangedProduct extends Product {
  position: number;
}

export interface ProductArrangement {
  scope: {
    type: ProductArrangementScope;
    categoryId?: string;
  };
  category: Pick<Category, "_id" | "name" | "slug"> | null;
  revision: number;
  products: ArrangedProduct[];
  total: number;
}

interface ProductArrangementPageResponse {
  success: boolean;
  data: ProductArrangement;
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface SaveProductArrangementRequest {
  scope: ProductArrangementScope;
  categoryId?: string;
  expectedRevision: number;
  productIds: string[];
}

interface SaveProductArrangementResponse {
  success: boolean;
  message: string;
  data: {
    scope: {
      type: ProductArrangementScope;
      categoryId?: string;
    };
    revision: number;
    total: number;
  };
}

const ARRANGEMENT_PAGE_SIZE = 100;
const ARRANGEMENT_LOAD_ATTEMPTS = 3;

const getProductArrangementPage = async (
  scope: ProductArrangementScope,
  categoryId: string | undefined,
  page: number
): Promise<ProductArrangementPageResponse> => {
  const response = await api.get<ProductArrangementPageResponse>(
    "/admin/products/arrangements",
    {
      params: {
        scope,
        ...(scope === "category" ? { categoryId } : {}),
        page,
        limit: ARRANGEMENT_PAGE_SIZE,
      },
    }
  );

  return response.data;
};

const waitBeforeRetry = (attempt: number) =>
  new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));

export const getCompleteProductArrangement = async (
  scope: ProductArrangementScope,
  categoryId?: string
): Promise<ProductArrangement> => {
  let lastConsistencyError = "The arrangement changed while it was loading.";

  for (let attempt = 0; attempt < ARRANGEMENT_LOAD_ATTEMPTS; attempt += 1) {
    const firstPage = await getProductArrangementPage(
      scope,
      categoryId,
      1
    );
    const expectedRevision = firstPage.data.revision;
    const expectedTotal = firstPage.data.total;
    const expectedTotalPages = firstPage.pagination.totalPages;
    const pageCount = Math.max(expectedTotalPages, 1);
    const products = [...firstPage.data.products];
    let isConsistent =
      Number.isInteger(expectedRevision) &&
      Number.isInteger(expectedTotal) &&
      expectedTotal >= 0 &&
      Number.isInteger(expectedTotalPages) &&
      expectedTotalPages >= 0 &&
      firstPage.pagination.total === expectedTotal &&
      firstPage.data.scope.type === scope &&
      (scope !== "category" ||
        firstPage.data.scope.categoryId === categoryId);

    for (let page = 2; isConsistent && page <= pageCount; page += 1) {
      const result = await getProductArrangementPage(
        scope,
        categoryId,
        page
      );

      if (
        result.data.revision !== expectedRevision ||
        result.data.total !== expectedTotal ||
        result.pagination.total !== expectedTotal ||
        result.pagination.totalPages !== expectedTotalPages ||
        result.pagination.page !== page ||
        result.data.scope.type !== scope ||
        (scope === "category" &&
          result.data.scope.categoryId !== categoryId)
      ) {
        isConsistent = false;
        lastConsistencyError =
          "Product ordering changed while pages were loading.";
        break;
      }

      products.push(...result.data.products);
    }

    const productIds = products.map((product) => product._id);
    if (
      products.length !== expectedTotal ||
      new Set(productIds).size !== productIds.length
    ) {
      isConsistent = false;
      lastConsistencyError =
        "The complete product arrangement could not be loaded consistently.";
    }

    if (isConsistent) {
      return {
        ...firstPage.data,
        products,
        total: expectedTotal,
      };
    }

    if (attempt + 1 < ARRANGEMENT_LOAD_ATTEMPTS) {
      await waitBeforeRetry(attempt);
    }
  }

  throw new Error(
    `${lastConsistencyError} Reload the arrangement to try again.`
  );
};

export const saveProductArrangement = async (
  request: SaveProductArrangementRequest
): Promise<SaveProductArrangementResponse> => {
  const response =
    await api.put<SaveProductArrangementResponse>(
      "/admin/products/arrangements",
      request
    );

  return response.data;
};

export interface AdminProductResponse {
  success: boolean;
  message?: string;
  data: Product;
}

export interface AdminDeleteProductResponse {
  success: boolean;
  message: string;
  data?: {
    preview?: unknown;
  };
}

export interface ProductDeletionPreview {
  product: {
    id: string;
    title: string;
    inventoryMode: "legacy" | "warehouse";
    remainingStock: number;
  };
  warehouses: Array<{
    warehouseId: string;
    name: string;
    code: string;
    variants: Array<{
      variantId: string | null;
      name: string;
      quantity: number;
      reservedQuantity: number;
    }>;
  }>;
  activeReservations: unknown[];
  unresolvedOrders: unknown[];
  activeShipments: unknown[];
  cartReferences: number;
  wishlistReferences: number;
  blocked: boolean;
  canDelete: boolean;
  cleanup: {
    inventoryRecords: number;
    warehouseAssignments: number;
    preserveInventoryAdjustments: boolean;
    preserveHistoricalOrdersAndShipments: boolean;
  };
}

export const getProductDeletionPreview = async (
  id: string
): Promise<ProductDeletionPreview> => {
  const response = await api.get<{
    success: boolean;
    data: ProductDeletionPreview;
  }>(`/admin/products/${id}/deletion-preview`);
  return response.data.data;
};

export const buildAdminProductFormData = (
  form: Record<string, unknown>,
  existingImages: Product["images"] = [],
  files: File[] = [],
  imageOrder?: string[]
): FormData => {
  const formData = new FormData();
  const inventoryMode =
    form.inventoryMode === "warehouse" ? "warehouse" : "legacy";

  Object.entries(form).forEach(([key, value]) => {
    if (value === undefined || value === null) {
      return;
    }
    if (
      key === "warehouseInventory" &&
      inventoryMode !== "warehouse"
    ) {
      return;
    }
    if (key === "legacyStock") {
      return;
    }
    if (key === "tags") {
      formData.append(key, JSON.stringify(normalizeTags(value)));
      return;
    }
    if (key === "category") {
      if (
        typeof value === "object" &&
        value !== null &&
        "_id" in value
      ) {
        formData.append("category", String((value as { _id: unknown })._id));
      } else {
        formData.append("category", String(value));
      }
      return;
    }
    if (Array.isArray(value) || typeof value === "object") {
      formData.append(key, JSON.stringify(value));
      return;
    }
    formData.append(key, String(value));
  });

  if (existingImages.length >= 0) {
    formData.append("existingImages", JSON.stringify(existingImages));
  }
  if (imageOrder) {
    formData.append("imageOrder", JSON.stringify(imageOrder));
  }
  files.forEach((file) => formData.append("images", file));
  return formData;
};

export const getAdminProductById = async (
  id: string
): Promise<Product> => {
  const response =
    await api.get<AdminProductResponse>(
      `/admin/products/${id}`
    );

  return response.data.data;
};

export const createProduct = async (
  data: FormData
): Promise<Product> => {
  const response =
    await api.post<AdminProductResponse>(
      "/admin/products",
      data
    );

  return response.data.data;
};

export const updateProduct = async (
  id: string,
  data: FormData
): Promise<Product> => {
  const response =
    await api.put<AdminProductResponse>(
      `/admin/products/${id}`,
      data
    );

  return response.data.data;
};

export const deleteProduct = async (
  id: string
): Promise<AdminDeleteProductResponse> => {
  const response =
    await api.delete<AdminDeleteProductResponse>(
      `/admin/products/${id}`
    );

  return response.data;
};