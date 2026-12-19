const mongoose = require("mongoose");

const refundWebhookEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, immutable: true },
    eventType: { type: String, required: true, immutable: true },
    providerPaymentId: { type: String, default: null, immutable: true },
    providerRefundId: { type: String, default: null, immutable: true },
    outcome: {
      type: String,
      enum: ["processed", "ignored"],
      required: true,
    },
    receivedAt: { type: Date, required: true, default: Date.now },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true, autoIndex: false, autoCreate: false }
);

refundWebhookEventSchema.index({ eventId: 1 }, { unique: true });

module.exports =
  mongoose.models.RefundWebhookEvent ||
  mongoose.model("RefundWebhookEvent", refundWebhookEventSchema);
