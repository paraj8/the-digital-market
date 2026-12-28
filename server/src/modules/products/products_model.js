const mongoose = require("mongoose")
const { classes: packingClassDefinitions } = require(
  "../../../../shared/packing_classes.json"
);
const packingClassValues = packingClassDefinitions.map(
  (packingClass) => packingClass.value
);

const shippingMeasurementVerificationSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ["verified"],
      required: true,
    },
    source: {
      type: String,
      enum: ["product", "variant", "product_fallback"],
      required: true,
    },
    fingerprint: {
      type: String,
      required: true,
    },
    verifiedAt: {
      type: Date,
      required: true,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { _id: false }
);

const packingPolicyVerificationSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ["verified"],
      required: true,
    },
    fingerprint: { type: String, required: true },
    verifiedAt: { type: Date, required: true },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { _id: false }
);

const packingPolicySchema = new mongoose.Schema(
  {
    consolidationMode: {
      type: String,
      enum: ["combine", "separate", "compatible_class"],
      default: "combine",
      required: true,
    },
    combineWithOthers: { type: Boolean, default: true },
    requiresSeparatePackaging: { type: Boolean, default: false },
    compatibilityClass: {
      type: String,
      default: null,
      trim: true,
      lowercase: true,
      maxlength: 64,
    },
    rotationPolicy: {
      type: String,
      enum: ["fixed", "base", "any_orthogonal"],
      default: "fixed",
      required: true,
    },
    stackingAllowed: { type: Boolean, default: false, required: true },
    maxStackLoadKg: { type: Number, default: null, min: 0.000001 },
    measurementBasis: {
      type: String,
      enum: ["sellable_unit_excluding_outer_packaging"],
      default: null,
    },
    verification: {
      type: packingPolicyVerificationSchema,
      default: undefined,
    },
  },
  { _id: false }
);

const productSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },

    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    shortDescription: {
      type: String,
      default: "",
    },

    description: {
      type: String,
      default: "",
    },

    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },

    sku: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },

    brand: {
      type: String,
      default: "",
      trim: true,
    },

    hasVariants: {
      type: Boolean,
      default: false,
    },

    variantAttributes: [
      {
        name: {
          type: String,
          required: true,
          trim: true,
        },
        values: {
          type: [String],
          default: [],
        },
      },
    ],

    variants: [
      {
        attributes: {
          type: Map,
          of: String,
          required: true,
        },
        sku: {
          type: String,
          required: true,
          uppercase: true,
          trim: true,
        },
        costPrice: {
          type: Number,
          default: 0,
          min: 0,
        },
        price: {
          type: Number,
          required: true,
          min: 0,
        },
        salePrice: {
          type: Number,
          default: 0,
          min: 0,
        },
        stock: {
          type: Number,
          default: 0,
          min: 0,
        },
        legacyStock: {
          type: Number,
          default: null,
          min: 0,
        },
        isActive: {
          type: Boolean,
          default: true,
        },
        weight: {
          type: Number,
          default: null,
          min: 0,
        },
        weightUnit: {
          type: String,
          enum: ["kg"],
          default: "kg",
        },
        length: {
          type: Number,
          default: null,
          min: 0,
        },
        width: {
          type: Number,
          default: null,
          min: 0,
        },
        height: {
          type: Number,
          default: null,
          min: 0,
        },
        shippingMeasurementVerification: {
          type: shippingMeasurementVerificationSchema,
          default: undefined,
        },
        packingPolicyOverride: {
          type: Boolean,
          default: false,
        },
        packingPolicy: {
          type: packingPolicySchema,
          default: undefined,
        },
        packagingProfileOverride: {
          type: Boolean,
          default: false,
        },
        packagingProfileId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "ShippingPackagingProfile",
          default: null,
        },
        packagingType: {
          type: String,
          enum: ["envelope", "carton"],
          default: null,
        },
      },
    ],

    images: [
      {
        url: {
          type: String,
          required: true,
        },
        publicId: {
          type: String,
          required: true,
        },
      },
    ],

    // Pricing
    costPrice: {
      type: Number,
      default: 0,
      min: 0,
    },

    price: {
      type: Number,
      required: true,
      min: 0,
    },

    salePrice: {
      type: Number,
      default: 0,
      min: 0,
    },

    gstRate: {
      type: Number,
      default: 18,
      min: 0,
      max: 100,
    },

    gstIncluded: {
      type: Boolean,
      default: true,
    },

    // Inventory
    stock: {
      type: Number,
      default: 0,
      min: 0,
    },

    inventoryMode: {
      type: String,
      enum: ["legacy", "warehouse"],
      default: "legacy",
    },

    legacyStock: {
      type: Number,
      default: null,
      min: 0,
    },

    lowStockThreshold: {
      type: Number,
      default: 5,
      min: 0,
    },

    trackInventory: {
      type: Boolean,
      default: true,
    },

    allowBackorder: {
      type: Boolean,
      default: false,
    },

    // Shipping
    weight: {
      type: Number,
      default: 0,
      min: 0,
    },

    // Schema defaults can hide absent legacy metadata on hydrated documents;
    // the measurement audit reads the raw collection when checking this field.
    weightUnit: {
      type: String,
      enum: ["kg"],
      default: "kg",
    },

    length: {
      type: Number,
      default: 0,
      min: 0,
    },

    width: {
      type: Number,
      default: 0,
      min: 0,
    },

    height: {
      type: Number,
      default: 0,
      min: 0,
    },

    shippingMeasurementVerification: {
      type: shippingMeasurementVerificationSchema,
      default: undefined,
    },

    packingPolicy: {
      type: packingPolicySchema,
      default: () => ({}),
    },
    packagingProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ShippingPackagingProfile",
      default: null,
    },

    shippingRequired: {
      type: Boolean,
      default: true,
    },

    shippingClass: {
      type: String,
      enum: packingClassValues,
      default: "light",
    },

    // Safe default for existing products: do not charge the customer.
    shippingChargeType: {
      type: String,
      enum: ["free", "charge"],
      default: "free",
    },

    packagingType: {
      type: String,
      enum: ["envelope", "carton"],
      default: null,
    },

    // Product Type
    isDigital: {
      type: Boolean,
      default: false,
    },

    downloadUrl: {
      type: String,
      default: "",
    },

    // Tax & Compliance
    hsnCode: {
      type: String,
      default: "",
    },

    // Product Status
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

    isFeatured: {
      type: Boolean,
      default: false,
    },

    returnable: {
      type: Boolean,
      default: false,
    },

    codAvailable: {
      type: Boolean,
      default: true,
    },

    // Tags
    tags: [
      {
        type: String,
        trim: true,
      },
    ],

    // Analytics
    views: {
      type: Number,
      default: 0,
      min: 0,
    },

    salesCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    // Ratings
    ratingsAverage: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },

    ratingsCount: {
      type: Number,
      default: 0,
      min: 0,
    },

    // SEO
    seoTitle: {
      type: String,
      default: "",
    },

    seoDescription: {
      type: String,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

// Search Index
productSchema.index({
  title: "text",
  description: "text",
  brand: "text",
});

// Useful Query Indexes
productSchema.index({
  category: 1,
});

productSchema.index({
  isFeatured: 1,
});

productSchema.index({
  isActive: 1,
});

productSchema.index({
  price: 1,
});

module.exports = mongoose.model(
  "Product",
  productSchema
);