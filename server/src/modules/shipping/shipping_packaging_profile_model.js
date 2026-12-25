const mongoose = require("mongoose");

const dimensionsSchema = new mongoose.Schema(
  {
    lengthCm: { type: Number, required: true, min: 0.01 },
    widthCm: { type: Number, required: true, min: 0.01 },
    heightCm: { type: Number, required: true, min: 0.01 },
  },
  { _id: false }
);

const shippingPackagingProfileSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      maxlength: 48,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    type: {
      type: String,
      enum: ["carton", "courier_bag", "other"],
      required: true,
    },
    internalDimensionsCm: {
      type: dimensionsSchema,
      required: true,
    },
    externalDimensionsCm: {
      type: dimensionsSchema,
      required: true,
    },
    emptyPackagingWeightKg: { type: Number, required: true, min: 0.000001 },
    maxPayloadWeightKg: { type: Number, required: true, min: 0.000001 },
    warehouseIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Warehouse",
        required: true,
      },
    ],
    compatiblePackingClasses: {
      type: [String],
      default: [],
    },
    allowSingleItemPacking: { type: Boolean, default: true, required: true },
    rotationPolicy: {
      type: String,
      enum: ["fixed", "base", "any_orthogonal"],
      default: "fixed",
      required: true,
    },
    stackingAllowed: { type: Boolean, default: false, required: true },
    isActive: { type: Boolean, default: false, required: true },
    revision: { type: Number, default: 1, min: 1, required: true },
    verificationFingerprint: { type: String, default: null },
    verifiedRevision: { type: Number, default: null },
    verifiedAt: { type: Date, default: null },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    archivedAt: { type: Date, default: null },
    archivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true, autoIndex: false, autoCreate: false }
);

shippingPackagingProfileSchema.index({ code: 1 }, { unique: true });
shippingPackagingProfileSchema.index({
  isActive: 1,
  warehouseIds: 1,
});
shippingPackagingProfileSchema.index({
  compatiblePackingClasses: 1,
  isActive: 1,
});

module.exports = mongoose.model(
  "ShippingPackagingProfile",
  shippingPackagingProfileSchema
);
