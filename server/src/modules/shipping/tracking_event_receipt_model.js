const mongoose = require("mongoose");

const trackingEventReceiptSchema = new mongoose.Schema(
  {
    providerId: { type: String, required: true, immutable: true },
    providerAccountReference: {
      type: String,
      default: null,
      immutable: true,
    },
    source: {
      type: String,
      enum: ["webhook", "polling", "manual", "invalid"],
      required: true,
      immutable: true,
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },
    providerTrackingIdentifier: {
      type: String,
      default: null,
      immutable: true,
    },
    providerEventId: { type: String, default: null, immutable: true },
    deduplicationKey: { type: String, default: null, immutable: true },
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      default: null,
      immutable: true,
    },
    shipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Shipment",
      default: null,
      immutable: true,
    },
    trackingEvent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TrackingEvent",
      default: null,
      immutable: true,
    },
    receivedAt: { type: Date, required: true, immutable: true },
    outcome: {
      type: String,
      enum: ["received", "accepted", "duplicate", "ignored", "failed"],
      default: "received",
      required: true,
    },
    failureCode: { type: String, default: null, maxlength: 100 },
    safeMessage: { type: String, default: null, maxlength: 300 },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true, autoIndex: false }
);

trackingEventReceiptSchema.index({
  order: 1,
  shipment: 1,
  receivedAt: -1,
});
trackingEventReceiptSchema.index({
  providerId: 1,
  outcome: 1,
  receivedAt: -1,
});
trackingEventReceiptSchema.index({ trackingEvent: 1, receivedAt: -1 });

module.exports = mongoose.model(
  "TrackingEventReceipt",
  trackingEventReceiptSchema
);
