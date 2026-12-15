const mongoose = require("mongoose");

const serviceabilityEvidenceSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    addressId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Address",
      required: true,
    },
    pinCode: {
      type: String,
      required: true,
      match: /^[1-9]\d{5}$/,
    },
    addressFingerprint: {
      type: String,
      required: true,
    },
    orderItemsFingerprint: {
      type: String,
      required: true,
    },
    inputFingerprint: {
      type: String,
      required: true,
    },
    serviceabilityResult: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    status: {
      type: String,
      enum: ["verified", "bound"],
      default: "verified",
      required: true,
    },
    boundOrder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      default: null,
    },
    verifiedAt: {
      type: Date,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    boundAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

serviceabilityEvidenceSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);
serviceabilityEvidenceSchema.index({
  user: 1,
  addressId: 1,
  inputFingerprint: 1,
  status: 1,
  expiresAt: 1,
});

module.exports = mongoose.model(
  "ShippingServiceabilityEvidence",
  serviceabilityEvidenceSchema
);
