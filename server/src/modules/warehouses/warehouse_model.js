const mongoose = require("mongoose");

const warehouseSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 32,
    },
    contactPerson: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 24,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      maxlength: 254,
    },
    addressLine1: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    addressLine2: {
      type: String,
      trim: true,
      default: "",
      maxlength: 200,
    },
    city: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    state: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    postalCode: {
      type: String,
      required: true,
      trim: true,
      match: /^[1-9]\d{5}$/,
    },
    country: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    delhiveryPickupLocationName: {
      type: String,
      default: null,
      maxlength: 120,
    },
    delhiveryPickupLocationVerifiedAt: {
      type: Date,
      default: null,
    },
    delhiveryPickupLocationVerifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    delhiveryPickupLocationReviewRequiredAt: {
      type: Date,
      default: null,
    },
    delhiveryPickupLocationReviewReason: {
      type: String,
      enum: ["CLIENT_WAREHOUSE_NOT_FOUND"],
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

warehouseSchema.index({ code: 1 }, { unique: true });
warehouseSchema.index({ isActive: 1, name: 1 });

module.exports = mongoose.model("Warehouse", warehouseSchema);
