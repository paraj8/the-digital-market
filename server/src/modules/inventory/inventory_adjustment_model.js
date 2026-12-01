const mongoose = require("mongoose");

const inventoryAdjustmentSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    productTitle: {
      type: String,
      required: true,
    },
    productSku: {
      type: String,
      required: true,
    },
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    variantSku: {
      type: String,
      default: "",
    },
    variantAttributes: {
      type: Map,
      of: String,
      default: {},
    },
    warehouse: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Warehouse",
      required: true,
    },
    warehouseName: {
      type: String,
      required: true,
    },
    warehouseCode: {
      type: String,
      required: true,
    },
    previousQuantity: {
      type: Number,
      required: true,
      min: 0,
    },
    newQuantity: {
      type: Number,
      required: true,
      min: 0,
    },
    adjustmentType: {
      type: String,
      required: true,
      enum: [
        "product_assignment",
        "manual_adjustment",
        "order_deduction",
        "order_restoration",
      ],
    },
    reason: {
      type: String,
      default: "",
      maxlength: 500,
    },
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      default: null,
    },
    adminUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

inventoryAdjustmentSchema.index({ product: 1, createdAt: -1 });
inventoryAdjustmentSchema.index({ warehouse: 1, createdAt: -1 });
inventoryAdjustmentSchema.index({ order: 1, adjustmentType: 1 });
inventoryAdjustmentSchema.index({ createdAt: -1, _id: -1 });

module.exports = mongoose.model(
  "InventoryAdjustment",
  inventoryAdjustmentSchema
);
