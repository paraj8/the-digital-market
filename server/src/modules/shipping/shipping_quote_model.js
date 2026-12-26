const mongoose = require("mongoose");

const pricingPolicySchema = new mongoose.Schema(
  {
    policy: {
      type: String,
      enum: [
        "configured_free",
        "courier_estimate_pass_through",
        "not_required",
      ],
      required: true,
    },
    version: { type: Number, required: true, min: 1 },
    markupPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isSafeInteger,
        message: "Shipping markup must be stored as whole paise.",
      },
    },
    carrierTaxTreatment: {
      type: String,
      enum: ["unknown"],
      required: true,
    },
  },
  { _id: false }
);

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
    postalCode: { type: String, required: true, match: /^[1-9]\d{5}$/ },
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
      immutable: true,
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
      postalCode: { type: String, required: true, match: /^[1-9]\d{5}$/ },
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

const flexibleBagConstraintsSchema = new mongoose.Schema(
  {
    usableOpeningWidthCm: { type: Number, required: true, min: 0.000001 },
    usableBagLengthCm: { type: Number, required: true, min: 0.000001 },
    sealingAllowanceCm: { type: Number, required: true, min: 0 },
    maximumFillThicknessCm: { type: Number, required: true, min: 0.000001 },
    maximumGirthCm: { type: Number, required: true, min: 0.000001 },
    externalDimensionAllowanceCm: {
      lengthCm: { type: Number, required: true, min: 0 },
      widthCm: { type: Number, required: true, min: 0 },
      heightCm: { type: Number, required: true, min: 0 },
    },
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
    geometry: {
      type: String,
      enum: ["rigid", "flexible_bag"],
      default: "rigid",
    },
    flexibleBagConstraints: {
      type: flexibleBagConstraintsSchema,
      default: null,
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

const placementSchema = new mongoose.Schema(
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
    shippingChargeType: {
      type: String,
      enum: ["free", "charge"],
      default: "free",
      immutable: true,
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
      type: [placementSchema],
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

const packageRateEstimateSchema = new mongoose.Schema(
  {
    packageNumber: { type: Number, required: true, min: 1 },
    warehouseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Warehouse",
      required: true,
    },
    shippingChargeType: {
      type: String,
      enum: ["free", "charge"],
      required: true,
    },
    providerId: { type: String, required: true },
    estimatedCostPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    customerShippingChargePaise: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isSafeInteger,
    },
    currency: { type: String, required: true, match: /^[A-Z]{3}$/ },
    estimatedDeliveryDays: { type: Number, default: null, min: 0 },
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
      immutable: true,
    },
    request: {
      addressId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Address",
        required: true,
        immutable: true,
      },
      mode: {
        type: String,
        enum: ["cart", "buyNow"],
        required: true,
        immutable: true,
      },
      productId: {
        type: mongoose.Schema.Types.ObjectId,
        default: null,
        immutable: true,
      },
      variantId: {
        type: mongoose.Schema.Types.ObjectId,
        default: null,
        immutable: true,
      },
      quantity: { type: Number, default: null, immutable: true },
    },
    destination: {
      type: destinationSchema,
      required: true,
      immutable: true,
    },
    allocations: {
      type: [allocationSchema],
      default: [],
      immutable: true,
    },
    packagePlan: {
      packingPlanVersion: {
        type: Number,
        enum: [1, 2, 3],
        default: 1,
        immutable: true,
      },
      fingerprint: { type: String, default: null, immutable: true },
      packingMethod: { type: String, required: true, immutable: true },
      packingNote: { type: String, required: true, immutable: true },
      packages: {
        type: [packageSchema],
        default: [],
        immutable: true,
      },
    },
    packageRateEstimates: {
      type: [packageRateEstimateSchema],
      default: [],
      immutable: true,
    },
    providerOptions: {
      type: [providerOptionSchema],
      default: [],
      immutable: true,
    },
    shippingMethod: {
      type: String,
      enum: ["none", "free", "charge"],
      default: null,
      immutable: true,
    },
    pricingPolicy: {
      type: pricingPolicySchema,
      default: undefined,
      immutable: true,
    },
    selection: {
      mode: {
        type: String,
        enum: ["automatic", "admin_override"],
        default: "automatic",
        immutable: true,
      },
      providerId: { type: String, default: null, immutable: true },
      reason: { type: String, default: null, immutable: true },
      comparisons: {
        type: [providerOptionSchema],
        default: [],
        immutable: true,
      },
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
      immutable: true,
      validate: {
        validator: (value) =>
          Number.isFinite(value) &&
          Math.abs(value * 100 - Math.round(value * 100)) <= 1e-7,
        message: "Customer shipping charge must be representable in paise.",
      },
    },
    quotedCourierCost: {
      amount: {
        type: Number,
        default: null,
        min: 0,
        immutable: true,
        validate: {
          validator: (value) =>
            value == null ||
            (Number.isFinite(value) &&
              Math.abs(value * 100 - Math.round(value * 100)) <= 1e-7),
          message: "Courier estimate must be representable in paise.",
        },
      },
      currency: { type: String, default: null, immutable: true },
    },
    inputFingerprint: { type: String, required: true, immutable: true },
    expiresAt: { type: Date, required: true, immutable: true },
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
