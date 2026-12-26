const mongoose = require("mongoose");

const dimensionsSchema = new mongoose.Schema(
  {
    lengthCm: { type: Number, min: 0.01 },
    widthCm: { type: Number, min: 0.01 },
    heightCm: { type: Number, min: 0.01 },
  },
  { _id: false }
);

const nominalDimensionsSchema = new mongoose.Schema(
  {
    lengthCm: { type: Number, min: 0.01 },
    widthCm: { type: Number, min: 0.01 },
  },
  { _id: false }
);

const flexibleBagConstraintsSchema = new mongoose.Schema(
  {
    usableOpeningWidthCm: { type: Number, min: 0.01 },
    usableBagLengthCm: { type: Number, min: 0.01 },
    sealingAllowanceCm: { type: Number, min: 0 },
    maximumFillThicknessCm: { type: Number, min: 0.01 },
    maximumGirthCm: { type: Number, min: 0.01 },
    externalDimensionAllowanceCm: {
      lengthCm: { type: Number, min: 0 },
      widthCm: { type: Number, min: 0 },
      heightCm: { type: Number, min: 0 },
    },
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
    geometry: {
      type: String,
      enum: ["rigid", "flexible_bag"],
      default: "rigid",
      required: true,
    },
    flexibleBagConstraints: {
      type: flexibleBagConstraintsSchema,
      default: null,
    },
    nominalSizePresetKey: {
      type: String,
      enum: [
        "6x8",
        "8x6",
        "8x10",
        "8x12",
        "10x12",
        "10x14",
        "12x16",
        "14x18",
        "16x20",
        "18x24",
      ],
      default: null,
    },
    nominalDimensionsCm: {
      type: nominalDimensionsSchema,
      default: null,
    },
    internalDimensionsCm: {
      type: dimensionsSchema,
      default: null,
    },
    externalDimensionsCm: {
      type: dimensionsSchema,
      default: null,
    },
    emptyPackagingWeightKg: { type: Number, min: 0.000001, default: null },
    maxPayloadWeightKg: { type: Number, min: 0.000001, default: null },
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
    isDefault: { type: Boolean, default: false, required: true },
    isDefaultForSize: { type: Boolean, default: false, required: true },
    assignmentVersion: { type: Number, default: 0, min: 0, required: true },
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
shippingPackagingProfileSchema.index(
  { isDefault: 1 },
  { unique: true, partialFilterExpression: { isDefault: true } }
);
shippingPackagingProfileSchema.index(
  { nominalSizePresetKey: 1 },
  {
    unique: true,
    partialFilterExpression: { isDefaultForSize: true },
  }
);

module.exports = mongoose.model(
  "ShippingPackagingProfile",
  shippingPackagingProfileSchema
);
