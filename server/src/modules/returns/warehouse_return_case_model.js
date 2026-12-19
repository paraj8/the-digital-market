const mongoose = require("mongoose");

const evidenceReferenceSchema = new mongoose.Schema(
  {
    reference: { type: String, required: true, trim: true, maxlength: 500 },
    description: { type: String, default: "", trim: true, maxlength: 300 },
  },
  { _id: false }
);

const warehouseSnapshotSchema = new mongoose.Schema(
  {
    warehouseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Warehouse",
      required: true,
    },
    warehouseName: { type: String, required: true, maxlength: 120 },
    warehouseCode: { type: String, required: true, maxlength: 32 },
  },
  { _id: false }
);

const returnLineSchema = new mongoose.Schema(
  {
    sourcePackageNumber: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: Number.isInteger,
    },
    sourceOrderItemIndex: {
      type: Number,
      required: true,
      min: 0,
      immutable: true,
      validate: Number.isInteger,
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      immutable: true,
    },
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      immutable: true,
    },
    productTitle: { type: String, required: true, immutable: true },
    productSku: { type: String, default: "", immutable: true },
    variantSku: { type: String, default: "", immutable: true },
    shippedQuantity: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: Number.isInteger,
    },
    authorizedReturnQuantity: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isInteger,
    },
    authorizationHistory: [
      {
        requestKey: { type: String, required: true, maxlength: 128 },
        previousQuantity: {
          type: Number,
          required: true,
          min: 1,
          validate: Number.isSafeInteger,
        },
        addedQuantity: {
          type: Number,
          required: true,
          min: 1,
          validate: Number.isSafeInteger,
        },
        newQuantity: {
          type: Number,
          required: true,
          min: 1,
          validate: Number.isSafeInteger,
        },
        reason: { type: String, required: true, maxlength: 1000 },
        evidenceReferences: {
          type: [evidenceReferenceSchema],
          required: true,
        },
        authorizedBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          required: true,
        },
        authorizedAt: { type: Date, required: true },
      },
    ],
    receivedQuantity: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },
    sellableQuantity: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },
    damagedQuantity: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },
    missingQuantity: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },
    mismatchedQuantity: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },
    inventoryAdjustment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InventoryAdjustment",
      default: null,
    },
    inventoryRestorationKey: { type: String, default: null },
  },
  { _id: true }
);

const receiptLineSchema = new mongoose.Schema(
  {
    sourcePackageNumber: { type: Number, required: true, min: 1 },
    sourceOrderItemIndex: { type: Number, required: true, min: 0 },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
  },
  { _id: false }
);

const receiptRecordSchema = new mongoose.Schema(
  {
    requestKey: { type: String, required: true, maxlength: 128 },
    requestFingerprint: { type: String, required: true, maxlength: 64 },
    receivingWarehouse: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Warehouse",
      required: true,
    },
    receivingWarehouseSnapshot: {
      type: warehouseSnapshotSchema,
      required: true,
    },
    physicalReceiptConfirmed: { type: Boolean, required: true, enum: [true] },
    receiptClosed: { type: Boolean, required: true, default: false },
    lines: { type: [receiptLineSchema], required: true },
    notes: { type: String, default: "", maxlength: 2000 },
    evidenceReferences: { type: [evidenceReferenceSchema], default: [] },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    receivedAt: { type: Date, required: true },
  },
  { timestamps: false }
);

const inspectionLineSchema = new mongoose.Schema(
  {
    sourcePackageNumber: { type: Number, required: true, min: 1 },
    sourceOrderItemIndex: { type: Number, required: true, min: 0 },
    inspectedQuantity: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    sellableQuantity: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    damagedQuantity: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    mismatchedQuantity: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
  },
  { _id: false }
);

const inspectionRecordSchema = new mongoose.Schema(
  {
    requestKey: { type: String, required: true, maxlength: 128 },
    requestFingerprint: { type: String, required: true, maxlength: 64 },
    physicalInspectionConfirmed: { type: Boolean, required: true, enum: [true] },
    lines: { type: [inspectionLineSchema], required: true },
    notes: { type: String, required: true, trim: true, maxlength: 2000 },
    evidenceReferences: { type: [evidenceReferenceSchema], default: [] },
    inspectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    inspectedAt: { type: Date, required: true },
  },
  { timestamps: false }
);

const expenseEvidenceSchema = new mongoose.Schema(
  {
    requestKey: { type: String, required: true, maxlength: 128 },
    requestFingerprint: { type: String, required: true, maxlength: 64 },
    amountMinor: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      match: /^[A-Z]{3}$/,
    },
    description: { type: String, required: true, trim: true, maxlength: 300 },
    evidenceReferences: { type: [evidenceReferenceSchema], required: true },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    recordedAt: { type: Date, required: true },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    verifiedAt: { type: Date, required: true },
  },
  { _id: true }
);

const refundReviewSchema = new mongoose.Schema(
  {
    outcome: {
      type: String,
      enum: ["not_reviewed", "no_refund", "refunds_processed"],
      default: "not_reviewed",
      required: true,
    },
    reason: { type: String, default: "", maxlength: 1000 },
    refunds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "PaymentRefund",
      },
    ],
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: { type: Date, default: null },
  },
  { _id: false }
);

const auditEntrySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: [
        "case_created",
        "quantity_authorized",
        "status_changed",
        "receipt_recorded",
        "inspection_recorded",
        "expense_recorded",
        "receiving_warehouse_set",
        "inventory_restored",
        "non_sellable_disposition",
        "refund_reviewed",
        "case_completed",
      ],
      required: true,
    },
    fromStatus: { type: String, default: null },
    toStatus: { type: String, default: null },
    reason: { type: String, required: true, maxlength: 1000 },
    evidenceReferences: { type: [evidenceReferenceSchema], default: [] },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    occurredAt: { type: Date, required: true },
  },
  { _id: false }
);

const authorizationRequestSchema = new mongoose.Schema(
  {
    requestKey: { type: String, required: true, maxlength: 128 },
    requestFingerprint: { type: String, required: true, maxlength: 64 },
    reason: { type: String, required: true, maxlength: 1000 },
    evidenceReferences: { type: [evidenceReferenceSchema], required: true },
    authorizedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    authorizedAt: { type: Date, required: true },
  },
  { _id: false }
);

const warehouseReturnCaseSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      immutable: true,
    },
    sourceShipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Shipment",
      required: true,
      immutable: true,
    },
    providerId: { type: String, required: true, immutable: true },
    sourceAwb: { type: String, default: null, immutable: true },
    originalDispatchWarehouse: {
      type: warehouseSnapshotSchema,
      required: true,
      immutable: true,
    },
    receivingWarehouse: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Warehouse",
      default: null,
    },
    receivingWarehouseSnapshot: {
      type: warehouseSnapshotSchema,
      default: null,
    },
    status: {
      type: String,
      enum: [
        "rto_initiated",
        "return_in_transit",
        "received",
        "inspection_pending",
        "inspection_completed",
        "inventory_adjustment_pending",
        "refund_review",
        "completed",
        "reconciliation_required",
      ],
      required: true,
    },
    externalVerification: {
      sourceDescription: { type: String, required: true, maxlength: 500 },
      verifiedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
      verifiedAt: { type: Date, required: true },
      evidenceReferences: { type: [evidenceReferenceSchema], default: [] },
    },
    forwardExpenseEvidence: {
      type: expenseEvidenceSchema,
      default: null,
      immutable: true,
    },
    lines: {
      type: [returnLineSchema],
      required: true,
      validate: {
        validator: (lines) => Array.isArray(lines) && lines.length > 0,
        message: "A return case requires at least one authorized item line.",
      },
    },
    authorizationRequests: {
      type: [authorizationRequestSchema],
      default: [],
    },
    receipts: { type: [receiptRecordSchema], default: [] },
    receiptClosedAt: { type: Date, default: null },
    receiptClosedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    inspections: { type: [inspectionRecordSchema], default: [] },
    rtoExpenseEvidence: { type: [expenseEvidenceSchema], default: [] },
    nonSellableDisposition: {
      status: {
        type: String,
        enum: ["pending", "quarantined", "disposed", "not_required"],
        default: "pending",
      },
      reason: { type: String, default: "", maxlength: 1000 },
      recordedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
      },
      recordedAt: { type: Date, default: null },
    },
    inventoryAdjustments: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "InventoryAdjustment",
      },
    ],
    refundReview: { type: refundReviewSchema, default: () => ({}) },
    auditHistory: { type: [auditEntrySchema], default: [] },
  },
  {
    timestamps: true,
    autoIndex: false,
    autoCreate: false,
    optimisticConcurrency: true,
  }
);

warehouseReturnCaseSchema.index(
  { sourceShipment: 1 },
  { unique: true, name: "unique_return_case_per_source_shipment" }
);
warehouseReturnCaseSchema.index(
  { order: 1, createdAt: -1 },
  { name: "return_cases_by_order" }
);
warehouseReturnCaseSchema.index(
  { receivingWarehouse: 1, status: 1, updatedAt: -1 },
  { name: "warehouse_return_queue" }
);
warehouseReturnCaseSchema.index({ sourceAwb: 1 }, { name: "return_cases_by_awb" });
warehouseReturnCaseSchema.index(
  { status: 1, updatedAt: -1 },
  { name: "return_cases_by_status" }
);

module.exports =
  mongoose.models.WarehouseReturnCase ||
  mongoose.model("WarehouseReturnCase", warehouseReturnCaseSchema);
