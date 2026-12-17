export interface ProductImage {
  _id?: string;
  url: string;
  publicId: string;
}

export interface ProductVariantAttribute {
  name: string;
  values: string[];
}

export interface ProductVariant {
  _id?: string;
  attributes: Record<string, string>;
  sku: string;
  costPrice: number;
  price: number;
  salePrice: number;
  stock: number;
  legacyStock?: number | null;
  isActive: boolean;
  weight?: number | null;
  weightInGrams?: number;
  weightUnit?: "kg";
  length?: number | null;
  width?: number | null;
  height?: number | null;
}

export interface ProductWarehouseAssignment {
  warehouseId: string;
  warehouse?: {
    _id: string;
    name: string;
    code: string;
    isActive: boolean;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  } | null;
  variantId: string | null;
  variantAttributes?: Record<string, string> | null;
  quantity: number;
  reservedQuantity?: number;
  availableQuantity?: number;
  initialQuantity?: number;
}

export interface Product {
  _id: string;
  title: string;
  slug: string;
  
  shortDescription: string;
  description: string;

  category: {
    _id: string;
    name: string;
    slug: string;
  };

  sku: string;
  brand: string;
  hasVariants?: boolean;
  variantAttributes?: ProductVariantAttribute[];
  variants?: ProductVariant[];
  inventoryMode?: "legacy" | "warehouse";
  legacyStock?: number | null;
  warehouseInventory?: ProductWarehouseAssignment[];

  images: ProductImage[];

  // Pricing
  costPrice: number;
  price: number;
  salePrice: number;
  gstRate: number;
  gstIncluded: boolean;

  // Inventory
  stock: number;
  lowStockThreshold: number;
  trackInventory: boolean;
  allowBackorder: boolean;

  // Shipping
  weight: number;
  weightUnit?: "kg";
  weightInGrams?: number;
  length: number;
  width: number;
  height: number;
  shippingRequired: boolean;
  shippingChargeType?: "free" | "charge";
  shippingClass: "light" | "medium" | "heavy";

  // Product Type
  isDigital: boolean;
  downloadUrl: string;

  // Tax & Compliance
  hsnCode: string;

  // Status
  isActive: boolean;
  isFeatured: boolean;
  returnable: boolean;
  codAvailable: boolean;

  // Tags
  tags: string[];

  // Analytics
  views: number;
  salesCount: number;

  // Ratings
  ratingsAverage: number;
  ratingsCount: number;

  // SEO
  seoTitle: string;
  seoDescription: string;

  createdAt: string;
  updatedAt: string;
}