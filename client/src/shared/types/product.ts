import type { PackingClassValue } from "../packingClasses";

export interface ProductImage {
  _id?: string;
  url: string;
  publicId: string;
}

export interface ProductVariantAttribute {
  name: string;
  values: string[];
}

export interface ProductPackingPolicy {
  consolidationMode: "combine" | "separate" | "compatible_class";
  combineWithOthers?: boolean;
  requiresSeparatePackaging?: boolean;
  compatibilityClass: string | null;
  rotationPolicy: "fixed" | "base" | "any_orthogonal";
  stackingAllowed: boolean;
  maxStackLoadKg: number | null;
  measurementBasis?:
    | "sellable_unit_excluding_outer_packaging"
    | null;
  verification?: {
    status: "verified";
    fingerprint: string;
    verifiedAt: string;
    verifiedBy: string;
  };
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
  packingPolicyOverride?: boolean;
  packingPolicy?: ProductPackingPolicy;
  packagingProfileOverride?: boolean;
  packagingProfileId?: string | null;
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
  shippingClass: PackingClassValue;
  packingPolicy?: ProductPackingPolicy;
  packagingProfileId?: string | null;
  packagingType?: "envelope" | "carton" | null;
  shippingMeasurementVerification?: {
    status: "verified" | "unverified" | "invalid";
  };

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
  ratingsAverage?: number | null;
  ratingsCount?: number | null;

  // SEO
  seoTitle: string;
  seoDescription: string;

  createdAt: string;
  updatedAt: string;
}