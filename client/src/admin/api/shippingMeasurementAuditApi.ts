import { adminApi as api } from "../../api/axios";

export type ShippingMeasurementStatus =
  | "all"
  | "needs_review"
  | "missing_weight_unit"
  | "invalid_weight_unit"
  | "invalid_weight"
  | "invalid_dimensions"
  | "variant_fallback"
  | "package_limit"
  | "verified";

export interface ShippingMeasurementRecord {
  id: string;
  productId: string;
  productTitle: string;
  productSku: string;
  variantId: string | null;
  variantSku: string;
  scope: "product" | "variant";
  weight: number | null;
  weightUnit: string | null;
  weightUnitPresent: boolean;
  weightGramsEquivalent: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  effectiveMeasurements: {
    weight: number | null;
    length: number | null;
    width: number | null;
    height: number | null;
  };
  measurementSource: "product" | "variant" | "product_fallback";
  productMeasurementsVerified: boolean;
  verified: boolean;
  staleVerification: boolean;
  issues: string[];
  version: number;
  versionPresent: boolean;
  updatedAt: string | null;
  measurementFingerprint: string;
}

export interface ShippingMeasurementSummary {
  total: number;
  verified: number;
  needsReview: number;
  missingWeightUnit: number;
  invalidWeightUnit: number;
  invalidWeight: number;
  invalidDimensions: number;
  variantFallback: number;
  packageLimit: number;
}

export interface ShippingMeasurementAuditPage {
  records: ShippingMeasurementRecord[];
  summary: ShippingMeasurementSummary;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  packageLimitsAvailable: boolean;
}

export interface SaveShippingMeasurementReview {
  action?: "correct" | "verify_fallback";
  weightInGrams?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  confirmation: boolean;
  expectedVersion: number;
  expectedVersionPresent: boolean;
  measurementFingerprint: string;
  reason?: string;
}

export interface ShippingMeasurementAuditEntry {
  _id: string;
  action: "correct_product" | "correct_variant" | "verify_variant_fallback";
  before: Record<string, number | string | boolean | null>;
  after: Record<string, number | string | boolean | null>;
  reason: string;
  productVersionBefore: number;
  productVersionAfter: number;
  createdAt: string;
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
}

export const getShippingMeasurementAudit = async (
  params: {
    page: number;
    limit: number;
    search: string;
    status: ShippingMeasurementStatus;
  }
): Promise<ShippingMeasurementAuditPage> => {
  const response = await api.get<ApiResponse<ShippingMeasurementAuditPage>>(
    "/admin/products/shipping-measurements",
    { params }
  );
  return response.data.data;
};

export const saveProductMeasurementReview = async (
  productId: string,
  request: SaveShippingMeasurementReview
): Promise<void> => {
  await api.put(
    `/admin/products/${productId}/shipping-measurements/product`,
    request
  );
};

export const saveVariantMeasurementReview = async (
  productId: string,
  variantId: string,
  request: SaveShippingMeasurementReview
): Promise<void> => {
  await api.put(
    `/admin/products/${productId}/shipping-measurements/variant/${variantId}`,
    request
  );
};

export const getShippingMeasurementHistory = async (
  productId: string,
  measurementKey: string
): Promise<ShippingMeasurementAuditEntry[]> => {
  const response = await api.get<ApiResponse<ShippingMeasurementAuditEntry[]>>(
    `/admin/products/${productId}/shipping-measurements/${measurementKey}/history`
  );
  return response.data.data;
};
