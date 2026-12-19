const mongoose = require("mongoose");

const TRACKING_STATUSES = [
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
];

const locationSchema = new mongoose.Schema(
  {
    city: { type: String, default: null, maxlength: 120 },
    state: { type: String, default: null, maxlength: 120 },
    country: { type: String, default: null, maxlength: 120 },
    postalCode: { type: String, default: null, maxlength: 24 },
  },
  { _id: false }
);

const trackingEventSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      immutable: true,
    },
    shipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Shipment",
      required: true,
      immutable: true,
    },
    providerId: { type: String, required: true, immutable: true },
    providerAccountReference: {
      type: String,
      default: null,
      immutable: true,
    },
    providerTrackingIdentifier: {
      type: String,
      required: true,
      immutable: true,
    },
    providerEventId: { type: String, default: null, immutable: true },
    eventCode: { type: String, required: true, immutable: true },
    description: { type: String, default: "", maxlength: 500, immutable: true },
    status: {
      type: String,
      enum: TRACKING_STATUSES,
      required: true,
      immutable: true,
    },
    occurredAt: { type: Date, default: null, immutable: true },
    timestampIssue: {
      type: String,
      enum: ["missing", "invalid", null],
      default: null,
      immutable: true,
    },
    receivedAt: { type: Date, required: true, immutable: true },
    location: { type: locationSchema, default: null, immutable: true },
    source: {
      type: String,
      enum: ["webhook", "polling", "manual"],
      required: true,
      immutable: true,
    },
    deduplicationKey: { type: String, required: true, immutable: true },
    processingStatus: {
      type: String,
      enum: ["pending", "processing", "accepted", "ignored", "failed"],
      default: "pending",
      required: true,
    },
    processingAttempts: { type: Number, default: 0, min: 0 },
    manualRetryCount: { type: Number, default: 0, min: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    claimToken: { type: String, default: null },
    leaseExpiresAt: { type: Date, default: null },
    processedAt: { type: Date, default: null },
    failureCode: { type: String, default: null, maxlength: 100 },
    safeFailureMessage: { type: String, default: null, maxlength: 300 },
    ignoredReason: { type: String, default: null, maxlength: 300 },
  },
  { timestamps: true, autoIndex: false }
);

trackingEventSchema.index({ deduplicationKey: 1 }, { unique: true });
trackingEventSchema.index(
  {
    providerId: 1,
    providerAccountReference: 1,
    providerTrackingIdentifier: 1,
    providerEventId: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      providerEventId: { $type: "string" },
    },
  }
);
trackingEventSchema.index({ shipment: 1, occurredAt: -1, receivedAt: -1 });
trackingEventSchema.index({ order: 1, occurredAt: -1, receivedAt: -1 });
trackingEventSchema.index({
  processingStatus: 1,
  nextAttemptAt: 1,
  leaseExpiresAt: 1,
  receivedAt: 1,
});

module.exports = mongoose.model("TrackingEvent", trackingEventSchema);
module.exports.TRACKING_STATUSES = TRACKING_STATUSES;
