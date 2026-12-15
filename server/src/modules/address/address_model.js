const mongoose = require("mongoose");

const addressSchema =
  new mongoose.Schema(
    {
      user: {
        type:
          mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },

      fullName: {
        type: String,
        required: true,
        trim: true,
      },

      phone: {
        type: String,
        required: true,
      },

      addressLine1: {
        type: String,
        required: true,
      },

      addressLine2: {
        type: String,
        default: "",
      },

      landmark: {
        type: String,
        default: "",
      },

      city: {
        type: String,
        required: true,
      },

      state: {
        type: String,
        required: true,
      },

      country: {
        type: String,
        default: "India",
      },

      postalCode: {
        type: String,
        required: true,
        trim: true,
        match: /^[1-9]\d{5}$/,
      },

      addressType: {
        type: String,
        enum: [
          "home",
          "office",
          "other",
        ],
        default: "home",
      },

      isDefault: {
        type: Boolean,
        default: false,
      },
    },
    {
      timestamps: true,
    }
  );

addressSchema.index({ user: 1, isDefault: -1, createdAt: -1 });

module.exports = mongoose.model(
  "Address",
  addressSchema
);