import { adminApi as api } from "../../api/axios";

export type PackagingProfileType = "carton" | "courier_bag" | "other";
export type PolybagPresetKey =
  | "6x8"
  | "8x6"
  | "8x10"
  | "8x12"
  | "10x12"
  | "10x14"
  | "12x16"
  | "14x18"
  | "16x20"
  | "18x24";
export type PackingRotationPolicy =
  | "fixed"
  | "base"
  | "any_orthogonal";

export interface PackagingProfileDimensions {
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
}

export interface ShippingPackagingProfile {
  _id: string;
  code: string;
  name: string;
  type: PackagingProfileType;
  geometry: "rigid" | "flexible_bag";
  nominalSizePresetKey?: PolybagPresetKey | null;
  nominalDimensionsCm?: {
    lengthCm?: number | null;
    widthCm?: number | null;
  } | null;
  flexibleBagConstraints?: Partial<{
    usableOpeningWidthCm: number | null;
    usableBagLengthCm: number | null;
    sealingAllowanceCm: number | null;
    maximumFillThicknessCm: number | null;
    maximumGirthCm: number | null;
    externalDimensionAllowanceCm: PackagingProfileDimensions | null;
  }> | null;
  internalDimensionsCm?: PackagingProfileDimensions | null;
  externalDimensionsCm?: PackagingProfileDimensions | null;
  emptyPackagingWeightKg?: number | null;
  maxPayloadWeightKg?: number | null;
  warehouseIds: string[];
  compatiblePackingClasses: string[];
  allowSingleItemPacking: boolean;
  rotationPolicy: PackingRotationPolicy;
  stackingAllowed: boolean;
  isActive: boolean;
  isDefault: boolean;
  isDefaultForSize: boolean;
  isVerified: boolean;
  assignedProductCount: number;
  directAssignedProductCount: number;
  variantOverrideCount: number;
  inheritedProductCount: number;
  revision: number;
  verificationStatus: "verified" | "unverified";
  verifiedAt: string | null;
  archivedAt?: string | null;
  status?: "active" | "verified_inactive" | "unverified" | "needs_reverification" | "archived";
}

export type VerifiedShippingPackagingSpecification = Pick<
  ShippingPackagingProfile,
  | "_id"
  | "code"
  | "name"
  | "type"
  | "geometry"
  | "nominalSizePresetKey"
  | "nominalDimensionsCm"
  | "flexibleBagConstraints"
  | "internalDimensionsCm"
  | "externalDimensionsCm"
  | "emptyPackagingWeightKg"
  | "maxPayloadWeightKg"
  | "isVerified"
  | "verificationStatus"
  | "archivedAt"
  | "revision"
  | "warehouseIds"
  | "compatiblePackingClasses"
  | "allowSingleItemPacking"
  | "rotationPolicy"
  | "stackingAllowed"
  | "isActive"
>;

export interface ShippingPackagingProfileInput {
  code: string;
  name: string;
  type: PackagingProfileType;
  geometry: "rigid" | "flexible_bag";
  nominalSizePresetKey?: PolybagPresetKey | null;
  nominalDimensionsCm?: {
    lengthCm?: number | null;
    widthCm?: number | null;
  } | null;
  flexibleBagConstraints?: ShippingPackagingProfile["flexibleBagConstraints"];
  internalDimensionsCm?: PackagingProfileDimensions | null;
  externalDimensionsCm?: PackagingProfileDimensions | null;
  emptyPackagingWeightGrams?: number | null;
  maxPayloadWeightGrams?: number | null;
  warehouseIds: string[];
  compatiblePackingClasses: string[];
  allowSingleItemPacking: boolean;
  rotationPolicy: PackingRotationPolicy;
  stackingAllowed: boolean;
  isActive: boolean;
  isDefaultForSize: boolean;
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

export interface PolybagPreset {
  key: PolybagPresetKey;
  label: string;
  nominalDimensionsCm: { lengthCm: number; widthCm: number };
  reusableMeasurements: {
    profileId: string;
    flexibleBagConstraints: NonNullable<
      ShippingPackagingProfile["flexibleBagConstraints"]
    >;
    emptyPackagingWeightKg: number;
    maxPayloadWeightKg: number;
    compatiblePackingClasses: string[];
    allowSingleItemPacking: boolean;
    rotationPolicy: PackingRotationPolicy;
    stackingAllowed: boolean;
  } | null;
}

export interface AssignedPackagingProduct {
  productId: string;
  title: string;
  sku: string;
  imageUrl: string;
  productStatus: "active" | "inactive";
  variantId: string | null;
  variantAttributes: Record<string, string> | null;
  compatibilityClass: string | null;
  assignmentType: "direct" | "variant_override" | "inherited";
}

export interface AssignedPackagingProductPage {
  records: AssignedPackagingProduct[];
  counts: {
    direct: number;
    variantOverride: number;
    inherited: number;
  };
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

export const getShippingPackagingPolybagPresets = async (): Promise<
  PolybagPreset[]
> => {
  const response = await api.get<ApiResponse<PolybagPreset[]>>(
    "/admin/products/shipping-packaging-profiles/polybag-presets"
  );
  return response.data.data;
};

export const getVerifiedShippingPackagingSpecifications = async (): Promise<
  VerifiedShippingPackagingSpecification[]
> => {
  const response = await api.get<
    ApiResponse<VerifiedShippingPackagingSpecification[]>
  >(
    "/admin/products/shipping-packaging-profiles/verified-specifications"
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

export const unarchiveShippingPackagingProfile = async (
  id: string
): Promise<ShippingPackagingProfile> => {
  const response = await api.post<ApiResponse<ShippingPackagingProfile>>(
    `/admin/products/shipping-packaging-profiles/${id}/unarchive`
  );
  return response.data.data;
};

export const getAssignedPackagingProducts = async (
  id: string,
  params: { page?: number; limit?: number; search?: string } = {}
): Promise<AssignedPackagingProductPage> => {
  const response = await api.get<ApiResponse<AssignedPackagingProductPage>>(
    `/admin/products/shipping-packaging-profiles/${id}/assigned-products`,
    { params }
  );
  return response.data.data;
};

export const setDefaultShippingPackagingProfile = async (
  id: string
): Promise<ShippingPackagingProfile> => {
  const response = await api.post<ApiResponse<ShippingPackagingProfile>>(
    `/admin/products/shipping-packaging-profiles/${id}/default`
  );
  return response.data.data;
};

export const reassignShippingPackagingProduct = async (
  sourceProfileId: string,
  assignment: {
    productId: string;
    variantId: string | null;
    assignmentType: "direct" | "variant_override" | "inherited";
    targetProfileId: string | null;
  }
): Promise<{ productId: string; variantId: string | null }> => {
  const response = await api.post<
    ApiResponse<{ productId: string; variantId: string | null }>
  >(
    `/admin/products/shipping-packaging-profiles/${sourceProfileId}/reassign`,
    assignment
  );
  return response.data.data;
};

export const deleteShippingPackagingProfile = async (
  id: string,
  replacementDefaultProfileId?: string
): Promise<{ id: string; deleted: boolean }> => {
  const response = await api.delete<ApiResponse<{ id: string; deleted: boolean }>>(
    `/admin/products/shipping-packaging-profiles/${id}`,
    {
      data: {
        confirmation: true,
        ...(replacementDefaultProfileId
          ? { replacementDefaultProfileId }
          : {}),
      },
    }
  );
  return response.data.data;
};
