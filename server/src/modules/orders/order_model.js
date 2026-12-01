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
    postalCode: { type: String, required: true },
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
      },

      tax: {
        type: Number,
        default: 0,
      },

      totalAmount: {
        type: Number,
        required: true,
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

module.exports = mongoose.model(
  "Order",
  orderSchema
);