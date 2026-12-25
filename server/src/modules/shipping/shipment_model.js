const mongoose = require("mongoose");

const addressSnapshotSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true },
    phone: { type: String, required: true },
    addressLine1: { type: String, required: true },
    addressLine2: { type: String, default: "" },
    landmark: { type: String, default: "" },
    city: { type: String, required: true },
    state: { type: String, required: true },
    country: { type: String, required: true },
    postalCode: { type: String, required: true, match: /^[1-9]\d{5}$/ },
    addressType: {
      type: String,
      enum: ["home", "office", "other"],
      default: "home",
    },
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
    warehouseName: { type: String, required: true },
    warehouseCode: { type: String, required: true },
    contactPerson: { type: String, default: "" },
    phone: { type: String, default: "" },
    email: { type: String, default: "" },
    addressLine1: { type: String, default: "" },
    addressLine2: { type: String, default: "" },
    pickupLocationName: { type: String, default: "" },
    city: { type: String, required: true },
    state: { type: String, required: true },
    postalCode: { type: String, required: true, match: /^[1-9]\d{5}$/ },
    country: { type: String, required: true },
  },
  { _id: false }
);

const packageContentSchema = new mongoose.Schema(
  {
    orderItemIndex: { type: Number, required: true, min: 0 },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    sku: { type: String, default: "" },
    quantity: { type: Number, required: true, min: 1 },
    unitWeightKg: { type: Number, required: true, min: 0.000001 },
    unitLengthCm: { type: Number, required: true, min: 0.000001 },
    unitWidthCm: { type: Number, required: true, min: 0.000001 },
    unitHeightCm: { type: Number, required: true, min: 0.000001 },
  },
  { _id: false }
);

const packagingProfileSnapshotSchema = new mongoose.Schema(
  {
    profileId: { type: mongoose.Schema.Types.ObjectId, default: null },
    code: { type: String, required: true },
    name: { type: String, required: true },
    type: {
      type: String,
      enum: ["carton", "courier_bag", "other"],
      required: true,
    },
    revision: { type: Number, required: true, min: 1 },
    internalDimensionsCm: {
      lengthCm: { type: Number, required: true, min: 0.000001 },
      widthCm: { type: Number, required: true, min: 0.000001 },
      heightCm: { type: Number, required: true, min: 0.000001 },
    },
    externalDimensionsCm: {
      lengthCm: { type: Number, required: true, min: 0.000001 },
      widthCm: { type: Number, required: true, min: 0.000001 },
      heightCm: { type: Number, required: true, min: 0.000001 },
    },
    emptyPackagingWeightKg: { type: Number, required: true, min: 0.000001 },
    maxPayloadWeightKg: { type: Number, required: true, min: 0.000001 },
  },
  { _id: false }
);

const placementSnapshotSchema = new mongoose.Schema(
  {
    placementId: { type: String, required: true },
    packageId: { type: String, required: true },
    orderItemIndex: { type: Number, required: true, min: 0 },
    productId: { type: mongoose.Schema.Types.ObjectId, required: true },
    variantId: { type: mongoose.Schema.Types.ObjectId, default: null },
    productName: { type: String, default: "" },
    sku: { type: String, default: "" },
    originalDimensionsCm: {
      lengthCm: { type: Number, required: true, min: 0.000001 },
      widthCm: { type: Number, required: true, min: 0.000001 },
      heightCm: { type: Number, required: true, min: 0.000001 },
    },
    orientedDimensionsCm: {
      lengthCm: { type: Number, required: true, min: 0.000001 },
      widthCm: { type: Number, required: true, min: 0.000001 },
      heightCm: { type: Number, required: true, min: 0.000001 },
    },
    xCm: { type: Number, required: true, min: 0 },
    yCm: { type: Number, required: true, min: 0 },
    zCm: { type: Number, required: true, min: 0 },
    orientation: { type: String, required: true },
    weightKg: { type: Number, required: true, min: 0.000001 },
  },
  { _id: false }
);

const packageSnapshotSchema = new mongoose.Schema(
  {
    packageNumber: { type: Number, required: true, min: 1 },
    orderItemIndex: {
      type: Number,
      required: function () {
        return !Array.isArray(this.contents) || this.contents.length === 0;
      },
      min: 0,
    },
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: function () {
        return !Array.isArray(this.contents) || this.contents.length === 0;
      },
    },
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    warehouseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Warehouse",
      required: true,
    },
    quantity: {
      type: Number,
      required: function () {
        return !Array.isArray(this.contents) || this.contents.length === 0;
      },
      min: 1,
    },
    actualWeightKg: { type: Number, required: true, min: 0 },
    volumetricWeightKg: { type: Number, required: true, min: 0 },
    chargeableWeightKg: { type: Number, required: true, min: 0 },
    lengthCm: { type: Number, required: true, min: 0 },
    widthCm: { type: Number, required: true, min: 0 },
    heightCm: { type: Number, required: true, min: 0 },
    volumeCm3: { type: Number, required: true, min: 0 },
    contents: {
      type: [packageContentSchema],
      default: undefined,
    },
    packagingProfileSnapshot: {
      type: packagingProfileSnapshotSchema,
      default: undefined,
    },
    placements: {
      type: [placementSnapshotSchema],
      default: undefined,
    },
    internalDimensionsCm: {
      lengthCm: { type: Number, default: null },
      widthCm: { type: Number, default: null },
      heightCm: { type: Number, default: null },
    },
    occupiedProductVolumeCm3: { type: Number, default: null },
    spaceUtilizationPercent: { type: Number, default: null },
    packingStrategy: { type: String, default: null },
  },
  { _id: false }
);

const comparisonSchema = new mongoose.Schema(
  {
    providerId: { type: String, required: true },
    serviceable: { type: Boolean, required: true },
    estimatedCost: { type: Number, default: null },
    currency: { type: String, default: null },
    estimatedDeliveryDays: { type: Number, default: null },
    historicalPerformance: { type: Number, default: null },
    selected: { type: Boolean, default: false },
    score: { type: Number, default: null },
    reason: { type: String, default: null },
  },
  { _id: false }
);

const providerDiagnosticSchema = new mongoose.Schema(
  {
    httpStatus: { type: Number, min: 100, max: 599, default: null },
    response: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { _id: false, strict: true }
);

const rejectionEvidenceSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["delhivery_failed_upload_report"],
      required: true,
    },
    uploadId: { type: String, required: true, maxlength: 80 },
    providerOrderReference: {
      type: String,
      required: true,
      maxlength: 50,
    },
    bookingAttemptRequestedAt: { type: Date, required: true },
    successCount: { type: Number, required: true, min: 0 },
    failedCount: { type: Number, required: true, min: 1 },
    providerFailureCode: {
      type: String,
      enum: ["CLIENT_WAREHOUSE_NOT_FOUND"],
      required: true,
    },
    failedUploadReportVerified: { type: Boolean, required: true },
    noShipmentCreatedConfirmed: { type: Boolean, required: true },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    verifiedAt: { type: Date, required: true },
  },
  { _id: false, strict: true }
);

const attemptSchema = new mongoose.Schema(
  {
    operation: {
      type: String,
      enum: ["book", "reconcile", "cancel", "tracking", "label"],
      required: true,
    },
    reconciliationTarget: {
      type: String,
      enum: ["booking", "cancellation"],
      default: null,
    },
    result: {
      type: String,
      enum: [
        "booking_confirmed",
        "booking_not_found",
        "booking_rejected",
        "booking_partial",
        "booking_rejection_confirmed",
        "cancellation_confirmed",
        "cancellation_rejected",
        "shipment_active",
        "unknown",
        "cancellation_conflict",
      ],
      default: null,
    },
    status: {
      type: String,
      enum: ["started", "succeeded", "unknown", "not_found", "failed"],
      required: true,
    },
    requestedAt: { type: Date, required: true },
    finishedAt: { type: Date, default: null },
    idempotencyKey: { type: String, required: true },
    providerShipmentReference: { type: String, default: null },
    awb: { type: String, default: null },
    errorCode: { type: String, default: null },
    safeMessage: { type: String, default: null },
    retryable: { type: Boolean, default: false },
    providerDiagnostic: {
      type: providerDiagnosticSchema,
      default: null,
    },
    rejectionEvidence: {
      type: rejectionEvidenceSchema,
      default: null,
    },
  },
  { _id: false }
);

const trackingEventSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: [
        "shipment_created",
        "pickup_scheduled",
        "picked_up",
        "pre_transit",
        "in_transit",
        "out_for_delivery",
        "delivery_attempted",
        "delivered",
        "exception",
        "lost",
        "return_to_origin",
        "unknown",
      ],
      required: true,
    },
    occurredAt: { type: Date, default: null },
    description: { type: String, default: "" },
  },
  { _id: false }
);

const shipmentSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      immutable: true,
    },
    quote: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ShippingQuote",
      required: true,
      immutable: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    shipmentKey: { type: String, required: true, immutable: true },
    providerId: { type: String, required: true, immutable: true },
    providerAccountReference: { type: String, default: null, immutable: true },
    providerOrderReference: {
      type: String,
      default: null,
      maxlength: 50,
      immutable: true,
    },
    providerCapabilities: {
      shipmentCreation: { type: Boolean, default: false },
      shipmentReconciliation: { type: Boolean, default: false },
      cancellationReconciliation: { type: Boolean, default: false },
      cancellation: { type: Boolean, default: false },
      labelRetrieval: { type: Boolean, default: false },
      tracking: { type: Boolean, default: false },
      trackingWebhookVerification: { type: Boolean, default: false },
    },
    warehouse: {
      type: warehouseSnapshotSchema,
      required: true,
      immutable: true,
    },
    destination: {
      type: addressSnapshotSchema,
      required: true,
      immutable: true,
    },
    packages: {
      type: [packageSnapshotSchema],
      required: true,
      immutable: true,
      validate: {
        validator: (value) => Array.isArray(value) && value.length > 0,
        message: "A shipment must contain at least one package.",
      },
    },
    packingPlanVersion: {
      type: Number,
      enum: [1, 2],
      default: 1,
      immutable: true,
    },
    packagePlanFingerprint: {
      type: String,
      default: null,
      immutable: true,
    },
    paymentMode: {
      type: String,
      enum: ["prepaid"],
      default: "prepaid",
      required: true,
      immutable: true,
    },
    quotedCourierCost: {
      amount: { type: Number, required: true, min: 0 },
      currency: { type: String, required: true },
    },
    actualCourierCost: {
      amount: { type: Number, min: 0, default: null },
      currency: { type: String, default: null },
    },
    providerShipmentReference: { type: String, default: null },
    awb: { type: String, default: null },
    idempotencyKey: { type: String, required: true, immutable: true },
    bookingState: {
      type: String,
      enum: [
        "booking_unknown",
        "booked",
        "booking_failed",
        "cancellation_unknown",
        "cancelled",
      ],
      required: true,
      default: "booking_unknown",
    },
    attempts: { type: [attemptSchema], default: [] },
    selection: {
      mode: {
        type: String,
        enum: ["automatic", "admin_override"],
        required: true,
      },
      reason: { type: String, required: true },
      comparisons: { type: [comparisonSchema], default: [] },
      override: {
        adminUserId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
          default: null,
        },
        reason: { type: String, default: null },
        createdAt: { type: Date, default: null },
      },
    },
    label: {
      url: { type: String, default: null },
      contentType: { type: String, default: null },
      retrievedAt: { type: Date, default: null },
    },
    tracking: {
      status: {
        type: String,
        enum: [
          "shipment_created",
          "pickup_scheduled",
          "picked_up",
          "pre_transit",
          "in_transit",
          "out_for_delivery",
          "delivery_attempted",
          "delivered",
          "exception",
          "lost",
          "return_to_origin",
          "unknown",
        ],
        default: "unknown",
      },
      lastFetchedAt: { type: Date, default: null },
      lastEventAt: { type: Date, default: null },
      handedOverAt: { type: Date, default: null },
      events: { type: [trackingEventSchema], default: [] },
    },
  },
  { timestamps: true, autoIndex: false }
);

shipmentSchema.set("toJSON", {
  transform(_document, result) {
    if (result.providerId === "delhivery" && result.label) {
      result.label.url = null;
    }
    return result;
  },
});

shipmentSchema.index(
  { order: 1, shipmentKey: 1 },
  { unique: true }
);
shipmentSchema.index(
  { idempotencyKey: 1 },
  { unique: true }
);
shipmentSchema.index({ order: 1, createdAt: 1 });
shipmentSchema.index({ bookingState: 1, updatedAt: 1 });
shipmentSchema.index(
  { providerId: 1, providerShipmentReference: 1 },
  { sparse: true }
);

module.exports = mongoose.model("Shipment", shipmentSchema);
