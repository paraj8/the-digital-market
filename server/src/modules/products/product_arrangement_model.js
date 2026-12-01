const mongoose = require("mongoose");

const productArrangementSchema = new mongoose.Schema(
  {
    scopeType: {
      type: String,
      enum: ["global", "category"],
      required: true,
    },
    scopeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      default: null,
    },
    revision: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isInteger,
    },
    initialized: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

productArrangementSchema.index(
  {
    scopeType: 1,
    scopeId: 1,
  },
  {
    unique: true,
  }
);

module.exports = mongoose.model(
  "ProductArrangement",
  productArrangementSchema
);
