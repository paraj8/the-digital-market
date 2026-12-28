const Product = require(
  "../products_model"
);
const mongoose = require("mongoose");
const Order = require("../../orders/order_model");
const Inventory = require("../../inventory/inventory_model");
const InventoryReservation = require("../../inventory/inventory_reservation_model");
const Shipment = require("../../shipping/shipment_model");
const Cart = require("../../carts/cart_model");
const Wishlist = require("../../wishlist/wishlist_model");
const ShippingPackagingProfile = require(
  "../../shipping/shipping_packaging_profile_model"
);
const ShippingQuote = require(
  "../../shipping/shipping_quote_model"
);
const {
  isPackagingProfileVerified,
} = require("../../shipping/shipping_packaging_profile_service");
const inventoryService = require("../../inventory/inventory_service");
const {
  getEffectivePackingPolicy,
  normalizePackingPolicy,
} = require("../../shipping/shipping_packing_policy");
const {
  isPackagingProfileCompatible,
  isPackagingTypeCompatible,
} = require("../../shipping/effective_packaging_configuration");

const productArrangementService = require(
  "../product_arrangement_service"
);

const slugify = require(
  "slugify"
);

const {
  uploadImage,
  deleteImage,
} = require(
  "../../../services/cloudinary_service"
);

const parseInventoryMode = (value, fallback = "legacy") => {
  const mode = value === undefined ? fallback : value;
  if (mode !== "legacy" && mode !== "warehouse") {
    throw new Error("Invalid inventory mode");
  }
  return mode;
};

const createProductOperationError = (message, statusCode = 409) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const toAttributesObject = (attributes) => {
  if (attributes instanceof Map) {
    return Object.fromEntries(attributes);
  }
  if (attributes && typeof attributes === "object" && !Array.isArray(attributes)) {
    return { ...attributes };
  }
  return {};
};

const getInventoryModeTransitionPreview = async (
  product,
  requestedMode,
  assignments
) => {
  if (product.inventoryMode === requestedMode) {
    return null;
  }

  const [activeReservation, unresolvedOrder, activeShipment, quotedQuote] =
    await Promise.all([
      InventoryReservation.exists({
        status: { $in: ["active", "reconciliation_required"] },
        "allocations.product": product._id,
      }),
      Order.exists({
        "items.product": product._id,
        orderStatus: { $nin: ["delivered", "cancelled"] },
      }),
      Shipment.exists({
        "packages.productId": product._id,
        bookingState: { $nin: ["cancelled"] },
      }),
      ShippingQuote.exists({
        status: "quoted",
        boundOrder: null,
        $or: [
          { "allocations.productId": product._id },
          { "request.productId": product._id },
        ],
      }),
    ]);

  if (activeReservation) {
    throw createProductOperationError(
      "Inventory mode cannot be changed while active inventory reservations exist."
    );
  }
  if (unresolvedOrder) {
    throw createProductOperationError(
      "Inventory mode cannot be changed while unresolved orders contain this product."
    );
  }
  if (activeShipment) {
    throw createProductOperationError(
      "Inventory mode cannot be changed while an active shipment contains this product."
    );
  }

  if (requestedMode === "legacy") {
    const rows = await Inventory.find({
      product: product._id,
      isActive: true,
    }).lean();
    const reservedRows = rows.filter(
      (row) => (row.reservedQuantity ?? 0) > 0
    );
    if (reservedRows.length > 0) {
      throw createProductOperationError(
        "Inventory mode cannot be changed while warehouse stock has active reservations."
      );
    }
    if (product.hasVariants) {
      const totals = new Map();
      for (const row of rows) {
        const key = String(row.variantId ?? "");
        totals.set(key, (totals.get(key) ?? 0) + row.quantity);
      }
      const variants = product.variants.map((variant) => ({
        id: String(variant._id),
        name: Object.entries(toAttributesObject(variant.attributes))
          .map(([name, value]) => `${name}: ${value}`)
          .join(" / ") || variant.sku,
        currentStock:
          (totals.get(String(variant._id)) ?? 0) ||
          (variant.legacyStock ?? variant.stock ?? 0),
        proposedStock:
          (totals.get(String(variant._id)) ?? 0) ||
          (variant.legacyStock ?? variant.stock ?? 0),
      }));
      return {
        from: "warehouse",
        to: "legacy",
        currentStock: variants.reduce((sum, variant) => sum + variant.currentStock, 0),
        proposedStock: variants.reduce((sum, variant) => sum + variant.currentStock, 0),
        variants,
        activeQuotedCheckout: Boolean(quotedQuote),
      };
    }
    const warehouseStock = rows.reduce((sum, row) => sum + row.quantity, 0);
    const currentStock =
      warehouseStock > 0
        ? warehouseStock
        : product.legacyStock ?? product.stock ?? 0;
    return {
      from: "warehouse",
      to: "legacy",
      currentStock,
      proposedStock: currentStock,
      variants: [],
      activeQuotedCheckout: Boolean(quotedQuote),
    };
  }

  if (!Array.isArray(assignments) || assignments.length === 0) {
    throw createProductOperationError(
      "Assign warehouse quantities before switching to warehouse inventory."
    );
  }
  if (product.hasVariants) {
    const totals = new Map();
    for (const assignment of assignments) {
      let variant = null;
      if (assignment.variantId) {
        variant = product.variants.id(assignment.variantId);
      } else if (assignment.variantAttributes) {
        const entries = Object.entries(assignment.variantAttributes);
        variant = product.variants.find((candidate) => {
          const attributes = toAttributesObject(candidate.attributes);
          return entries.every(([name, value]) => attributes[name] === value);
        });
      }
      if (!variant) {
        throw createProductOperationError(
          "Each warehouse assignment must identify a valid product variant."
        );
      }
      const key = String(variant._id);
      totals.set(key, (totals.get(key) ?? 0) + assignment.quantity);
    }
    const variants = product.variants.map((variant) => {
      const existing = variant.legacyStock ?? variant.stock ?? 0;
      const proposed = totals.get(String(variant._id)) ?? 0;
      if (existing !== proposed) {
        throw createProductOperationError(
          `Warehouse stock for ${variant.sku} must reconcile exactly: current ${existing}, proposed ${proposed}.`,
          409
        );
      }
      return {
        id: String(variant._id),
        name: variant.sku,
        currentStock: existing,
        proposedStock: proposed,
      };
    });
    return {
      from: "legacy",
      to: "warehouse",
      currentStock: variants.reduce((sum, variant) => sum + variant.currentStock, 0),
      proposedStock: variants.reduce((sum, variant) => sum + variant.proposedStock, 0),
      variants,
      activeQuotedCheckout: Boolean(quotedQuote),
    };
  }

  const currentStock = product.legacyStock ?? product.stock ?? 0;
  const proposedStock = assignments.reduce(
    (sum, assignment) => sum + assignment.quantity,
    0
  );
  if (currentStock !== proposedStock) {
    throw createProductOperationError(
      `Warehouse stock must reconcile exactly: current ${currentStock}, proposed ${proposedStock}.`
    );
  }
  return {
    from: "legacy",
    to: "warehouse",
    currentStock,
    proposedStock,
    variants: [],
    activeQuotedCheckout: Boolean(quotedQuote),
  };
};

const parseBooleanField = (value, fieldName) => {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  throw new Error(`Invalid ${fieldName} value`);
};

const normalizePackagingProfileId = (value, label) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const id = String(value);
  if (!mongoose.isValidObjectId(id)) {
    throw new Error(`${label} is invalid`);
  }
  return id;
};

const normalizeProductTags = (value) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return [];

  const expand = (input) => {
    if (Array.isArray(input)) return input.flatMap(expand);
    if (typeof input !== "string") {
      throw new Error("Invalid tags data");
    }

    const tag = input.trim();
    if (!tag) return [];
    if (
      (tag.startsWith("[") && tag.endsWith("]")) ||
      (tag.startsWith('"') && tag.endsWith('"'))
    ) {
      try {
        const parsed = JSON.parse(tag);
        if (Array.isArray(parsed)) return parsed.flatMap(expand);
        if (
          typeof parsed === "string" &&
          parsed.trim().startsWith("[") &&
          parsed.trim().endsWith("]")
        ) {
          return expand(parsed);
        }
      } catch {
        // Keep legitimate literal punctuation when the value is not a tag array.
      }
    }
    return [tag];
  };

  const seen = new Set();
  return expand(value)
    .map((tag) => tag.trim())
    .filter((tag) => {
      const key = tag.toLocaleLowerCase();
      if (!tag || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

const weightKgFromGrams = (value) => {
  const weightInGrams =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  return Number.isFinite(weightInGrams) && weightInGrams > 0
    ? weightInGrams / 1000
    : null;
};

const shippingConfigurationSnapshot = (product) => {
  const variants = (product.variants || []).map((variant) => ({
    id: variant._id ? String(variant._id) : null,
    weight: variant.weight ?? null,
    weightUnit: variant.weightUnit ?? "kg",
    length: variant.length ?? null,
    width: variant.width ?? null,
    height: variant.height ?? null,
    packingPolicyOverride: variant.packingPolicyOverride === true,
    packingPolicy: variant.packingPolicy ?? null,
    packagingProfileOverride: variant.packagingProfileOverride === true,
    packagingProfileId: variant.packagingProfileId
      ? String(variant.packagingProfileId)
      : null,
  }));
  return JSON.stringify({
    isDigital: product.isDigital === true,
    shippingRequired: product.shippingRequired !== false,
    weight: product.weight ?? null,
    weightUnit: product.weightUnit ?? "kg",
    length: product.length ?? null,
    width: product.width ?? null,
    height: product.height ?? null,
    shippingChargeType: product.shippingChargeType ?? "free",
    packagingType: product.packagingType ?? null,
    packingPolicy: product.packingPolicy ?? null,
    packagingProfileId: product.packagingProfileId
      ? String(product.packagingProfileId)
      : null,
    variants,
  });
};

const validatePackagingProfileAssignments = async (
  data,
  currentProduct = null
) => {
  const productProfileId =
    data.packagingProfileId !== undefined
      ? data.packagingProfileId
      : currentProduct?.packagingProfileId
        ? String(currentProduct.packagingProfileId)
        : null;
  const requestedIds = new Set(
    productProfileId ? [String(productProfileId)] : []
  );
  const variants = Array.isArray(data.variants)
    ? data.variants
    : currentProduct?.variants || [];
  for (const variant of variants) {
    if (variant.packagingProfileOverride === true && variant.packagingProfileId) {
      requestedIds.add(String(variant.packagingProfileId));
    }
  }
  if (requestedIds.size === 0) return;

  const profiles = await ShippingPackagingProfile.find({
    _id: { $in: [...requestedIds] },
    isActive: true,
    archivedAt: null,
  }).lean();
  const profileById = new Map(
    profiles.map((profile) => [String(profile._id), profile])
  );
  for (const profileId of requestedIds) {
    const profile = profileById.get(profileId);
    if (!profile || !isPackagingProfileVerified(profile)) {
      const unchangedProductAssignment =
        currentProduct?.packagingProfileId &&
        String(currentProduct.packagingProfileId) === profileId &&
        data.packagingProfileId === undefined;
      const unchangedVariantAssignment = (currentProduct?.variants || []).some(
        (variant) =>
          variant.packagingProfileOverride === true &&
          String(variant.packagingProfileId || "") === profileId &&
          (data.variants || []).some(
            (next) =>
              String(next._id || "") === String(variant._id) &&
              next.packagingProfileOverride === true &&
              String(next.packagingProfileId || "") === profileId
          )
      );
      if (unchangedProductAssignment || unchangedVariantAssignment) continue;
      throw new Error(
        "Packaging overrides must reference an active, verified profile."
      );
    }
  }

  const productPolicy = data.packingPolicy ?? currentProduct?.packingPolicy;
  const productForPolicy = {
    isDigital: data.isDigital ?? currentProduct?.isDigital,
    shippingRequired:
      data.shippingRequired ?? currentProduct?.shippingRequired,
    packagingType: data.packagingType ?? currentProduct?.packagingType,
    packingPolicy: productPolicy,
  };
  const assertCompatibility = (profile, product, variant = null) => {
    const policy = getEffectivePackingPolicy(product, variant);
    if (!isPackagingTypeCompatible(profile, product.packagingType)) {
      throw new Error(
        `Packaging profile ${profile.code} does not match the selected ${product.packagingType} packaging type.`
      );
    }
    if (!isPackagingProfileCompatible(profile, policy)) {
      throw new Error(
        `Packaging profile ${profile.code} is incompatible with packing class ${policy.compatibilityClass}.`
      );
    }
  };
  if (productProfileId) {
    const profile = profileById.get(String(productProfileId));
    if (profile) {
      assertCompatibility(profile, productForPolicy);
    }
  }
  for (const variant of variants) {
    if (
      variant.packagingProfileOverride !== true ||
      !variant.packagingProfileId
    ) {
      continue;
    }
    const profile = profileById.get(String(variant.packagingProfileId));
    if (profile) {
      assertCompatibility(profile, productForPolicy, variant);
    }
  }
};

const collectPackagingProfileIds = (product) => {
  const ids = new Set();
  if (product?.packagingProfileId) {
    ids.add(String(product.packagingProfileId));
  }
  for (const variant of product?.variants || []) {
    if (
      variant.packagingProfileOverride === true &&
      variant.packagingProfileId
    ) {
      ids.add(String(variant.packagingProfileId));
    }
  }
  return ids;
};

const lockPackagingProfileAssignments = async (
  beforeProduct,
  afterProduct,
  session
) => {
  const beforeIds = collectPackagingProfileIds(beforeProduct);
  const afterIds = collectPackagingProfileIds(afterProduct);
  const ids = [...new Set([...beforeIds, ...afterIds])];
  if (ids.length === 0) return;
  const profiles = await ShippingPackagingProfile.find({
    _id: { $in: ids },
  })
    .session(session)
    .lean();
  const profileById = new Map(
    profiles.map((profile) => [String(profile._id), profile])
  );
  for (const id of afterIds) {
    const profile = profileById.get(id);
    if (!profile || !profile.isActive || profile.archivedAt ||
        !isPackagingProfileVerified(profile)) {
      throw new Error(
        "Packaging overrides must reference an active, verified profile."
      );
    }
  }
  for (const id of ids) {
    if (!profileById.has(id)) {
      if (afterIds.has(id)) {
        throw new Error("Assigned packaging profile was not found.");
      }
      continue;
    }
    await ShippingPackagingProfile.updateOne(
      { _id: id },
      { $inc: { assignmentVersion: 1 } },
      { session }
    );
  }
};

const normalizeProductBooleanFields = (data, current = {}) => {
  for (const field of [
    "isDigital",
    "gstIncluded",
    "trackInventory",
    "allowBackorder",
    "hasVariants",
    "isActive",
    "isFeatured",
    "returnable",
    "codAvailable",
  ]) {
    if (data[field] === undefined) continue;
    if (data[field] === null || data[field] === "") {
      delete data[field];
      continue;
    }
    data[field] = parseBooleanField(data[field], field);
  }
};

const normalizeShippingFields = (data, current = {}) => {
  delete data.shippingMeasurementVerification;
  if (data.packagingType !== undefined) {
    if (data.packagingType === "" || data.packagingType === null) {
      data.packagingType = null;
    } else if (!["envelope", "carton"].includes(data.packagingType)) {
      throw new Error("Choose Envelope or Carton packaging for physical products");
    }
  } else if (current.packagingType) {
    data.packagingType = current.packagingType;
  }
  const packagingProfileId = normalizePackagingProfileId(
    data.packagingProfileId,
    "Packaging profile"
  );
  if (packagingProfileId !== undefined) {
    data.packagingProfileId = packagingProfileId;
  }
  if (data.isDigital === null || data.isDigital === "") {
    delete data.isDigital;
  }
  if (data.isDigital !== undefined && data.isDigital !== null && data.isDigital !== "") {
    data.isDigital = parseBooleanField(data.isDigital, "isDigital");
  }
  const isDigital =
    data.isDigital ?? current.isDigital ?? false;

  if (data.weightInGrams !== undefined) {
    const weightKg = weightKgFromGrams(data.weightInGrams);
    if (!isDigital && weightKg === null) {
      throw new Error("Physical products require a positive weight in grams");
    }
    if (isDigital) {
      delete data.weightInGrams;
      data.weight = 0;
    } else {
      data.weight = weightKg;
      data.weightUnit = "kg";
    }
  } else if (!isDigital && data.weight !== undefined) {
    // Backward compatibility: legacy API clients continue to send kilograms.
    // This path intentionally does not reinterpret existing stored values.
    const weightKg =
      typeof data.weight === "number"
        ? data.weight
        : typeof data.weight === "string" && data.weight.trim() !== ""
          ? Number(data.weight)
          : NaN;
    if (!Number.isFinite(weightKg) || weightKg <= 0) {
      throw new Error("Physical products require a positive weight in kilograms");
    }
    data.weightUnit = "kg";
  }

  if (!isDigital && data.weightInGrams === undefined && data.weight === undefined) {
    const currentWeight = Number(current.weight);
    if (!Number.isFinite(currentWeight) || currentWeight <= 0) {
      throw new Error("Physical products require a positive weight in grams");
    }
  }

  delete data.weightInGrams;
  if (isDigital) {
    data.shippingRequired = false;
    data.shippingChargeType = "free";
  } else {
    data.shippingRequired = true;
    if (
      data.packagingType === null ||
      data.packagingType === ""
    ) {
      throw new Error("Choose Envelope or Carton packaging for physical products");
    }
    const requestedChargeType = data.shippingChargeType;
    if (
      requestedChargeType !== undefined &&
      !["free", "charge"].includes(requestedChargeType)
    ) {
      throw new Error("Invalid shippingChargeType value");
    }
    if (requestedChargeType === undefined) {
      data.shippingChargeType = current.shippingChargeType || "free";
    }
  }
};

const normalizeProductInventoryFlags = (data, current = {}) => {
  for (const field of ["trackInventory", "allowBackorder"]) {
    if (data[field] === undefined) {
      continue;
    }
    if (typeof data[field] === "string") {
      if (!["true", "false"].includes(data[field])) {
        throw new Error(`Invalid ${field} value`);
      }
      data[field] = data[field] === "true";
    } else if (typeof data[field] !== "boolean") {
      throw new Error(`Invalid ${field} value`);
    }
  }
  const trackInventory = data.trackInventory ?? current.trackInventory ?? true;
  const allowBackorder = data.allowBackorder ?? current.allowBackorder ?? false;
  if (!trackInventory || allowBackorder) {
    const error = new Error(
      "Warehouse-managed products must track stock and cannot allow backorders."
    );
    error.statusCode = 409;
    throw error;
  }
};

const parseWarehouseAssignments = (data) => {
  const rawAssignments = data.warehouseInventory;
  delete data.warehouseInventory;
  return rawAssignments === undefined
    ? undefined
    : inventoryService.parseAssignments(rawAssignments);
};

const preserveLegacyStockSnapshot = (data, product) => {
  data.legacyStock = product.legacyStock ?? product.stock;
  if (!Array.isArray(data.variants)) {
    return;
  }
  data.variants = data.variants.map((variant) => {
    const oldVariant = variant._id
      ? product.variants.id(variant._id)
      : null;
    return {
      ...variant,
      legacyStock: oldVariant
        ? oldVariant.legacyStock ?? oldVariant.stock
        : null,
    };
  });
};

const preserveWarehouseSummary = (data, product) => {
  data.inventoryMode = "warehouse";
  data.stock = product.stock;
  data.legacyStock = product.legacyStock;
  if (Array.isArray(data.variants)) {
    data.variants = data.variants.map((variant) => {
      const currentVariant = variant._id
        ? product.variants.id(variant._id)
        : null;
      return {
        ...variant,
        stock: currentVariant?.stock ?? 0,
        legacyStock: currentVariant
          ? currentVariant.legacyStock
          : null,
      };
    });
  }
};

const ensureRemovedVariantsAreSafe = async (
  product,
  variants,
  session
) => {
  if (!Array.isArray(variants)) {
    return;
  }
  const retainedIds = new Set(
    variants.map((variant) => String(variant._id ?? "")).filter(Boolean)
  );
  const removedIds = product.variants
    .filter((variant) => !retainedIds.has(String(variant._id)))
    .map((variant) => variant._id);
  if (removedIds.length === 0) {
    return;
  }

  let inventoryQuery = Inventory.exists({
    product: product._id,
    variantId: { $in: removedIds },
  });
  let orderQuery = Order.exists({
    items: {
      $elemMatch: {
        product: product._id,
        variantId: { $in: removedIds },
      },
    },
  });
  if (session) {
    inventoryQuery = inventoryQuery.session(session);
    orderQuery = orderQuery.session(session);
  }
  const [inventoryReference, orderReference] = await Promise.all([
    inventoryQuery,
    orderQuery,
  ]);
  if (inventoryReference || orderReference) {
    throw new Error(
      "A variant with inventory or order history cannot be removed."
    );
  }
};

/* =========================================
   GENERATE SKU
========================================= */

const generateSKU = async () => {
  let sku;
  let exists = true;

  while (exists) {
    sku =
      "PRD-" +
      Math.random()
        .toString(36)
        .substring(2, 8)
        .toUpperCase();

    exists = await Product.exists({
      sku,
    });
  }

  return sku;
};

const parseArrayField = (data, fieldName) => {
  if (typeof data[fieldName] === "string") {
    try {
      data[fieldName] = JSON.parse(data[fieldName]);
    } catch {
      throw new Error(`Invalid ${fieldName} data`);
    }
  }

  if (
    data[fieldName] !== undefined &&
    !Array.isArray(data[fieldName])
  ) {
    throw new Error(`Invalid ${fieldName} data`);
  }
};

const parseImageOrderField = (data) => {
  if (data.imageOrder === undefined) return null;
  parseArrayField(data, "imageOrder");
  if (!data.imageOrder.every((key) => typeof key === "string")) {
    throw new Error("Invalid imageOrder data");
  }
  const imageOrder = data.imageOrder;
  delete data.imageOrder;
  return imageOrder;
};

const validateImageOrder = (imageOrder, existingImages, newImageCount) => {
  if (imageOrder === null) return;
  const expected = [
    ...existingImages.map((image) => `existing:${image.publicId}`),
    ...Array.from({ length: newImageCount }, (_, index) => `new:${index}`),
  ];
  if (
    imageOrder.length !== expected.length ||
    new Set(imageOrder).size !== imageOrder.length ||
    expected.some((key) => !imageOrder.includes(key))
  ) {
    throw new Error("Image order does not match the selected product images");
  }
};

const applyImageOrder = (imageOrder, existingImages, newImages) => {
  const images = [...existingImages, ...newImages];
  if (imageOrder === null) return images;
  const imageByKey = new Map([
    ...existingImages.map((image) => [`existing:${image.publicId}`, image]),
    ...newImages.map((image, index) => [`new:${index}`, image]),
  ]);
  return imageOrder.map((key) => imageByKey.get(key));
};

const normalizeVariantData = async (
  data,
  productSku,
  productId,
  adminUserId = null
) => {
  if (data.hasVariants !== undefined) {
    data.hasVariants = parseBooleanField(data.hasVariants, "hasVariants");
  }

  parseArrayField(data, "variantAttributes");
  parseArrayField(data, "variants");

  const hasVariantInput =
    data.variantAttributes !== undefined || data.variants !== undefined;
  const currentProduct = productId
    ? await Product.findById(productId).select(
      "isDigital weight length width height packingPolicy packagingProfileId packagingType variants"
      )
    : null;
  if (data.packingPolicy !== undefined || !productId) {
    data.packingPolicy = normalizePackingPolicy(data.packingPolicy, {
      previous: currentProduct?.packingPolicy,
      measurements: {
        weight: Number(data.weight ?? currentProduct?.weight),
        length: Number(data.length ?? currentProduct?.length),
        width: Number(data.width ?? currentProduct?.width),
        height: Number(data.height ?? currentProduct?.height),
      },
      verifiedBy: adminUserId,
    });
  }

  if (!hasVariantInput) {
    if (data.hasVariants) {
      throw new Error("Variant attributes and variants are required");
    }
    return;
  }

  const attributes = data.variantAttributes ?? [];
  const variants = data.variants ?? [];
  const currentVariantIds = new Set(
    (currentProduct?.variants ?? []).map((variant) =>
      String(variant._id)
    )
  );
  const isDigital =
    data.isDigital !== undefined
      ? parseBooleanField(data.isDigital, "isDigital")
      : currentProduct?.isDigital ?? false;
  const normalizedAttributes = attributes.map((attribute) => ({
    name: String(attribute?.name ?? "").trim(),
    values: Array.isArray(attribute?.values)
      ? attribute.values.map((value) => String(value).trim()).filter(Boolean)
      : [],
  }));
  const names = normalizedAttributes.map((attribute) =>
    attribute.name.toLowerCase()
  );

  if (
    normalizedAttributes.some(
      (attribute) => !attribute.name || attribute.values.length === 0
    ) ||
    new Set(names).size !== names.length
  ) {
    throw new Error("Variant attributes must have unique names and values");
  }

  for (const attribute of normalizedAttributes) {
    const values = attribute.values.map((value) => value.toLowerCase());
    if (new Set(values).size !== values.length) {
      throw new Error(`Duplicate values for variant attribute ${attribute.name}`);
    }
  }

  if (data.hasVariants && normalizedAttributes.length === 0) {
    throw new Error("Add at least one product variant attribute");
  }
  if (data.hasVariants && variants.length === 0) {
    throw new Error("Generate at least one product variant");
  }

  const normalizedVariants = variants.map((variant, index) => {
    if (variant._id && !currentVariantIds.has(String(variant._id))) {
      throw new Error("Variant ID does not belong to this product");
    }

    const variantAttributes =
      variant?.attributes && typeof variant.attributes === "object"
        ? Object.fromEntries(
            Object.entries(variant.attributes).map(([name, value]) => [
              name.trim(),
              String(value).trim(),
            ])
          )
        : {};
    const expectedNames = normalizedAttributes.map(
      (attribute) => attribute.name
    );

    if (
      variantAttributes &&
      (Object.keys(variantAttributes).length !== expectedNames.length ||
        expectedNames.some(
          (name) =>
            !normalizedAttributes
              .find((attribute) => attribute.name === name)
              ?.values.includes(variantAttributes[name])
        ))
    ) {
      throw new Error("Every variant must use a valid value for each attribute");
    }

    const price = Number(variant.price);
    const salePrice = Number(variant.salePrice ?? 0);
    const costPrice = Number(variant.costPrice ?? 0);
    const stock = Number(variant.stock ?? 0);
    if (
      variant.isActive !== undefined &&
      typeof variant.isActive !== "boolean"
    ) {
      throw new Error("Variant active status must be a boolean");
    }
    const isActive = variant.isActive !== false;

    if (
      !Number.isFinite(price) ||
      price < 0 ||
      (data.hasVariants && isActive && price <= 0) ||
      !Number.isFinite(salePrice) ||
      salePrice < 0 ||
      (salePrice > 0 && salePrice > price) ||
      !Number.isFinite(costPrice) ||
      costPrice < 0 ||
      !Number.isInteger(stock) ||
      stock < 0
    ) {
      throw new Error("Variant pricing or stock is invalid");
    }

    const oldVariant = variant._id
      ? currentProduct?.variants?.id?.(variant._id) ??
        (currentProduct?.variants ?? []).find(
          (candidate) => String(candidate._id) === String(variant._id)
        )
      : null;

    let variantWeight;
    if (variant.weightInGrams !== undefined) {
      variantWeight = weightKgFromGrams(variant.weightInGrams) ?? undefined;
    } else if (variant.weight !== undefined) {
      const weightKg =
        typeof variant.weight === "number"
          ? variant.weight
          : typeof variant.weight === "string" && variant.weight.trim() !== ""
            ? Number(variant.weight)
            : NaN;
      if (Number.isFinite(weightKg) && weightKg > 0) {
        variantWeight = weightKg;
      }
    }

    const normalizeDimension = (value) =>
      typeof value === "number"
        ? value
        : typeof value === "string" && value.trim() !== ""
          ? Number(value)
          : NaN;
    const variantLength = Number.isFinite(normalizeDimension(variant.length))
      ? normalizeDimension(variant.length)
      : null;
    const variantWidth = Number.isFinite(normalizeDimension(variant.width))
      ? normalizeDimension(variant.width)
      : null;
    const variantHeight = Number.isFinite(normalizeDimension(variant.height))
      ? normalizeDimension(variant.height)
      : null;

    const resolvedWeight =
      variantWeight ??
      (Number(oldVariant?.weight) > 0 ? Number(oldVariant.weight) : null);
    const resolvedLength =
      variantLength && variantLength > 0
        ? variantLength
        : Number(oldVariant?.length) > 0
          ? Number(oldVariant.length)
          : null;
    const resolvedWidth =
      variantWidth && variantWidth > 0
        ? variantWidth
        : Number(oldVariant?.width) > 0
          ? Number(oldVariant.width)
          : null;
    const resolvedHeight =
      variantHeight && variantHeight > 0
        ? variantHeight
        : Number(oldVariant?.height) > 0
          ? Number(oldVariant.height)
          : null;

    if (
      !isDigital &&
      data.hasVariants &&
      !oldVariant
    ) {
      if (!variantWeight || !variantLength || !variantWidth || !variantHeight ||
          variantLength <= 0 || variantWidth <= 0 || variantHeight <= 0) {
        throw new Error(
          `Active variant ${variant.sku || index + 1} requires positive weight and dimensions`
        );
      }
    }

    let packingPolicyOverride =
      variant.packingPolicyOverride !== undefined
        ? parseBooleanField(
            variant.packingPolicyOverride,
            "packingPolicyOverride"
          )
        : oldVariant?.packingPolicyOverride === true;
    let packingPolicy;
    if (packingPolicyOverride) {
      packingPolicy = normalizePackingPolicy(variant.packingPolicy, {
        previous: oldVariant?.packingPolicy,
        measurements: {
          weight: resolvedWeight,
          length: resolvedLength,
          width: resolvedWidth,
          height: resolvedHeight,
        },
        verifiedBy: adminUserId,
      });
    } else {
      packingPolicyOverride = false;
    }
    const packagingProfileOverride =
      variant.packagingProfileOverride !== undefined
        ? parseBooleanField(
            variant.packagingProfileOverride,
            "packagingProfileOverride"
          )
        : oldVariant?.packagingProfileOverride === true;
    const variantPackagingProfileId = packagingProfileOverride
      ? normalizePackagingProfileId(
          variant.packagingProfileId !== undefined
            ? variant.packagingProfileId
            : oldVariant?.packagingProfileId,
          "Variant packaging profile"
        )
      : null;

    return {
      ...(variant._id ? { _id: variant._id } : {}),
      attributes: variantAttributes,
      sku: String(variant.sku ?? "").trim().toUpperCase() ||
        `${productSku}-V${index + 1}`,
      costPrice,
      price,
      salePrice,
      stock,
      legacyStock:
        variant.legacyStock !== undefined
          ? Number(variant.legacyStock)
          : oldVariant?.legacyStock ?? oldVariant?.stock ?? null,
      isActive,
      weight: isDigital ? null : resolvedWeight,
      weightUnit: "kg",
      length: isDigital ? null : resolvedLength,
      width: isDigital ? null : resolvedWidth,
      height: isDigital ? null : resolvedHeight,
      ...(oldVariant?.shippingMeasurementVerification
        ? {
            shippingMeasurementVerification:
              oldVariant.shippingMeasurementVerification,
          }
        : {}),
      packingPolicyOverride,
      ...(packingPolicy ? { packingPolicy } : {}),
      packagingProfileOverride,
      packagingProfileId: variantPackagingProfileId,
    };
  });

  if (
    data.hasVariants &&
    !normalizedVariants.some((variant) => variant.isActive)
  ) {
    throw new Error("At least one product variant must be active");
  }

  const combinations = normalizedVariants.map((variant) =>
    JSON.stringify(
      normalizedAttributes.map((attribute) => [
        attribute.name,
        variant.attributes[attribute.name] ?? "",
      ])
    )
  );
  const skuValues = normalizedVariants.map((variant) => variant.sku);
  if (
    new Set(combinations).size !== combinations.length ||
    new Set(skuValues).size !== skuValues.length
  ) {
    throw new Error("Variant combinations and SKUs must be unique");
  }

  const skuConflictQuery = {
    $or: [
      { sku: { $in: skuValues } },
      { "variants.sku": { $in: skuValues } },
    ],
  };
  if (productId) {
    skuConflictQuery._id = { $ne: productId };
  }
  const conflictingProduct = await Product.findOne(skuConflictQuery);
  if (
    conflictingProduct ||
    skuValues.includes(String(productSku).toUpperCase())
  ) {
    throw new Error("A product or variant already uses one of these SKUs");
  }

  if (data.variantAttributes !== undefined) {
    data.variantAttributes = normalizedAttributes;
  }
  if (data.variants !== undefined) {
    data.variants = normalizedVariants;
  }
};

/* =========================================
   CREATE PRODUCT
========================================= */

const createProduct = async (
  data,
  files = [],
  adminUser = null
) => {
  delete data.legacyStock;
  normalizeProductBooleanFields(data);
  if (data.tags !== undefined) {
    data.tags = normalizeProductTags(data.tags);
  }
  const imageOrder = parseImageOrderField(data);
  normalizeShippingFields(data);
  validateImageOrder(imageOrder, [], files.length);
  const inventoryMode = parseInventoryMode(data.inventoryMode);
  if (requestedMode === "legacy") {
    delete data.warehouseInventory;
  }
  const assignments =
    requestedMode === "legacy"
      ? undefined
      : parseWarehouseAssignments(data);
  if (inventoryMode === "warehouse") {
    normalizeProductInventoryFlags(data);
    if (!assignments?.length) {
      throw new Error(
        "Assign at least one active warehouse when enabling warehouse inventory."
      );
    }
    data.inventoryMode = "warehouse";
  } else if (assignments?.length) {
    throw new Error(
      "Warehouse stock assignments require warehouse inventory mode."
    );
  }

  const slug = slugify(data.title, {
    lower: true,
    strict: true,
  });

  const existingProduct =
    await Product.findOne({
      slug,
    });

  if (existingProduct) {
    throw new Error(
      "Product already exists"
    );
  }

  let images = [];

  if (files.length > 0) {
    const uploadedImages =
      await Promise.all(
        files.map((file) =>
          uploadImage(
            file.buffer,
            "the-digital-market/products"
          )
        )
      );

    images =
      uploadedImages.map(
        (image) => ({
          url: image.url,
          publicId: image.publicId,
        })
      );
  }

  const sku =
    await generateSKU();

  await normalizeVariantData(data, sku, null, adminUser);
  await validatePackagingProfileAssignments(data);

  if (
    data.category &&
    typeof data.category === "object" &&
    data.category._id
  ) {
    data.category = data.category._id;
  }

  try {
    return await productArrangementService.runInTransaction(
      async (session) => {
        await lockPackagingProfileAssignments(null, data, session);
        await productArrangementService.initializeProductScopes(
          data.category,
          session
        );

        let [product] = await Product.create(
          [
            {
              ...data,
              slug,
              sku,
              images: applyImageOrder(imageOrder, [], images),
            },
          ],
          { session }
        );

        if (inventoryMode === "warehouse") {
          product = await inventoryService.syncProductAssignments({
            product,
            assignments,
            adminUser,
            session,
          });
        }

        await productArrangementService.appendProduct(
          product._id,
          product.category,
          session
        );

        return product;
      }
    );
  } catch (error) {
    await Promise.all(
      images.map(async (image) => {
        try {
          await deleteImage(image.publicId);
        } catch (cleanupError) {
          console.error(
            "Failed to clean up product image after creation failure:",
            cleanupError.message
          );
        }
      })
    );
    throw error;
  }
};

/* =========================================
   GET ALL PRODUCTS - ADMIN
========================================= */

const getAllProducts = async (
  query
) => {
  const {
    search,
    category,
    brand,
    status,
    stockStatus,
    page = 1,
    limit = 50,
  } = query;

  const filters = {
    isDeleted: { $ne: true },
  };

  /* -----------------------------------------
     SEARCH
  ----------------------------------------- */

  if (search) {
    filters.$text = {
      $search: search,
    };
  }

  /* -----------------------------------------
     CATEGORY
  ----------------------------------------- */

  if (category) {
    filters.category = category;
  }

  /* -----------------------------------------
     BRAND
  ----------------------------------------- */

  if (brand) {
    filters.brand = brand;
  }

  /* -----------------------------------------
     STATUS
  ----------------------------------------- */

  if (status === "active") {
    filters.isActive = true;
  }

  if (status === "inactive") {
    filters.isActive = false;
  }

  /* -----------------------------------------
     STOCK STATUS
  ----------------------------------------- */

  if (stockStatus === "out-of-stock") {
    filters.stock = 0;
  }

  if (stockStatus === "low-stock") {
    filters.$expr = {
      $and: [
        {
          $gt: ["$stock", 0],
        },
        {
          $lte: [
            "$stock",
            {
              $ifNull: [
                "$lowStockThreshold",
                5,
              ],
            },
          ],
        },
      ],
    };
  }

  /* -----------------------------------------
     PAGINATION
  ----------------------------------------- */

  const currentPage = Math.max(
    Number(page) || 1,
    1
  );

  const pageLimit = Math.min(
    Math.max(Number(limit) || 50, 1),
    100
  );

  /* -----------------------------------------
     QUERY
  ----------------------------------------- */

  const total =
    await Product.countDocuments(
      filters
    );

  const products =
    await Product.find(filters)
      .populate("category")
      .sort({
        createdAt: -1,
      })
      .skip(
        (currentPage - 1) *
          pageLimit
      )
      .limit(pageLimit);

  return {
    products,
    pagination: {
      total,
      page: currentPage,
      limit: pageLimit,
      totalPages: Math.ceil(
        total / pageLimit
      ),
    },
  };
};

/* =========================================
   GET PRODUCT BY ID - ADMIN
========================================= */

const getProductById = async (
  id
) => {
  const product =
    await Product.findById(id)
      .populate("category");

  if (!product) {
    throw new Error(
      "Product not found"
    );
  }
  const result = product.toObject({ flattenMaps: true });
  if (product.inventoryMode === "warehouse") {
    result.warehouseInventory = (
      await inventoryService.getProductInventory(product._id)
    ).map((entry) => ({
      warehouseId: String(entry.warehouse?._id ?? entry.warehouse),
      warehouse: entry.warehouse,
      variantId: entry.variantId ? String(entry.variantId) : null,
      quantity: entry.quantity,
      reservedQuantity: entry.reservedQuantity ?? 0,
      availableQuantity: entry.availableQuantity ?? entry.quantity,
      initialQuantity: entry.quantity,
    }));
  } else {
    result.warehouseInventory = [];
  }
  return result;
};

/* =========================================
   UPDATE PRODUCT
========================================= */

const updateProduct = async (
  id,
  data,
  files = [],
  adminUser = null
) => {
  const product =
    await Product.findById(id);

  if (!product) {
    throw new Error(
      "Product not found"
    );
  }
  const imageOrder = parseImageOrderField(data);
  const shippingConfigurationBefore =
    shippingConfigurationSnapshot(product);

  normalizeProductBooleanFields(data, product);
  if (data.tags !== undefined) {
    data.tags = normalizeProductTags(data.tags);
  }
  normalizeShippingFields(data, product);

  const requestedMode = parseInventoryMode(
    data.inventoryMode,
    product.inventoryMode
  );
  if (requestedMode === "legacy") {
    delete data.warehouseInventory;
  }
  const assignments =
    requestedMode === "legacy"
      ? undefined
      : parseWarehouseAssignments(data);
  const inventoryTransition =
    await getInventoryModeTransitionPreview(
      product,
      requestedMode,
      assignments
    );
  const transitioningToWarehouse =
    product.inventoryMode !== "warehouse" &&
    requestedMode === "warehouse";
  if (
    assignments?.length &&
    requestedMode !== "warehouse"
  ) {
    throw new Error(
      "Warehouse stock assignments require warehouse inventory mode."
    );
  }
  if (
    transitioningToWarehouse &&
    !assignments?.length
  ) {
    throw new Error(
      "Assign warehouse quantities before enabling warehouse inventory."
    );
  }
  if (requestedMode === "warehouse") {
    normalizeProductInventoryFlags(data, product);
    data.inventoryMode = "warehouse";
  } else {
    delete data.legacyStock;
  }

  await normalizeVariantData(
    data,
    product.sku,
    product._id,
    adminUser
  );
  await validatePackagingProfileAssignments(data, product);

  if (transitioningToWarehouse) {
    if (product.hasVariants && !Array.isArray(data.variants)) {
      data.variants = product.variants.map((variant) => ({
        _id: variant._id,
        attributes: toAttributesObject(variant.attributes),
        sku: variant.sku,
        costPrice: variant.costPrice,
        price: variant.price,
        salePrice: variant.salePrice,
        stock: variant.stock,
        isActive: variant.isActive,
        legacyStock: variant.legacyStock ?? variant.stock,
      }));
    } else {
      preserveLegacyStockSnapshot(data, product);
    }
  } else if (
    product.inventoryMode === "warehouse" &&
    inventoryTransition?.to === "legacy"
  ) {
    data.inventoryMode = "legacy";
    data.stock = inventoryTransition.proposedStock;
    data.legacyStock = inventoryTransition.proposedStock;
    if (product.hasVariants && !Array.isArray(data.variants)) {
      data.variants = product.variants.map((variant) => ({
        _id: variant._id,
        attributes: toAttributesObject(variant.attributes),
        sku: variant.sku,
        costPrice: variant.costPrice,
        price: variant.price,
        salePrice: variant.salePrice,
        stock: variant.stock,
        isActive: variant.isActive,
        legacyStock: variant.legacyStock ?? variant.stock,
      }));
    }
    if (product.hasVariants && Array.isArray(data.variants)) {
      data.variants = data.variants.map((variant) => {
        const previewVariant = inventoryTransition.variants.find(
          (candidate) => String(candidate.id) === String(variant._id)
        );
        return {
          ...variant,
          stock: previewVariant?.proposedStock ?? 0,
          legacyStock: previewVariant?.proposedStock ?? 0,
        };
      });
    }
  } else if (product.inventoryMode === "warehouse") {
    preserveWarehouseSummary(data, product);
  }

  if (
    !transitioningToWarehouse &&
    product.inventoryMode === "warehouse" &&
    inventoryTransition?.to !== "legacy"
  ) {
    preserveWarehouseSummary(data, product);
  }

  /* =======================================
     SLUG
  ======================================= */

  if (data.title) {
    const newSlug =
      slugify(data.title, {
        lower: true,
        strict: true,
      });

    const existingProduct =
      await Product.findOne({
        slug: newSlug,
        _id: {
          $ne: id,
        },
      });

    if (existingProduct) {
      throw new Error(
        "Another product already uses this title"
      );
    }

    data.slug = newSlug;
  }

  /* =======================================
     CATEGORY
  ======================================= */

  if (
    data.category &&
    typeof data.category ===
      "object"
  ) {
    if (data.category._id) {
      data.category =
        data.category._id;
    } else {
      delete data.category;
    }
  }

  const categoryChanged =
    data.category !== undefined &&
    String(data.category) !== String(product.category);
  const shouldSyncAssignments =
    requestedMode === "warehouse" &&
    (assignments !== undefined || transitioningToWarehouse);
  const shouldReconcileWarehouseToLegacy =
    inventoryTransition?.from === "warehouse" &&
    inventoryTransition?.to === "legacy";
  if (data.category !== undefined && !categoryChanged) {
    delete data.category;
  }

  /* =======================================
     EXISTING IMAGES
  ======================================= */

  let existingImages =
    product.images || [];

  if (
    data.existingImages !==
    undefined
  ) {
    try {
      let parsedImages =
        data.existingImages;

      if (
        typeof parsedImages ===
        "string"
      ) {
        parsedImages =
          JSON.parse(parsedImages);
      }

      if (
        Array.isArray(parsedImages)
      ) {
        existingImages =
          parsedImages
            .filter(
              (image) =>
                image &&
                image.url &&
                image.publicId
            )
            .map((image) => ({
              ...(image._id
                ? {
                    _id:
                      image._id,
                  }
                : {}),
              url: image.url,
              publicId:
                image.publicId,
            }));
      }
    } catch {
      throw new Error(
        "Invalid existingImages data"
      );
    }

    delete data.existingImages;
  }
  validateImageOrder(imageOrder, existingImages, files.length);

  /* =======================================
     IDENTIFY REMOVED IMAGES
  ======================================= */

  const keptPublicIds =
    new Set(
      existingImages
        .map(
          (image) =>
            image.publicId
        )
        .filter(Boolean)
    );

  const removedImages =
    (product.images || []).filter(
      (image) =>
        image.publicId &&
        !keptPublicIds.has(
          image.publicId
        )
    );

  /* =======================================
     UPLOAD NEW IMAGES
  ======================================= */

  let newImages = [];

  if (files.length > 0) {
    const uploadedImages =
      await Promise.all(
        files.map((file) =>
          uploadImage(
            file.buffer,
            "the-digital-market/products"
          )
        )
      );

    newImages =
      uploadedImages.map(
        (image) => ({
          url: image.url,
          publicId:
            image.publicId,
        })
      );
  }

  /* =======================================
     FINAL IMAGES
  ======================================= */

  data.images = applyImageOrder(imageOrder, existingImages, newImages);

  /* =======================================
     PROTECTED FIELDS
  ======================================= */

  delete data._id;
  delete data.sku;
  delete data.views;
  delete data.salesCount;
  delete data.ratingsAverage;
  delete data.ratingsCount;
  delete data.createdAt;
  delete data.updatedAt;

  /* =======================================
     UPDATE
  ======================================= */

  let updatedProduct;
  const shippingConfigurationAfter = shippingConfigurationSnapshot({
    ...product.toObject(),
    ...data,
    variants: data.variants ?? product.variants,
  });
  const packagingConfigurationChanged =
    shippingConfigurationBefore !== shippingConfigurationAfter;

  try {
    const performUpdate = async (session = null) => {
      const currentProduct = session
        ? await Product.findById(id).session(session)
        : product;
      if (!currentProduct) {
        throw new productArrangementService.ArrangementError(
          "Product not found.",
          404,
          "PRODUCT_NOT_FOUND"
        );
      }

      if (packagingConfigurationChanged) {
        await lockPackagingProfileAssignments(
          currentProduct,
          {
            ...currentProduct.toObject(),
            ...data,
            variants: data.variants ?? currentProduct.variants,
          },
          session
        );
      }

      await ensureRemovedVariantsAreSafe(
        currentProduct,
        data.variants,
        session
      );

      const currentCategoryId = currentProduct.category;
      const categoryChangedInTransaction =
        categoryChanged &&
        String(currentCategoryId) !== String(data.category);
      if (categoryChangedInTransaction) {
        await productArrangementService.initializeCategoryScopes(
          currentCategoryId,
          data.category,
          session
        );
      }

      const updateOptions = {
        new: true,
        runValidators: true,
        ...(session ? { session } : {}),
      };
      let updated = await Product.findByIdAndUpdate(
        id,
        data,
        updateOptions
      ).populate("category");

      if (!updated) {
        throw new productArrangementService.ArrangementError(
          "Product not found.",
          404,
          "PRODUCT_NOT_FOUND"
        );
      }

      if (categoryChangedInTransaction) {
        await productArrangementService.moveProductCategory(
          currentProduct._id,
          currentCategoryId,
          updated.category._id,
          session
        );
      }

      if (shouldSyncAssignments) {
        updated = await inventoryService.syncProductAssignments({
          product: updated,
          assignments,
          adminUser,
          session,
        });
      }
      if (shouldReconcileWarehouseToLegacy) {
        await Inventory.deleteMany(
          {
            product: currentProduct._id,
            isActive: true,
            reservedQuantity: { $lte: 0 },
          },
          { session }
        );
      }
      if (packagingConfigurationChanged) {
        await ShippingQuote.updateMany(
          {
            status: "quoted",
            boundOrder: null,
            $or: [
              { "allocations.productId": currentProduct._id },
              { "request.productId": currentProduct._id },
            ],
          },
          { $set: { status: "expired" } },
          { session }
        );
      }
      return updated;
    };

    updatedProduct =
      packagingConfigurationChanged ||
      categoryChanged ||
      shouldSyncAssignments ||
      shouldReconcileWarehouseToLegacy
        ? await productArrangementService.runInTransaction(performUpdate)
        : await performUpdate();
    if (shouldSyncAssignments) {
      updatedProduct = await Product.findById(id).populate("category");
    }
  } catch (error) {
    await Promise.all(
      newImages.map(async (image) => {
        try {
          await deleteImage(image.publicId);
        } catch (cleanupError) {
          console.error(
            "Failed to clean up product image after update failure:",
            cleanupError.message
          );
        }
      })
    );
    throw error;
  }

  if (removedImages.length > 0) {
    await Promise.all(
      removedImages.map(async (image) => {
        try {
          await deleteImage(image.publicId);
        } catch (error) {
          console.error(
            "Failed to delete removed Cloudinary image:",
            error.message
          );
        }
      })
    );
  }

  return updatedProduct;
};

/* =========================================
   DELETE PRODUCT
========================================= */

const getProductDeletionPreview = async (id) => {
  if (!mongoose.isValidObjectId(id)) {
    throw createProductOperationError("Invalid product ID.", 400);
  }
  const product = await Product.findById(id).lean();
  if (!product) {
    throw createProductOperationError("Product not found.", 404);
  }

  const inventoryRows = await Inventory.find({ product: product._id })
    .populate("warehouse", "name code")
    .lean();
  const [activeReservations, unresolvedOrders, activeShipments, carts, wishlists] =
    await Promise.all([
      InventoryReservation.find({
        status: { $in: ["active", "reconciliation_required"] },
        "allocations.product": product._id,
      }).select("order allocations").lean(),
      Order.find({
        "items.product": product._id,
        orderStatus: { $nin: ["delivered", "cancelled"] },
      }).select("_id orderNumber orderStatus paymentStatus").lean(),
      Shipment.find({
        "packages.productId": product._id,
        bookingState: { $nin: ["cancelled"] },
      }).select("_id shipmentKey bookingState").lean(),
      Cart.countDocuments({ product: product._id }),
      Wishlist.countDocuments({ product: product._id }),
    ]);

  const warehouseMap = new Map();
  for (const row of inventoryRows) {
    const warehouse = row.warehouse;
    const key = String(warehouse?._id ?? row.warehouse);
    if (!warehouseMap.has(key)) {
      warehouseMap.set(key, {
        warehouseId: key,
        name: warehouse?.name ?? "Missing warehouse",
        code: warehouse?.code ?? "UNKNOWN",
        variants: new Map(),
      });
    }
    const entry = warehouseMap.get(key);
    const variant = product.variants?.find(
      (candidate) => String(candidate._id) === String(row.variantId)
    );
    const variantName = variant
      ? Object.entries(toAttributesObject(variant.attributes))
          .map(([name, value]) => `${name}: ${value}`)
          .join(" / ") || variant.sku
      : "Base product";
    const previous = entry.variants.get(variantName);
    entry.variants.set(variantName, {
      variantId: row.variantId ? String(row.variantId) : null,
      name: variantName,
      quantity: (previous?.quantity ?? 0) + row.quantity,
      reservedQuantity:
        (previous?.reservedQuantity ?? 0) + (row.reservedQuantity ?? 0),
    });
  }
  const warehouses = [...warehouseMap.values()].map((entry) => ({
    ...entry,
    variants: [...entry.variants.values()],
  }));

  const blocked =
    activeReservations.length > 0 ||
    unresolvedOrders.length > 0 ||
    activeShipments.length > 0 ||
    carts > 0 ||
    wishlists > 0;
  return {
    product: {
      id: String(product._id),
      title: product.title,
      inventoryMode: product.inventoryMode ?? "legacy",
      remainingStock:
        product.inventoryMode === "warehouse"
          ? inventoryRows.reduce((sum, row) => sum + row.quantity, 0)
          : product.hasVariants
            ? (product.variants ?? []).reduce(
                (sum, variant) =>
                  sum + (variant.legacyStock ?? variant.stock ?? 0),
                0
              )
            : product.legacyStock ?? product.stock ?? 0,
    },
    warehouses,
    activeReservations,
    unresolvedOrders,
    activeShipments,
    cartReferences: carts,
    wishlistReferences: wishlists,
    blocked,
    canDelete: !blocked,
    cleanup: {
      inventoryRecords: inventoryRows.length,
      warehouseAssignments: warehouses.length,
      preserveInventoryAdjustments: true,
      preserveHistoricalOrdersAndShipments: true,
    },
  };
};

const deleteProduct = async (id, actorId = null) => {
  const preview = await getProductDeletionPreview(id);
  if (!preview.canDelete) {
    const blockers = [];
    if (preview.activeReservations.length) blockers.push("active reservations");
    if (preview.unresolvedOrders.length) blockers.push("unresolved orders");
    if (preview.activeShipments.length) blockers.push("active shipments");
    if (preview.cartReferences) blockers.push("shopping carts");
    if (preview.wishlistReferences) blockers.push("wishlists");
    throw createProductOperationError(
      `Product deletion is blocked by ${blockers.join(", ")}. Resolve or remove these dependencies first.`,
      409
    );
  }

  await productArrangementService.runInTransaction(async (session) => {
    const currentProduct = await Product.findById(id).session(session);
    if (!currentProduct) {
      throw new productArrangementService.ArrangementError(
        "Product not found.",
        404,
        "PRODUCT_NOT_FOUND"
      );
    }
    await productArrangementService.removeProduct(currentProduct, session);
    currentProduct.isDeleted = true;
    currentProduct.isActive = false;
    currentProduct.deletedAt = new Date();
    currentProduct.deletedBy = actorId || null;
    await currentProduct.save({ session });
    await Inventory.deleteMany({ product: currentProduct._id }, { session });
  });

  return {
    message: "Product archived and eligible inventory removed successfully.",
    preview,
  };
};

module.exports = {
  createProduct,
  getAllProducts,
  getProductById,
  updateProduct,
  deleteProduct,
  getProductDeletionPreview,
  normalizeProductTags,
  normalizeShippingFields,
  weightKgFromGrams,
  normalizeProductBooleanFields,
  parseBooleanField,
  parseImageOrderField,
  validateImageOrder,
  applyImageOrder,
};