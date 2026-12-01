const mongoose = require("mongoose");

const productArrangementEntrySchema = new mongoose.Schema(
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
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    position: {
      type: Number,
      required: true,
      min: 0,
      validate: Number.isInteger,
    },
  },
  {
    timestamps: true,
  }
);

productArrangementEntrySchema.index(
  {
    scopeType: 1,
    scopeId: 1,
    productId: 1,
  },
  {
    unique: true,
  }
);

productArrangementEntrySchema.index(
  {
    scopeType: 1,
    scopeId: 1,
    position: 1,
  },
  {
    unique: true,
  }
);

productArrangementEntrySchema.index({
  productId: 1,
});

module.exports = mongoose.model(
  "ProductArrangementEntry",
  productArrangementEntrySchema
);
