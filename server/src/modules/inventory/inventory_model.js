const mongoose = require("mongoose");

const inventorySchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    warehouse: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Warehouse",
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Inventory quantity must be a whole number",
      },
    },
    reservedQuantity: {
      type: Number,
      default: 0,
      min: 0,
      validate: [
        {
          validator: Number.isInteger,
          message: "Reserved inventory quantity must be a whole number",
        },
        {
          validator(value) {
            return value <= this.quantity;
          },
          message: "Reserved inventory quantity cannot exceed on-hand quantity",
        },
      ],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

inventorySchema.index(
  { product: 1, variantId: 1, warehouse: 1 },
  { unique: true }
);
inventorySchema.index({ warehouse: 1, isActive: 1, product: 1 });
inventorySchema.index({ product: 1, variantId: 1, isActive: 1 });

module.exports = mongoose.model("Inventory", inventorySchema);
