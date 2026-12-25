
import { adminApi as API } from "../../api/axios";

export type AdminOrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled";

export type AdminPaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "refunded";

export interface AdminActionEligibility {
  confirmOrder: {
    available: boolean;
    reason: string | null;
  };
  cancelOrder: {
    available: boolean;
    reason: string | null;
  };
  refundReview: {
    eligible: boolean;
    reason: string;
  };
}

export interface AdminOrder {
  _id: string;

  user: {
    _id: string;
    fullName: string;
    email: string;
  } | null;

  items: {
    product: string;
    variantId?: string | null;
    attributes?: Record<string, string>;
    sku?: string;
    title: string;
    image: string;
    price: number;
    quantity: number;
    subtotal: number;
    inventoryMode?: "legacy" | "warehouse" | "untracked";
    stockDeductedQuantity?: number;
    allocations?: {
      warehouseId: string;
      warehouseName: string;
      warehouseCode: string;
      quantity: number;
    }[];
  }[];

  shippingAddress: {
    _id: string;
    fullName: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    landmark?: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
    addressType: "home" | "office" | "other";
  };
  shippingDestination?: {
    fullName: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    landmark?: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
    addressType: "home" | "office" | "other";
  } | null;

  coupon: {
    _id: string;
    code: string;
    discountType: string;
    discountValue: number;
  } | null;

  subtotal: number;
  discount: number;
  additionalDiscount?: number;
  shippingCharge: number;
  customerShippingCharge?: number;
  shippingQuoteSnapshot?: {
    quotedCourierCost: { amount: number | null; currency: string | null };
    customerShippingCharge: number;
    packages: {
      packageNumber: number;
      warehouseId: string;
      shippingChargeType?: "free" | "charge";
      quantity?: number;
      actualWeightKg: number;
      volumetricWeightKg: number;
      chargeableWeightKg: number;
      lengthCm: number;
      widthCm: number;
      heightCm: number;
      volumeCm3: number;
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
      placements?: Array<{
        placementId: string;
        packageId: string;
        orderItemIndex: number;
        productId: string;
        variantId: string | null;
        productName: string;
        sku: string;
        originalDimensionsCm: {
          lengthCm: number;
          widthCm: number;
          heightCm: number;
        };
        orientedDimensionsCm: {
          lengthCm: number;
          widthCm: number;
          heightCm: number;
        };
        xCm: number;
        yCm: number;
        zCm: number;
        orientation: string;
        weightKg: number;
      }>;
      packagingProfileSnapshot?: {
        code: string;
        name: string;
        externalDimensionsCm: {
          lengthCm: number;
          widthCm: number;
          heightCm: number;
        };
      };
      internalDimensionsCm?: {
        lengthCm: number;
        widthCm: number;
        heightCm: number;
      };
      occupiedProductVolumeCm3?: number;
      spaceUtilizationPercent?: number;
      packingStrategy?: string;
    }[];
  } | null;
  tax: number;
  totalAmount: number;

  paymentMethod: "CashFree" | "Razorpay";

  paymentStatus: AdminPaymentStatus;

  orderStatus: AdminOrderStatus;
  inventoryReservation?: string | null;
  reservationExpiresAt?: string | null;
  reservationRequired?: boolean;
  inventoryStatus?: "not_deducted" | "deducted" | "restored";
  fulfilmentStatus?:
    | "not_started"
    | "reserved"
    | "ready"
    | "expired"
    | "reconciliation_required"
    | "booking"
    | "booking_unknown"
    | "booked"
    | "partially_shipped"
    | "shipped"
    | "delivered"
    | "shipment_cancelled"
    | "tracking_exception";
  paymentCaptureStatus?: "unknown" | "captured";
  paymentCapturedAt?: string | null;
  actionEligibility: AdminActionEligibility;

  notes: string;

  createdAt: string;
  updatedAt: string;
}

export interface AdminOrderPagination {
  currentPage: number;
  limit: number;
  totalOrders: number;
  totalPages: number;
}

export interface AdminOrdersResponse {
  success: boolean;
  data: AdminOrder[];
  pagination: AdminOrderPagination;
}

export interface AdminOrderResponse {
  success: boolean;
  message: string;
  data: AdminOrder;
}

export interface AdminRefundRecord {
  id: string;
  amountPaise: number;
  status: "requested" | "submitting" | "pending" | "processed" | "failed" | "unknown";
  reason: string;
  createdAt: string;
  providerRefundId: string | null;
  reconciliationHistory: {
    outcome: string;
    providerStatus: string | null;
    recordedAt: string;
  }[];
}

export interface AdminRefundSummary {
  eligible: boolean;
  blockers: string[];
  refundExecutionEnabled: boolean;
  refundExecutionDisabledReason: string | null;
  paymentStatus: AdminPaymentStatus;
  orderStatus: AdminOrderStatus;
  status:
    | "not_refunded"
    | "refund_pending"
    | "partially_refunded"
    | "fully_refunded"
    | "refund_failed"
    | "reconciliation_required";
  capturedAmountPaise: number | null;
  processedRefundsPaise: number | null;
  reservedRefundsPaise: number | null;
  remainingRefundableBalancePaise: number | null;
  providerPaymentStatus?: string;
  providerAmountRefundedPaise?: number;
  canSubmitRefund?: boolean;
  refunds: AdminRefundRecord[];
  originalCustomerShippingCharge: number | null;
  shipmentExpenses: {
    verifiedForwardCourierCostPaise: number | null;
    verifiedForwardCourierCostPackageCount: number;
    incompleteForwardCostCount: number;
    rtoCourierCostPaise: number | null;
    rtoReceiptRecorded: boolean;
    returnInspectionRecorded: boolean;
    shipmentCount: number;
  };
  returnCases?: {
    id: string;
    sourceAwb: string | null;
    status: string;
    receiptRecorded: boolean;
    receiptClosed: boolean;
    inspectionRecorded: boolean;
    quantities: {
      authorized: number;
      received: number;
      sellable: number;
      damaged: number;
      missing: number;
      mismatched: number;
    };
    rtoExpenses: {
      amountMinor: number;
      currency: string;
      description: string;
      evidenceReferences: { reference: string; description: string }[];
      verifiedAt: string;
    }[];
  }[];
}

export interface AdminRefundSummaryResponse {
  success: boolean;
  data: AdminRefundSummary;
}

export interface AdminRefundRequest {
  forwardDeliveryDeductionPaise: number;
  rtoDeductionPaise: number;
  otherDeductionPaise: number;
  deductionExplanation: string;
  finalAmountPaise: number;
  overrideExplanation: string;
  reason: string;
  adminNotes: string;
}

export interface AdminRefundOperationResponse {
  success: boolean;
  data: {
    refund: AdminRefundRecord;
    reconciled?: boolean;
    requiresReconciliation?: boolean;
    message?: string;
  };
}

export interface GetAllOrdersParams {
  page?: number;
  limit?: number;
  status?: AdminOrderStatus | "all";
  paymentStatus?: AdminPaymentStatus | "all";
  search?: string;
}

export interface AdminShipment {
  _id: string;
  order: string;
  quote: string;
  shipmentKey: string;
  providerId: string;
  providerCapabilities: {
    shipmentCreation: boolean;
    shipmentReconciliation: boolean;
    cancellationReconciliation: boolean;
    cancellation: boolean;
    labelRetrieval: boolean;
    tracking: boolean;
    trackingWebhookVerification?: boolean;
  };
  warehouse: {
    warehouseId: string;
    warehouseName: string;
    warehouseCode: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  destination: {
    fullName: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    landmark?: string;
    city: string;
    state: string;
    country: string;
    postalCode: string;
  };
  packages: {
    packageNumber: number;
    orderItemIndex?: number;
    productId?: string;
    variantId?: string | null;
    warehouseId: string;
    quantity?: number;
    actualWeightKg: number;
    volumetricWeightKg: number;
    chargeableWeightKg: number;
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    contents?: {
      orderItemIndex: number;
      productId: string;
      variantId: string | null;
      sku: string;
      quantity: number;
    }[];
  }[];
  paymentMode: "prepaid";
  quotedCourierCost: { amount: number; currency: string };
  actualCourierCost?: { amount: number | null; currency: string | null };
  providerShipmentReference: string | null;
  providerOrderReference?: string | null;
  awb: string | null;
  idempotencyKey: string;
  bookingState:
    | "booking_unknown"
    | "booked"
    | "booking_failed"
    | "cancellation_unknown"
    | "cancelled";
  attempts: {
    operation: "book" | "reconcile" | "cancel" | "tracking" | "label";
    status: "started" | "succeeded" | "unknown" | "not_found" | "failed";
    result?: string | null;
    requestedAt: string;
    finishedAt: string | null;
    errorCode: string | null;
    safeMessage: string | null;
    retryable: boolean;
    providerDiagnostic?: {
      httpStatus: number | null;
      response: unknown;
    } | null;
    rejectionEvidence?: {
      type: "delhivery_failed_upload_report";
      uploadId: string;
      providerOrderReference: string;
      bookingAttemptRequestedAt: string;
      successCount: number;
      failedCount: number;
      providerFailureCode: "CLIENT_WAREHOUSE_NOT_FOUND";
      failedUploadReportVerified: boolean;
      noShipmentCreatedConfirmed: boolean;
      verifiedBy: string;
      verifiedAt: string;
    } | null;
  }[];
  selection: {
    mode: "automatic" | "admin_override";
    reason: string;
    comparisons: {
      providerId: string;
      serviceable: boolean;
      estimatedCost: number | null;
      currency: string | null;
      selected: boolean;
      reason: string | null;
    }[];
    override?: {
      adminUserId: string | null;
      reason: string | null;
      createdAt: string | null;
    };
  };
  label?: {
    url: string | null;
    contentType: string | null;
    retrievedAt: string | null;
  };
  tracking: {
    status:
      | "shipment_created"
      | "pickup_scheduled"
      | "picked_up"
      | "pre_transit"
      | "in_transit"
      | "out_for_delivery"
      | "delivery_attempted"
      | "delivered"
      | "exception"
      | "lost"
      | "return_to_origin"
      | "unknown";
    lastFetchedAt: string | null;
    handedOverAt?: string | null;
    lastEventAt?: string | null;
    events: {
      status: string;
      occurredAt: string | null;
      description: string;
    }[];
  };
  createdAt: string;
  updatedAt: string;
}

export interface AdminShipmentResponse {
  success: boolean;
  data: AdminShipment;
}

export interface AdminShipmentsResponse {
  success: boolean;
  data: AdminShipment[];
}

export interface AdminShipmentReadinessGroup {
  shipmentReference: string;
  warehouse: {
    warehouseId: string;
    name: string;
    code: string;
    status: "ready" | "blocked";
    pickupLocationStatus:
      | "verified"
      | "unverified"
      | "missing"
      | "review_required";
    pickupLocationName: string | null;
  };
  packageCount: number;
  packages: {
    packageNumber: number;
    quantity: number;
    actualWeightKg: number;
    volumetricWeightKg: number;
    chargeableWeightKg: number;
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    contents: { title: string; sku: string; quantity: number }[];
  }[];
  classification: "single_piece" | "potential_multi_piece";
  paymentReady: boolean;
  inventoryReady: boolean;
  addressReady: boolean;
  packageMeasurementsReady: boolean;
  payloadReady: boolean;
  blockers: string[];
}

export interface AdminPickupReadinessGroup {
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  pickupLocationName: string | null;
  pickupLocationStatus:
    | "verified"
    | "unverified"
    | "missing"
    | "review_required";
  bookedPackageCount: number;
  candidatePackageCount: number;
  blockers: string[];
  schedulingEnabled: false;
}

export interface AdminShipmentReadinessDiagnostic {
  code: string;
  message: string;
  expected?: string | boolean | null;
  actual?: string | boolean | null;
}

export interface AdminShipmentReadinessPreview {
  orderId: string;
  paymentReady: boolean;
  inventoryReady: boolean;
  snapshotsReady: boolean;
  addressReady: boolean;
  warehouseReady: boolean;
  packageMeasurementsReady: boolean;
  payloadReady: boolean;
  blockers: string[];
  diagnostics: AdminShipmentReadinessDiagnostic[];
  shipmentReference: string | null;
  packageCount: number;
  shipmentCount: number;
  quotedCourierCost: {
    amount: number | null;
    currency: string | null;
  } | null;
  classification:
    | "single_piece"
    | "potential_multi_piece"
    | "multiple_single_piece_shipments"
    | "unknown";
  groups: AdminShipmentReadinessGroup[];
  pickupGroups: AdminPickupReadinessGroup[];
  existingShipmentCount: number;
  bookingEnabled: boolean;
  bookingBlockers: string[];
}

export interface AdminShipmentReadinessResponse {
  success: boolean;
  data: AdminShipmentReadinessPreview;
}

export interface AdminTrackingEvent {
  _id: string;
  providerId: string;
  providerEventId: string | null;
  eventCode: string;
  status: string;
  occurredAt: string | null;
  timestampIssue: "missing" | "invalid" | null;
  description: string;
  location: {
    city?: string | null;
    state?: string | null;
    country?: string | null;
    postalCode?: string | null;
  } | null;
  source: "webhook" | "polling" | "manual";
  receivedAt: string;
  processingStatus: "pending" | "processing" | "accepted" | "ignored" | "failed";
  processingAttempts: number;
  processedAt: string | null;
  failureCode: string | null;
  safeFailureMessage: string | null;
  ignoredReason: string | null;
}

export interface AdminTrackingReceipt {
  _id: string;
  source: "webhook" | "polling" | "manual" | "invalid";
  actor: string | null;
  providerEventId: string | null;
  receivedAt: string;
  outcome: "received" | "accepted" | "duplicate" | "ignored" | "failed";
  failureCode: string | null;
  safeMessage: string | null;
  processedAt: string | null;
}

export interface AdminShipmentTrackingHistory {
  events: AdminTrackingEvent[];
  receipts: AdminTrackingReceipt[];
}

export interface ShipmentCourierOverride {
  providerId: string;
  reason: string;
}

export interface AdminShipmentRejectionEvidenceInput {
  uploadId: string;
  providerOrderReference: string;
  bookingAttemptRequestedAt: string;
  successCount: number;
  failedCount: number;
  providerFailureCode: "CLIENT_WAREHOUSE_NOT_FOUND";
  failedUploadReportVerified: true;
  noShipmentCreatedConfirmed: true;
}

export interface AdminCourierCapabilities {
  providerId: string;
  configurationStatus:
    | "verified_contract_configured"
    | "manual_testing_enabled"
    | "contract_not_configured"
    | "incomplete";
  manualTestingEnabled: boolean;
  operationStatuses: Record<
    string,
    "live_verified" | "manual_testing" | "incomplete"
  >;
  serviceability: boolean;
  rateEstimation: boolean;
  expectedTat: boolean;
  shipmentBooking: boolean;
  bookingReconciliation: boolean;
  cancellationReconciliation: boolean;
  labelGeneration: boolean;
  shipmentCancellation: boolean;
  trackingRefresh: boolean;
  webhooks: boolean;
  pickupScheduling: boolean;
}

/*
====================================
GET ALL ORDERS - ADMIN
====================================
*/

export const getAllOrders = async ({
  page = 1,
  limit = 20,
  status = "all",
  paymentStatus = "all",
  search = "",
}: GetAllOrdersParams = {}): Promise<AdminOrdersResponse> => {
  const response =
    await API.get<AdminOrdersResponse>(
      "/admin/orders",
      {
        params: {
          page,
          limit,
          status:
            status === "all"
              ? undefined
              : status,
          paymentStatus:
            paymentStatus === "all"
              ? undefined
              : paymentStatus,
          search:
            search.trim() || undefined,
        },
      }
    );

  return response.data;
};

/*
====================================
UPDATE ORDER STATUS - ADMIN
====================================
*/

export const updateOrderStatus =
  async (
    orderId: string,
    orderStatus: AdminOrderStatus
  ): Promise<AdminOrderResponse> => {
    const response =
      await API.patch<AdminOrderResponse>(
        `/admin/orders/${orderId}/status`,
        {
          orderStatus,
        }
      );

    return response.data;
  };

 /*
====================================
GET ORDER BY ID - ADMIN
====================================
*/

export const getOrderById =
  async (
    orderId: string
  ): Promise<AdminOrderResponse> => {
    const response =
      await API.get<AdminOrderResponse>(
        `/admin/orders/${orderId}`
      );

    return response.data;
  };

export const getAdminRefundSummary = async (
  orderId: string
): Promise<AdminRefundSummaryResponse> => {
  const response = await API.get<AdminRefundSummaryResponse>(
    `/admin/orders/${orderId}/refunds`
  );
  return response.data;
};

export const submitAdminRefund = async (
  orderId: string,
  refund: AdminRefundRequest
): Promise<AdminRefundOperationResponse> => {
  const response = await API.post<AdminRefundOperationResponse>(
    `/admin/orders/${orderId}/refunds`,
    refund
  );
  return response.data;
};

export const reconcileAdminRefund = async (
  orderId: string,
  refundId: string
): Promise<AdminRefundOperationResponse> => {
  const response = await API.post<AdminRefundOperationResponse>(
    `/admin/orders/${orderId}/refunds/${refundId}/reconcile`
  );
  return response.data;
};

export const getOrderShipments = async (
    orderId: string
): Promise<AdminShipmentsResponse> => {
    const response = await API.get<AdminShipmentsResponse>(
      `/admin/orders/${orderId}/shipments`
    );
    return response.data;
};

export const getShipmentReadinessPreview = async (
  orderId: string
): Promise<AdminShipmentReadinessResponse> => {
  const response = await API.get<AdminShipmentReadinessResponse>(
    `/admin/orders/${orderId}/shipment-readiness`
  );
  return response.data;
};

export const getCourierCapabilities = async (): Promise<{
  success: boolean;
  data: AdminCourierCapabilities[];
}> => {
  const response = await API.get<{
    success: boolean;
    data: AdminCourierCapabilities[];
  }>("/admin/orders/courier-capabilities");
  return response.data;
};

export const generateOrderShipments = async (
    orderId: string,
    override?: ShipmentCourierOverride
): Promise<AdminShipmentsResponse> => {
    const response = await API.post<AdminShipmentsResponse>(
      `/admin/orders/${orderId}/shipments`,
      override ? { override } : {}
    );
    return response.data;
};

const shipmentAction = async (
    orderId: string,
    shipmentId: string,
    action: "retry" | "reconcile" | "tracking/refresh" | "label/refresh" | "cancel",
    body?: { pdfSize: "A4" | "4R" }
): Promise<AdminShipmentResponse> => {
    const response = await API.post<AdminShipmentResponse>(
      `/admin/orders/${orderId}/shipments/${shipmentId}/${action}`,
      body
    );
    return response.data;
};

export const retryShipment = (orderId: string, shipmentId: string) =>
    shipmentAction(orderId, shipmentId, "retry");

export const reconcileShipment = (orderId: string, shipmentId: string) =>
    shipmentAction(orderId, shipmentId, "reconcile");

export const confirmShipmentRejection = async (
  orderId: string,
  shipmentId: string,
  evidence: AdminShipmentRejectionEvidenceInput
): Promise<AdminShipmentResponse> => {
  const response = await API.post<AdminShipmentResponse>(
    `/admin/orders/${orderId}/shipments/${shipmentId}/reconcile-rejection`,
    evidence
  );
  return response.data;
};

export const refreshShipmentTracking = (
    orderId: string,
    shipmentId: string
) => shipmentAction(orderId, shipmentId, "tracking/refresh");

export const getShipmentTrackingHistory = async (
  orderId: string,
  shipmentId: string
): Promise<AdminShipmentTrackingHistory> => {
  const response = await API.get<{
    success: boolean;
    data: AdminShipmentTrackingHistory;
  }>(`/admin/orders/${orderId}/shipments/${shipmentId}/tracking-events`);
  return response.data.data;
};

export const retryShipmentTrackingEvent = async (
  orderId: string,
  shipmentId: string,
  eventId: string
) => {
  const response = await API.post(
    `/admin/orders/${orderId}/shipments/${shipmentId}/tracking-events/${eventId}/retry`
  );
  return response.data;
};

export const refreshShipmentLabel = (
  orderId: string,
  shipmentId: string,
  pdfSize: "A4" | "4R" = "A4"
) => shipmentAction(orderId, shipmentId, "label/refresh", { pdfSize });

export const downloadShipmentLabelDocument = async (
  orderId: string,
  shipmentId: string
): Promise<Blob> => {
  const response = await API.get<Blob>(
  `/admin/orders/${orderId}/shipments/${shipmentId}/label/document`,
  { responseType: "blob" }
  );
  return response.data;
};

export const cancelShipment = (orderId: string, shipmentId: string) =>
    shipmentAction(orderId, shipmentId, "cancel");
