const mongoose = require("mongoose");

const destinationSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true },
    phone: { type: String, required: true },
    addressLine1: { type: String, required: true },
    addressLine2: { type: String, default: "" },
    landmark: { type: String, default: "" },
    city: { type: String, required: true },
    state: { type: String, required: true },
    country: { type: String, required: true },
    postalCode: { type: String, required: true },
    addressType: {
      type: String,
      enum: ["home", "office", "other"],
      default: "home",
    },
  },
  { _id: false }
);

const allocationSchema = new mongoose.Schema(
  {
    orderItemIndex: { type: Number, required: true, min: 0 },
    productId: { type: mongoose.Schema.Types.ObjectId, required: true },
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    quantity: { type: Number, required: true, min: 1 },
    shippingChargeType: {
      type: String,
      enum: ["free", "charge"],
      default: "free",
    },
    warehouse: {
      warehouseId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Warehouse",
        required: true,
      },
      warehouseName: { type: String, required: true },
      warehouseCode: { type: String, required: true },
      city: { type: String, required: true },
      state: { type: String, required: true },
      postalCode: { type: String, required: true },
      country: { type: String, required: true },
      quantity: { type: Number, required: true, min: 1 },
    },
  },
  { _id: false }
);

const packageContentSchema = new mongoose.Schema(
  {
    orderItemIndex: { type: Number, required: true, min: 0 },
    productId: { type: mongoose.Schema.Types.ObjectId, required: true },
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

const packageSchema = new mongoose.Schema(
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
    warehouseName: { type: String, default: "" },
    warehouseCode: { type: String, default: "" },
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
  },
  { _id: false }
);

const providerOptionSchema = new mongoose.Schema(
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

const shippingQuoteSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    request: {
      addressId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Address",
        required: true,
      },
      mode: { type: String, enum: ["cart", "buyNow"], required: true },
      productId: {
        type: mongoose.Schema.Types.ObjectId,
        default: null,
      },
      variantId: {
        type: mongoose.Schema.Types.ObjectId,
        default: null,
      },
      quantity: { type: Number, default: null },
    },
    destination: { type: destinationSchema, required: true },
    allocations: { type: [allocationSchema], default: [] },
    packagePlan: {
      packingPlanVersion: {
        type: Number,
        enum: [1, 2],
        default: 1,
      },
      fingerprint: { type: String, default: null },
      packingMethod: { type: String, required: true },
      packingNote: { type: String, required: true },
      packages: { type: [packageSchema], default: [] },
    },
    providerOptions: { type: [providerOptionSchema], default: [] },
    selection: {
      mode: {
        type: String,
        enum: ["automatic", "admin_override"],
        default: "automatic",
      },
      providerId: { type: String, default: null },
      reason: { type: String, default: null },
      comparisons: { type: [providerOptionSchema], default: [] },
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
    customerShippingCharge: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: (value) => value === 0,
        message: "Customer shipping charge must remain zero.",
      },
    },
    quotedCourierCost: {
      amount: { type: Number, required: true, min: 0 },
      currency: { type: String, required: true },
    },
    inputFingerprint: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    boundOrder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      default: null,
    },
    boundAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ["quoted", "used", "expired"],
      default: "quoted",
    },
  },
  { timestamps: true }
);

shippingQuoteSchema.index({ user: 1, createdAt: -1 });
shippingQuoteSchema.index({ expiresAt: 1, status: 1 });
shippingQuoteSchema.index({ boundOrder: 1 }, { sparse: true });

module.exports = mongoose.model("ShippingQuote", shippingQuoteSchema);
