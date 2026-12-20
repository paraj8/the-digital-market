import { adminApi as API } from "../../api/axios";

export type WarehouseReturnStatus =
  | "rto_initiated"
  | "return_in_transit"
  | "received"
  | "inspection_pending"
  | "inspection_completed"
  | "inventory_adjustment_pending"
  | "refund_review"
  | "completed"
  | "reconciliation_required";

export interface WarehouseReturnLine {
  _id?: string;
  sourcePackageNumber: number;
  sourceOrderItemIndex: number;
  product: string;
  variantId: string | null;
  productTitle: string;
  productSku: string;
  variantSku: string;
  shippedQuantity: number;
  authorizedReturnQuantity: number;
  receivedQuantity: number;
  sellableQuantity: number;
  damagedQuantity: number;
  missingQuantity: number;
  mismatchedQuantity: number;
  inventoryAdjustment: string | null;
}

export interface WarehouseReturnCase {
  _id: string;
  order: string;
  sourceShipment: string;
  sourceAwb: string | null;
  providerId: string;
  status: WarehouseReturnStatus;
  receivingWarehouse: string | null;
  receivingWarehouseSnapshot: {
    warehouseId: string;
    warehouseName: string;
    warehouseCode: string;
  } | null;
  originalDispatchWarehouse: {
    warehouseId: string;
    warehouseName: string;
    warehouseCode: string;
  };
  lines: WarehouseReturnLine[];
  authorizationRequests?: {
    requestKey: string;
    reason: string;
    authorizedAt: string;
  }[];
  receiptClosedAt: string | null;
  receipts: {
    receivedAt: string;
    notes: string;
    lines: { sourcePackageNumber: number; sourceOrderItemIndex: number; quantity: number }[];
  }[];
  inspections: {
    inspectedAt: string;
    notes: string;
    lines: {
      sourcePackageNumber: number;
      sourceOrderItemIndex: number;
      inspectedQuantity: number;
      sellableQuantity: number;
      damagedQuantity: number;
      mismatchedQuantity: number;
    }[];
  }[];
  forwardExpenseEvidence: {
    amountMinor: number;
    currency: string;
    description: string;
    evidenceReferences: { reference: string; description: string }[];
  } | null;
  rtoExpenseEvidence: {
    amountMinor: number;
    currency: string;
    description: string;
    evidenceReferences: { reference: string; description: string }[];
  }[];
  refundReview: {
    outcome: "not_reviewed" | "no_refund" | "refunds_processed";
    reason: string;
    refunds: string[];
  };
  nonSellableDisposition: {
    status: "pending" | "quarantined" | "disposed" | "not_required";
    reason: string;
  };
  auditHistory: {
    action: string;
    reason: string;
    actor: string;
    occurredAt: string;
  }[];
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseReturnListResponse {
  success: boolean;
  data: {
    cases: WarehouseReturnCase[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
    counts: {
      returnInTransit: number;
      awaitingReceipt: number;
      awaitingInspection: number;
      inventoryAdjustmentPending: number;
      refundReview: number;
      completed: number;
      byStatus: Record<WarehouseReturnStatus, number>;
    };
    inventoryRestorationEnabled: boolean;
    inventoryRestorationDisabledReason: string | null;
  };
}

interface ReturnApiResponse<T> {
  success: boolean;
  data: T;
}

export interface WarehouseReturnFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: WarehouseReturnStatus | "";
  warehouseId?: string;
  dateFrom?: string;
  dateTo?: string;
}

export const getAdminReturnCases = async (
  filters: WarehouseReturnFilters = {}
) => {
  const response = await API.get<WarehouseReturnListResponse>(
    "/admin/returns",
    { params: filters }
  );
  return response.data;
};

export const getAdminReturnCasesForOrder = async (orderId: string) => {
  const response = await API.get<
    ReturnApiResponse<{
      cases: WarehouseReturnCase[];
      inventoryRestorationEnabled: boolean;
      inventoryRestorationDisabledReason: string | null;
    }>
  >(
    `/admin/returns/orders/${orderId}`
  );
  return response.data.data;
};

export const createAdminReturnCase = async (
  input: Record<string, unknown>
) => {
  const response = await API.post<ReturnApiResponse<WarehouseReturnCase>>(
    "/admin/returns",
    input
  );
  return response.data.data;
};

const postReturnAction = async (
  caseId: string,
  action: string,
  input: Record<string, unknown>
) => {
  const response = await API.post<ReturnApiResponse<WarehouseReturnCase>>(
    `/admin/returns/${caseId}/${action}`,
    input
  );
  return response.data.data;
};

export const transitionAdminReturnCase = (
  caseId: string,
  input: Record<string, unknown>
) => postReturnAction(caseId, "transition", input);

export const authorizeAdminReturnQuantities = (
  caseId: string,
  input: Record<string, unknown>
) => postReturnAction(caseId, "authorizations", input);

export const recordAdminReturnReceipt = (
  caseId: string,
  input: Record<string, unknown>
) => postReturnAction(caseId, "receipts", input);

export const recordAdminReturnInspection = (
  caseId: string,
  input: Record<string, unknown>
) => postReturnAction(caseId, "inspections", input);

export const recordAdminReturnExpense = (
  caseId: string,
  input: Record<string, unknown>
) => postReturnAction(caseId, "expenses", input);

export const recordAdminReturnDisposition = (
  caseId: string,
  input: Record<string, unknown>
) => postReturnAction(caseId, "non-sellable-disposition", input);

export const restoreAdminReturnInventory = (
  caseId: string,
  input: Record<string, unknown>
) => postReturnAction(caseId, "inventory-restoration", input);

export const resolveAdminReturnRefundReview = (
  caseId: string,
  input: Record<string, unknown>
) => postReturnAction(caseId, "refund-review", input);

export const completeAdminReturnCase = (
  caseId: string,
  input: { reason: string }
) => postReturnAction(caseId, "complete", input);

export const createReturnRequestKey = () => crypto.randomUUID();
