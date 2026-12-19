const mongoose = require("mongoose");

const reconciliationEntrySchema = new mongoose.Schema(
  {
    outcome: {
      type: String,
      enum: [
        "request_started",
        "provider_pending",
        "provider_processed",
        "provider_failed",
        "request_unknown",
        "reconciled",
        "not_found",
        "webhook",
        "provider_mismatch",
      ],
      required: true,
    },
    providerRefundId: { type: String, default: null },
    providerStatus: { type: String, default: null },
    recordedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

const paymentRefundSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      immutable: true,
    },
    providerPaymentId: { type: String, required: true, immutable: true },
    capturedAmountPaise: {
      type: Number,
      required: true,
      immutable: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    forwardDeliveryDeductionPaise: { type: Number, required: true, min: 0 },
    rtoDeductionPaise: { type: Number, required: true, min: 0 },
    otherDeductionPaise: { type: Number, required: true, min: 0 },
    suggestedAmountPaise: { type: Number, required: true, min: 0 },
    finalAmountPaise: { type: Number, required: true, min: 100 },
    deductionExplanation: { type: String, default: "", maxlength: 1000 },
    overrideExplanation: { type: String, default: "", maxlength: 1000 },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    adminNotes: { type: String, default: "", maxlength: 2000 },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    idempotencyKey: { type: String, required: true, immutable: true },
    providerReceipt: { type: String, required: true, immutable: true },
    providerRefundId: { type: String, default: null },
    status: {
      type: String,
      enum: [
        "requested",
        "submitting",
        "pending",
        "processed",
        "failed",
        "unknown",
      ],
      required: true,
    },
    balanceReserved: { type: Boolean, required: true, default: true },
    submissionLock: { type: Boolean, required: true, default: true },
    reconciliationHistory: {
      type: [reconciliationEntrySchema],
      default: [],
    },
  },
  { timestamps: true, autoIndex: false, autoCreate: false }
);

paymentRefundSchema.index({ idempotencyKey: 1 }, { unique: true });
paymentRefundSchema.index(
  { providerPaymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { submissionLock: true },
    name: "one_refund_submission_per_payment",
  }
);
paymentRefundSchema.index({ order: 1, createdAt: -1 });
paymentRefundSchema.index(
  { providerRefundId: 1 },
  {
    unique: true,
    partialFilterExpression: { providerRefundId: { $type: "string" } },
    name: "unique_provider_refund_id",
  }
);

module.exports =
  mongoose.models.PaymentRefund ||
  mongoose.model("PaymentRefund", paymentRefundSchema);
