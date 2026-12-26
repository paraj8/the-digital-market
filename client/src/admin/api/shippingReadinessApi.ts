import { adminApi as api } from "../../api/axios";

export type ShippingReadinessStatus =
  | "ready"
  | "blocked"
  | "configured"
  | "missing"
  | "invalid"
  | "awaiting_carrier_confirmation"
  | "supported"
  | "unsupported"
  | "verified"
  | "unknown";

export interface ShippingConfigurationSetting {
  key: string;
  envName: string;
  value: number | string | boolean | null;
  unit?: string;
  status: ShippingReadinessStatus;
  reason: string;
}

export interface ShippingReadinessDiagnostics {
  overview?: {
    courierStatus: "configured" | "missing" | "invalid";
    courierEnvironment: "staging" | "production" | null;
    totalWarehouses: number;
    readyWarehouses: number;
    totalPhysicalProducts: number;
    shippingReadyProducts: number;
    totalPackagingProfiles: number;
    activePackagingProfiles: number;
    productsRequiringAttention: number;
    profilesRequiringAttention: number;
  };
  configuration: {
    packageSettings: ShippingConfigurationSetting[];
    packagePlanning: {
      status: "ready" | "blocked";
      ready: boolean;
      blockers: ShippingConfigurationSetting[];
    };
    checkoutActivation: {
      envName: string;
      value: boolean;
      enabled: boolean;
      status: "configured" | "missing" | "invalid";
      reason: string;
    };
  };
  provider: {
    id: string;
    runtime: {
      status: "configured" | "missing" | "invalid";
      environment: "staging" | "production" | null;
      reason: string;
    };
    capabilities: Record<string, boolean | string[]>;
    rateEstimationStatus: ShippingReadinessStatus;
    rateEstimationReason: string;
    supportedModes: Array<{
      code: string;
      name: string;
      status: ShippingReadinessStatus;
      enabled: boolean;
      reason: string;
    }>;
  };
  warehouseOrigins: {
    status: "configured" | "missing" | "invalid";
    activeCount: number;
    origins: Array<{
      id: string;
      name: string;
      code: string;
      active: boolean;
      pinCode: string | null;
      status: "configured" | "missing" | "invalid";
      pickupLocation: {
        name: string | null;
        status: "verified" | "unverified" | "missing";
      };
    }>;
    reason: string;
  };
  measurementReadiness: {
    totalPhysicalProducts: number;
    verifiedProducts: number;
    totalVariants: number;
    verifiedVariants: number;
    totalMeasurements: number;
    verifiedMeasurements: number;
    unverifiedMeasurements: number;
    staleVerifications: number;
    invalidMeasurements: number;
    measurementsExceedingPackageLimits: number;
    productsBlockedFromQuotePlanning: number;
    packageLimitsAvailable: boolean;
  };
  transactions: {
    status: "ready" | "blocked" | "unknown";
    transactionSupport: {
      status: "supported" | "unsupported" | "unknown";
      topology?: "replica_set" | "sharded" | "standalone_or_unknown";
      logicalSessionsSupported?: boolean;
      maxWireVersion?: number | null;
      reason: string;
    };
    permissions: {
      status: "verified" | "missing" | "unknown";
      reason: string;
      checks: {
        createAuditCollection: boolean;
        insertAuditEntry: boolean;
        updateProductMeasurements: boolean;
      } | null;
    };
  };
  readiness: {
    packagePlanningReady: boolean;
    transactionReady: boolean;
    measurementReady: boolean;
    checkoutEnabled: boolean;
    checkoutActivationStatus: "configured" | "missing" | "invalid";
    note: string;
  };
}

export interface ShippingPackageCalculatorInput {
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  quantity: number;
}

export interface ShippingPackagePreview {
  ready: boolean;
  blockers: ShippingConfigurationSetting[];
  packagePreview: {
    packingMethod: string;
    packageCount: number;
    baseWeightKg: number;
    packagingWeightOverheadKg: number;
    dimensionOverheadCm: number;
    actualWeightKgPerPackage: number;
    volumetricWeightKgPerPackage: number;
    chargeableWeightKgPerPackage: number;
    totalActualWeightKg: number;
    baseLengthCm: number;
    baseWidthCm: number;
    baseHeightCm: number;
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    packingNote: string;
  } | null;
  delhiveryCgm: {
    status: "calculated" | "unavailable";
    value: number | null;
    unit: "g";
    reason: string;
    rateEstimationEnabled: boolean;
  } | null;
}

export interface ConsolidationPreviewItemInput {
  name: string;
  sku: string;
  productId?: string;
  variantId?: string;
  warehouseId: string;
  quantity: number;
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  consolidationMode: "separate" | "compatible_class";
  compatibilityClass: string;
  rotationPolicy: "fixed" | "base" | "any_orthogonal";
  stackingAllowed: boolean;
  maxStackLoadGrams: number;
  measurementConfirmed: boolean;
  packingRulesConfirmed: boolean;
}

export interface ConsolidationPreviewProfileInput {
  code: string;
  name: string;
  type: "carton" | "courier_bag" | "other";
  warehouseIds: string[];
  internalDimensionsCm: {
    lengthCm: number;
    widthCm: number;
    heightCm: number;
  };
  externalDimensionsCm: {
    lengthCm: number;
    widthCm: number;
    heightCm: number;
  };
  emptyPackagingWeightGrams: number;
  maxPayloadWeightGrams: number;
  compatiblePackingClasses: string[];
  allowSingleItemPacking: boolean;
  rotationPolicy: "fixed" | "base" | "any_orthogonal";
  stackingAllowed: boolean;
  active: boolean;
  verificationConfirmed: boolean;
  isDefault: boolean;
}

export interface ConsolidationPreviewInput {
  items: ConsolidationPreviewItemInput[];
  profiles: ConsolidationPreviewProfileInput[];
}

export interface ConsolidationPreviewPackage {
  packageNumber: number;
  warehouseId: string;
  packagingProfileSnapshot?: {
    profileId: string;
    code: string;
    name: string;
    type: string;
    revision: number;
    internalDimensionsCm: {
      lengthCm: number;
      widthCm: number;
      heightCm: number;
    };
    externalDimensionsCm: {
      lengthCm: number;
      widthCm: number;
      heightCm: number;
    };
    emptyPackagingWeightKg: number;
    maxPayloadWeightKg: number;
  };
  contents?: Array<{
    orderItemIndex: number;
    productId: string;
    variantId: string | null;
    sku: string;
    quantity: number;
    unitWeightKg: number;
    unitLengthCm: number;
    unitWidthCm: number;
    unitHeightCm: number;
  }>;
  placements?: Array<{
    orderItemIndex: number;
    productId: string;
    variantId: string | null;
    xCm: number;
    yCm: number;
    zCm: number;
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    rotation: string;
  }>;
  productPayloadWeightKg: number;
  packagingTareWeightKg: number;
  actualWeightKg: number;
  volumetricWeightKg: number | null;
  chargeableWeightKg: number | null;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  volumeCm3: number;
  orderItemIndex?: number;
  productId?: string;
  variantId?: string | null;
  quantity?: number;
}

export interface ConsolidationPreviewStrategy {
  ready: boolean;
  packingMethod: string;
  packageCount?: number | null;
  packages: ConsolidationPreviewPackage[];
  blockers: Array<{ code: string; message: string }>;
  unpacked?: Array<Record<string, unknown>>;
  splitReasons?: Array<Record<string, unknown>>;
  globallyOptimal?: boolean;
  packingNote?: string;
}

export interface ShippingConsolidationPreview {
  previewOnly: true;
  productionPlannerUsed: false;
  persistentWritesPerformed: false;
  courierRequestsMade: false;
  pricesGenerated: false;
  configuration: {
    packagePlanningReady: boolean;
    blockers: Array<{ code: string; message: string }>;
  };
  individualStrategy: ConsolidationPreviewStrategy;
  consolidatedStrategy: ConsolidationPreviewStrategy;
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
}

export const getShippingReadiness = async (): Promise<ShippingReadinessDiagnostics> => {
  const response = await api.get<ApiResponse<ShippingReadinessDiagnostics>>(
    "/admin/products/shipping-readiness"
  );
  return response.data.data;
};

export const previewShippingPackage = async (
  input: ShippingPackageCalculatorInput
): Promise<ShippingPackagePreview> => {
  const response = await api.post<ApiResponse<ShippingPackagePreview>>(
    "/admin/products/shipping-package-preview",
    input
  );
  return response.data.data;
};

export const previewShippingConsolidation = async (
  input: ConsolidationPreviewInput
): Promise<ShippingConsolidationPreview> => {
  const response = await api.post<ApiResponse<ShippingConsolidationPreview>>(
    "/admin/products/shipping-consolidation-preview",
    input
  );
  return response.data.data;
};
