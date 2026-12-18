const mongoose = require("mongoose");

const measurementSnapshotSchema = new mongoose.Schema(
  {
    weight: { type: mongoose.Schema.Types.Mixed, default: null },
    weightUnitPresent: { type: Boolean, required: true },
    weightUnit: { type: mongoose.Schema.Types.Mixed, default: null },
    length: { type: mongoose.Schema.Types.Mixed, default: null },
    width: { type: mongoose.Schema.Types.Mixed, default: null },
    height: { type: mongoose.Schema.Types.Mixed, default: null },
    effectiveWeightKg: { type: Number, default: null },
    effectiveLengthCm: { type: Number, default: null },
    effectiveWidthCm: { type: Number, default: null },
    effectiveHeightCm: { type: Number, default: null },
  },
  { _id: false }
);

const shippingMeasurementAuditSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    productTitle: { type: String, required: true },
    productSku: { type: String, required: true },
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    variantSku: { type: String, default: "" },
    action: {
      type: String,
      enum: [
        "correct_product",
        "correct_variant",
        "verify_variant_fallback",
      ],
      required: true,
    },
    before: {
      type: measurementSnapshotSchema,
      required: true,
    },
    after: {
      type: measurementSnapshotSchema,
      required: true,
    },
    reason: { type: String, default: "", maxlength: 500 },
    productVersionBefore: { type: Number, required: true, min: 0 },
    productVersionAfter: { type: Number, required: true, min: 0 },
    adminUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
    autoIndex: false,
    autoCreate: false,
  }
);

shippingMeasurementAuditSchema.index(
  { product: 1, variantId: 1, createdAt: -1, _id: -1 },
  { name: "product_variant_createdAt_history" }
);

module.exports = mongoose.model(
  "ProductShippingMeasurementAudit",
  shippingMeasurementAuditSchema
);
