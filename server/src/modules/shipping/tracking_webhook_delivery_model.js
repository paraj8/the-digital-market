const mongoose = require("mongoose");
const { TRACKING_STATUSES } = require("./tracking_event_model");

const webhookEventSchema = new mongoose.Schema(
  {
    providerEventId: { type: String, default: null, maxlength: 200 },
    eventCode: { type: String, required: true, maxlength: 100 },
    status: { type: String, enum: TRACKING_STATUSES, required: true },
    occurredAt: { type: Date, default: null },
    timestampIssue: {
      type: String,
      enum: ["missing", "invalid", null],
      default: null,
    },
    description: { type: String, default: "", maxlength: 500 },
    location: {
      city: { type: String, default: null, maxlength: 120 },
      state: { type: String, default: null, maxlength: 120 },
      country: { type: String, default: null, maxlength: 120 },
      postalCode: { type: String, default: null, maxlength: 24 },
    },
  },
  { _id: false }
);

const trackingWebhookDeliverySchema = new mongoose.Schema(
  {
    providerId: { type: String, required: true, immutable: true },
    providerAccountReference: {
      type: String,
      default: null,
      immutable: true,
    },
    providerDeliveryId: {
      type: String,
      default: null,
      immutable: true,
      maxlength: 200,
    },
    deliveryKey: { type: String, required: true, immutable: true },
    payloadFingerprint: { type: String, required: true, immutable: true },
    providerTrackingIdentifier: {
      type: String,
      required: true,
      immutable: true,
      maxlength: 160,
    },
    events: { type: [webhookEventSchema], default: [], immutable: true },
    receivedAt: { type: Date, required: true, immutable: true },
    verifiedAt: { type: Date, required: true, immutable: true },
    processingStatus: {
      type: String,
      enum: ["pending", "processing", "processed", "failed"],
      default: "pending",
      required: true,
    },
    processingAttempts: { type: Number, default: 0, min: 0 },
    manualRetryCount: { type: Number, default: 0, min: 0 },
    lastManualRetryBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    lastManualRetryAt: { type: Date, default: null },
    duplicateCount: { type: Number, default: 0, min: 0 },
    conflictingDuplicateCount: { type: Number, default: 0, min: 0 },
    lastDuplicateAt: { type: Date, default: null },
    nextAttemptAt: { type: Date, default: Date.now },
    claimToken: { type: String, default: null },
    leaseExpiresAt: { type: Date, default: null },
    trackingEventIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: "TrackingEvent",
      default: [],
    },
    failedEventCount: { type: Number, default: 0, min: 0 },
    processedAt: { type: Date, default: null },
    failureCode: { type: String, default: null, maxlength: 100 },
    safeFailureMessage: { type: String, default: null, maxlength: 300 },
  },
  { timestamps: true, autoIndex: false }
);

trackingWebhookDeliverySchema.index(
  { providerId: 1, providerAccountReference: 1, deliveryKey: 1 },
  { unique: true }
);
trackingWebhookDeliverySchema.index({
  processingStatus: 1,
  nextAttemptAt: 1,
  leaseExpiresAt: 1,
  receivedAt: 1,
});
trackingWebhookDeliverySchema.index({ providerId: 1, receivedAt: -1 });

module.exports = mongoose.model(
  "TrackingWebhookDelivery",
  trackingWebhookDeliverySchema
);
