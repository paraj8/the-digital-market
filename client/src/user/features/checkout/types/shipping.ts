export interface ShippingCheckoutRequest {
  addressId: string;
  mode: "cart" | "buyNow";
  productId?: string;
  variantId?: string;
  quantity?: number;
}

export interface ShippingAllocationPreview {
  orderItemIndex: number;
  productId: string;
  variantId: string | null;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  quantity: number;
}

export interface ShippingPackage {
  packageNumber: number;
  orderItemIndex: number;
  productId: string;
  variantId: string | null;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  quantity: number;
  shippingChargeType?: "free" | "charge";
  contents?: {
    orderItemIndex: number;
    productId: string;
    variantId: string | null;
    sku: string;
    quantity: number;
    unitWeightKg: number;
    unitLengthCm: number;
    unitWidthCm: number;
    unitHeightCm: number;
  }[];
  actualWeightKg: number;
  volumetricWeightKg: number;
  chargeableWeightKg: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  volumeCm3: number;
}

export interface ShippingProviderOption {
  providerId: string;
  serviceable: boolean;
  estimatedCost: number | null;
  currency: string | null;
  estimatedDeliveryDays: number | null;
  historicalPerformance: number | null;
  selected: boolean;
  score: number | null;
  reason: string | null;
}

export interface ShippingPricingPolicySnapshot {
  policy:
    | "configured_free"
    | "courier_estimate_pass_through"
    | "not_required";
  version: number;
  markupPaise: 0;
  carrierTaxTreatment: "unknown";
}

export interface ShippingServiceabilityResponse {
  shippingRequired: boolean;
  serviceable: boolean;
  serviceabilityEvidenceId?: string;
  serviceabilityEvidenceExpiresAt?: string;
  reason?: string | null;
  providers: {
    providerId: string;
    serviceable: boolean;
    reason: string | null;
    provider?: string;
    pinCode?: string | null;
    city?: string | null;
    district?: string | null;
    state?: string | null;
    prepaidSupported?: boolean | null;
    codSupported?: boolean | null;
    pickupSupported?: boolean | null;
    outOfDeliveryArea?: boolean | null;
    metadata?: Record<string, unknown>;
    checks?: {
      serviceable: boolean;
      reason: string | null;
      provider: string;
      pinCode?: string | null;
      city?: string | null;
      district?: string | null;
      state?: string | null;
      prepaidSupported?: boolean | null;
      codSupported?: boolean | null;
      pickupSupported?: boolean | null;
      outOfDeliveryArea?: boolean | null;
      metadata?: Record<string, unknown>;
    }[];
  }[];
  allocationPreview: ShippingAllocationPreview[];
  packagePlan: {
    packingMethod: string;
    packingNote: string;
    packages: ShippingPackage[];
  };
  reservationCreated: false;
}

export interface PinCodeServiceabilityResponse {
  providerId: string;
  serviceable: boolean;
  reason: string | null;
  pinCode: string | null;
  city: string | null;
  district: string | null;
  state: string | null;
  prepaidSupported: boolean | null;
  codSupported: boolean | null;
  pickupSupported: boolean | null;
  outOfDeliveryArea: boolean | null;
  provider: string;
  metadata: Record<string, unknown>;
}

export type PinCodeTransitEstimateContext =
  | {
      mode: "product";
      productId: string;
      variantId: string | null;
      quantity: number;
    }
  | {
      mode: "cart";
    };

export interface PinCodeTransitEstimateEntry {
  warehouseId: string;
  warehouseName: string;
  status: "available" | "unavailable";
  transportMode?: "S";
  shippingMethod?: "Surface";
  tatDays?: number;
  reason?: string;
}

export interface PinCodeTransitEstimateResponse {
  providerId: string;
  pinCode: string;
  status: "available" | "unavailable";
  reason: string | null;
  estimates: PinCodeTransitEstimateEntry[];
}

export interface ShippingQuoteResponse {
  _id: string;
  destination: {
    fullName: string;
    phone: string;
    addressLine1: string;
    addressLine2: string;
    landmark: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
    addressType: "home" | "office" | "other";
  };
  allocationPreview: ShippingAllocationPreview[];
  packagePlan: {
    packingMethod: string;
    packingNote: string;
    packages: ShippingPackage[];
  };
  packageCount?: number;
  providerOptions: ShippingProviderOption[];
  selectedCourier: string | null;
  selectionReason: string;
  shippingMethod: "none" | "free" | "charge";
  customerShippingCharge: number;
  pricingPolicy: ShippingPricingPolicySnapshot;
  quotedCourierCost: {
    amount: number | null;
    currency: string | null;
  };
  expiresAt: string;
  inputFingerprint: string;
  quoteOnly: true;
  reservationCreated: false;
}

export interface ShippingApiResponse<T> {
  success: boolean;
  data: T;
}

export interface ShippingCheckoutStatusResponse {
  enabled: boolean;
}
