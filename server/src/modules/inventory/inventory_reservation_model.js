const mongoose = require("mongoose");

const warehouseSnapshotSchema = new mongoose.Schema(
  {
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
  },
  { _id: false }
);

const reservationAllocationSchema = new mongoose.Schema(
  {
    orderItemIndex: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isInteger,
    },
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
      min: 1,
      validate: Number.isInteger,
    },
    warehouseSnapshot: {
      type: warehouseSnapshotSchema,
      required: true,
    },
  },
  { _id: false }
);

const inventoryReservationSchema = new mongoose.Schema(
  {
    order: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
      immutable: true,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    allocations: {
      type: [reservationAllocationSchema],
      required: true,
      validate: {
        validator(value) {
          return Array.isArray(value) && value.length > 0;
        },
        message: "A reservation must contain at least one allocation",
      },
    },
    status: {
      type: String,
      enum: [
        "active",
        "expired",
        "consumed",
        "released",
        "reconciliation_required",
      ],
      default: "active",
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
    releasedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

inventoryReservationSchema.index({ order: 1 }, { unique: true });
inventoryReservationSchema.index({ status: 1, expiresAt: 1 });
inventoryReservationSchema.index({ customer: 1, createdAt: -1 });

module.exports = mongoose.model(
  "InventoryReservation",
  inventoryReservationSchema
);
