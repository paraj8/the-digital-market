import { adminApi as api } from "../../api/axios";

export type PackagingProfileType = "carton" | "courier_bag" | "other";
export type PackingRotationPolicy =
  | "fixed"
  | "base"
  | "any_orthogonal";

export interface PackagingProfileDimensions {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
}

export interface ShippingPackagingProfile {
  _id: string;
  code: string;
  name: string;
  type: PackagingProfileType;
  internalDimensionsCm: PackagingProfileDimensions;
  externalDimensionsCm: PackagingProfileDimensions;
  emptyPackagingWeightKg: number;
  maxPayloadWeightKg: number;
  warehouseIds: string[];
  compatiblePackingClasses: string[];
  allowSingleItemPacking: boolean;
  rotationPolicy: PackingRotationPolicy;
  stackingAllowed: boolean;
  isActive: boolean;
  revision: number;
  verificationStatus: "verified" | "unverified";
  verifiedAt: string | null;
  archivedAt?: string | null;
  status?: "active" | "verified_inactive" | "unverified" | "needs_reverification" | "archived";
}

export interface ShippingPackagingProfileInput {
  code: string;
  name: string;
  type: PackagingProfileType;
  internalDimensionsCm: PackagingProfileDimensions;
  externalDimensionsCm: PackagingProfileDimensions;
  emptyPackagingWeightGrams: number;
  maxPayloadWeightGrams: number;
  warehouseIds: string[];
  compatiblePackingClasses: string[];
  allowSingleItemPacking: boolean;
  rotationPolicy: PackingRotationPolicy;
  stackingAllowed: boolean;
  isActive: boolean;
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
}

export interface PackagingProfilePage {
  records: ShippingPackagingProfile[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const getShippingPackagingProfiles = async (params: {
  page?: number;
  limit?: number;
  search?: string;
  type?: PackagingProfileType | "";
  warehouseId?: string;
  status?: "all" | "active" | "inactive" | "verified" | "unverified" | "needs_reverification" | "archived";
} = {}): Promise<PackagingProfilePage> => {
  const response = await api.get<ApiResponse<PackagingProfilePage>>(
    "/admin/products/shipping-packaging-profiles",
    { params }
  );
  return response.data.data;
};

export const createShippingPackagingProfile = async (
  input: ShippingPackagingProfileInput
): Promise<ShippingPackagingProfile> => {
  const response = await api.post<ApiResponse<ShippingPackagingProfile>>(
    "/admin/products/shipping-packaging-profiles",
    input
  );
  return response.data.data;
};

export const updateShippingPackagingProfile = async (
  id: string,
  input: ShippingPackagingProfileInput & { expectedRevision: number }
): Promise<ShippingPackagingProfile> => {
  const response = await api.put<ApiResponse<ShippingPackagingProfile>>(
    `/admin/products/shipping-packaging-profiles/${id}`,
    input
  );
  return response.data.data;
};

export const verifyShippingPackagingProfile = async (
  id: string,
  expectedRevision: number
): Promise<ShippingPackagingProfile> => {
  const response = await api.post<ApiResponse<ShippingPackagingProfile>>(
    `/admin/products/shipping-packaging-profiles/${id}/verify`,
    { expectedRevision, confirmation: true }
  );
  return response.data.data;
};

export const duplicateShippingPackagingProfile = async (
  id: string
): Promise<ShippingPackagingProfile> => {
  const response = await api.post<ApiResponse<ShippingPackagingProfile>>(
    `/admin/products/shipping-packaging-profiles/${id}/duplicate`
  );
  return response.data.data;
};

export const archiveShippingPackagingProfile = async (
  id: string
): Promise<ShippingPackagingProfile> => {
  const response = await api.post<ApiResponse<ShippingPackagingProfile>>(
    `/admin/products/shipping-packaging-profiles/${id}/archive`
  );
  return response.data.data;
};
