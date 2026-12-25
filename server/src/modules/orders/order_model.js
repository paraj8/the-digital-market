const mongoose = require("mongoose");

const orderAllocationSchema = new mongoose.Schema(
  {
    warehouseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Warehouse",
      required: true,
    },
    warehouseName: { type: String, required: true },
    warehouseCode: { type: String, required: true },
    contactPerson: { type: String, required: true },
    phone: { type: String, required: true },
    email: { type: String, default: "" },
    addressLine1: { type: String, required: true },
    addressLine2: { type: String, default: "" },
    city: { type: String, required: true },
    state: { type: String, required: true },
    postalCode: { type: String, required: true, match: /^[1-9]\d{5}$/ },
    country: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const orderItemSchema =
  new mongoose.Schema(
    {
      product: {
        type:
          mongoose.Schema.Types.ObjectId,
        ref: "Product",
        required: true,
      },

      variantId: {
        type: mongoose.Schema.Types.ObjectId,
        default: null,
      },

      attributes: {
        type: Map,
        of: String,
        default: {},
      },

      sku: {
        type: String,
        default: "",
      },

      title: {
        type: String,
        required: true,
      },

      image: {
        type: String,
        default: "",
      },

      price: {
        type: Number,
        required: true,
      },

      quantity: {
        type: Number,
        required: true,
        min: 1,
      },

      subtotal: {
        type: Number,
        required: true,
      },

      inventoryMode: {
        type: String,
        enum: ["legacy", "warehouse", "untracked"],
        default: "legacy",
      },

      shippingRequired: {
        type: Boolean,
        default: true,
      },

      isDigital: {
        type: Boolean,
        default: false,
      },

      shippingChargeType: {
        type: String,
        enum: ["free", "charge"],
        default: "free",
      },

      shippingWeight: {
        type: Number,
        default: null,
        min: 0,
      },

      shippingLength: {
        type: Number,
        default: null,
        min: 0,
      },

      shippingWidth: {
        type: Number,
        default: null,
        min: 0,
      },

      shippingHeight: {
        type: Number,
        default: null,
        min: 0,
      },

      stockDeductedQuantity: {
        type: Number,
        default: 0,
        min: 0,
      },

      allocations: {
        type: [orderAllocationSchema],
        default: [],
      },
    },
    {
      _id: false,
    }
  );

const shippingDestinationSchema = new mongoose.Schema(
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

const shippingServiceabilityEvidenceSchema = new mongoose.Schema(
  {
    evidenceId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    providerId: {
      type: String,
      enum: ["delhivery"],
      required: true,
    },
    customerId: {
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
    serviceable: { type: Boolean, required: true },
    prepaidSupported: { type: Boolean, required: true },
    pickupSupported: { type: Boolean, required: true },
    outOfDeliveryArea: { type: Boolean, required: true },
    addressFingerprint: { type: String, required: true },
    orderItemsFingerprint: { type: String, required: true },
    inputFingerprint: { type: String, default: null },
    verifiedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    boundAt: { type: Date, required: true },
  },
  { _id: false }
);

const shippingQuoteSnapshotPackageContentSchema = new mongoose.Schema(
  {
    orderItemIndex: { type: Number, required: true, min: 0 },
    productId: { type: mongoose.Schema.Types.ObjectId, required: true },
    variantId: { type: mongoose.Schema.Types.ObjectId, default: null },
    sku: { type: String, default: "" },
    quantity: { type: Number, required: true, min: 1 },
    unitWeightKg: { type: Number, required: true, min: 0.000001 },
    unitLengthCm: { type: Number, required: true, min: 0.000001 },
    unitWidthCm: { type: Number, required: true, min: 0.000001 },
    unitHeightCm: { type: Number, required: true, min: 0.000001 },
  },
  { _id: false }
);

const shippingQuoteSnapshotProfileSchema = new mongoose.Schema(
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

const shippingQuoteSnapshotPlacementSchema = new mongoose.Schema(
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

const shippingQuoteSnapshotPackageSchema = new mongoose.Schema(
  {
    packageNumber: { type: Number, required: true, min: 1 },
    orderItemIndex: { type: Number, default: null, min: 0 },
    productId: { type: mongoose.Schema.Types.ObjectId, default: null },
    variantId: { type: mongoose.Schema.Types.ObjectId, default: null },
    warehouseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Warehouse",
      required: true,
    },
    shippingChargeType: {
      type: String,
      enum: ["free", "charge"],
      default: "free",
    },
    quantity: { type: Number, default: 1, min: 1 },
    actualWeightKg: { type: Number, required: true, min: 0 },
    volumetricWeightKg: { type: Number, required: true, min: 0 },
    chargeableWeightKg: { type: Number, required: true, min: 0 },
    lengthCm: { type: Number, required: true, min: 0 },
    widthCm: { type: Number, required: true, min: 0 },
    heightCm: { type: Number, required: true, min: 0 },
    volumeCm3: { type: Number, required: true, min: 0 },
    contents: {
      type: [shippingQuoteSnapshotPackageContentSchema],
      default: undefined,
    },
    packagingProfileSnapshot: {
      type: shippingQuoteSnapshotProfileSchema,
      default: undefined,
    },
    placements: {
      type: [shippingQuoteSnapshotPlacementSchema],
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

const shippingQuoteSnapshotRateSchema = new mongoose.Schema(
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

const shippingQuoteSnapshotAllocationSchema = new mongoose.Schema(
  {
    orderItemIndex: { type: Number, required: true, min: 0 },
    productId: { type: mongoose.Schema.Types.ObjectId, required: true },
    variantId: { type: mongoose.Schema.Types.ObjectId, default: null },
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
      postalCode: { type: String, required: true, match: /^[1-9]\d{5}$/ },
      country: { type: String, required: true },
      quantity: { type: Number, required: true, min: 1 },
    },
  },
  { _id: false }
);

const shippingQuotePricingPolicySnapshotSchema = new mongoose.Schema(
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
      validate: Number.isSafeInteger,
    },
    carrierTaxTreatment: {
      type: String,
      enum: ["unknown"],
      required: true,
    },
  },
  { _id: false }
);

const shippingQuoteSnapshotSchema = new mongoose.Schema(
  {
    quoteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ShippingQuote",
      required: true,
    },
    inputFingerprint: { type: String, required: true },
    packagePlanFingerprint: { type: String, default: null },
    providerId: { type: String, default: null },
    shippingMethod: {
      type: String,
      enum: ["none", "free", "charge"],
      required: true,
    },
    quotedCourierCost: {
      amount: { type: Number, default: null, min: 0 },
      currency: { type: String, default: null },
    },
    customerShippingCharge: { type: Number, required: true, min: 0 },
    pricingPolicy: {
      type: shippingQuotePricingPolicySnapshotSchema,
      required: true,
    },
    packages: {
      type: [shippingQuoteSnapshotPackageSchema],
      default: [],
    },
    packageRateEstimates: {
      type: [shippingQuoteSnapshotRateSchema],
      default: [],
    },
    allocations: {
      type: [shippingQuoteSnapshotAllocationSchema],
      default: [],
    },
  },
  { _id: false }
);

const orderSchema =
  new mongoose.Schema(
    {
      /*
      ====================================
      USER
      ====================================
      */

      user: {
        type:
          mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },

      /*
      ====================================
      ORDER ITEMS
      ====================================
      */

      items: [orderItemSchema],

      /*
      ====================================
      SHIPPING ADDRESS
      ====================================
      */

      shippingAddress: {
        type:
          mongoose.Schema.Types.ObjectId,
        ref: "Address",
        required: true,
      },

      shippingDestination: {
        type: shippingDestinationSchema,
        default: null,
        immutable: true,
      },

      shippingMethod: {
        type: String,
        enum: ["none", "free", "charge", "included"],
        default: "none",
        immutable: true,
      },

      shippingQuote: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "ShippingQuote",
        default: null,
        immutable: true,
      },

      shippingQuoteSnapshot: {
        type: shippingQuoteSnapshotSchema,
        default: null,
        immutable: true,
      },

      shippingServiceabilityEvidence: {
        type: shippingServiceabilityEvidenceSchema,
        default: null,
      },

      customerShippingCharge: {
        type: Number,
        default: 0,
        min: 0,
        immutable: true,
      },

      inventoryReservation: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "InventoryReservation",
        default: null,
      },

      reservationExpiresAt: {
        type: Date,
        default: null,
      },

      reservationRequired: {
        type: Boolean,
        default: false,
      },

      fulfilmentStatus: {
        type: String,
        enum: [
          "not_started",
          "reserved",
          "ready",
          "expired",
          "reconciliation_required",
          "booking",
          "booking_unknown",
          "booked",
          "partially_shipped",
          "shipped",
          "delivered",
          "shipment_cancelled",
          "tracking_exception",
        ],
        default: "not_started",
      },

      /*
      ====================================
      COUPON
      ====================================
      */

      coupon: {
        type:
          mongoose.Schema.Types.ObjectId,
        ref: "Coupon",
        default: null,
      },

      /*
      ====================================
      AMOUNTS
      ====================================
      */

      subtotal: {
        type: Number,
        required: true,
      },

      discount: {
        type: Number,
        default: 0,
      },

      additionalDiscount: {
        type: Number,
        default: 0,
        min: 0,
      },

      shippingCharge: {
        type: Number,
        default: 0,
        immutable: true,
      },

      tax: {
        type: Number,
        default: 0,
      },

      totalAmount: {
        type: Number,
        required: true,
      },

      paymentAmountPaise: {
        type: Number,
        default: null,
        min: 1,
        validate: {
          validator: (value) =>
            value === null || Number.isSafeInteger(value),
          message: "Payment amount must be a safe whole number of paise.",
        },
      },

      paymentCurrency: {
        type: String,
        default: null,
      },

      paymentAmountLockedAt: {
        type: Date,
        default: null,
      },

      paymentCaptureStatus: {
        type: String,
        enum: ["unknown", "captured"],
        default: "unknown",
      },

      paymentCapturedAt: {
        type: Date,
        default: null,
      },

      /*
      ====================================
      CHECKOUT MODE
      ====================================

      cart:
      Customer checked out the
      entire shopping cart.

      buyNow:
      Customer purchased a specific
      product directly.
      */

      checkoutMode: {
        type: String,
        enum: [
          "cart",
          "buyNow",
        ],
        default: "cart",
      },

      /*
      ====================================
      PAYMENT METHOD
      ====================================
      */

      paymentMethod: {
        type: String,
        enum: ["CashFree", "Razorpay"],
        default: "CashFree",
      },

      paymentProvider: {
        type: String,
        enum: ["CashFree", "Razorpay"],
        default: null,
      },

      razorpayOrderId: {
        type: String,
        default: null,
      },

      razorpayPaymentId: {
        type: String,
        default: null,
      },

      cashfreeOrderId: {
        type: String,
        default: null,
      },

      paymentTransactionId: {
        type: String,
        default: null,
      },

      paymentProcessing: {
        type: Boolean,
        default: false,
      },

      inventoryStatus: {
        type: String,
        enum: ["not_deducted", "deducted", "restored"],
        default: "not_deducted",
      },

      /*
      ====================================
      PAYMENT STATUS
      ====================================
      */

      paymentStatus: {
        type: String,
        enum: [
          "pending",
          "paid",
          "failed",
          "refunded",
        ],
        default: "pending",
      },

      /*
      ====================================
      ORDER STATUS
      ====================================
      */

      orderStatus: {
        type: String,
        enum: [
          "pending",
          "confirmed",
          "processing",
          "shipped",
          "delivered",
          "cancelled",
        ],
        default: "pending",
      },

      /*
      ====================================
      NOTES
      ====================================
      */

      notes: {
        type: String,
        default: "",
      },
    },
    {
      timestamps: true,
    }
  );

orderSchema.index({ user: 1, createdAt: -1, _id: -1 });
orderSchema.index({ createdAt: -1, paymentStatus: 1 });
orderSchema.index({ orderStatus: 1, createdAt: -1, _id: -1 });
orderSchema.index({ paymentStatus: 1, createdAt: -1, _id: -1 });
orderSchema.index({ "items.product": 1, paymentStatus: 1, createdAt: -1 });
orderSchema.index({ paymentStatus: 1, user: 1 });

orderSchema.pre("validate", function () {
  if (
    this.isModified("totalAmount") &&
    (this.razorpayOrderId || this.paymentAmountLockedAt)
  ) {
    const error = new Error(
      "Order total cannot change after the Razorpay payment order is created."
    );
    error.code = "ORDER_PAYMENT_AMOUNT_LOCKED";
    throw error;
  }
});

orderSchema.pre(
  ["updateOne", "updateMany", "findOneAndUpdate"],
  async function () {
    const update = this.getUpdate() || {};
    const modifiesTotal =
      Object.prototype.hasOwnProperty.call(update, "totalAmount") ||
      ["$set", "$inc", "$unset", "$mul", "$min", "$max", "$rename"].some(
        (operator) =>
          update[operator] &&
          Object.prototype.hasOwnProperty.call(
            update[operator],
            "totalAmount"
          )
      );
    if (!modifiesTotal) {
      return;
    }

    const lockedOrderQuery = this.model.exists({
      $and: [
        this.getFilter(),
        {
          $or: [
            { razorpayOrderId: { $ne: null } },
            { paymentAmountLockedAt: { $ne: null } },
          ],
        },
      ],
    });
    const session = this.getOptions().session;
    if (session) {
      lockedOrderQuery.session(session);
    }
    if (await lockedOrderQuery) {
      const error = new Error(
        "Order total cannot change after the Razorpay payment order is created."
      );
      error.code = "ORDER_PAYMENT_AMOUNT_LOCKED";
      throw error;
    }
  }
);

module.exports = mongoose.model(
  "Order",
  orderSchema
);