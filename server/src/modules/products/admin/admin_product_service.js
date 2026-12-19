const Product = require(
  "../products_model"
);
const Order = require("../../orders/order_model");
const Inventory = require("../../inventory/inventory_model");
const inventoryService = require("../../inventory/inventory_service");
const {
  normalizePackingPolicy,
} = require("../../shipping/shipping_packing_policy");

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
  if (data.isDigital === null || data.isDigital === "") {
    delete data.isDigital;
  }
  if (data.isDigital !== undefined && data.isDigital !== null && data.isDigital !== "") {
    data.isDigital = parseBooleanField(data.isDigital, "isDigital");
  }
  const isDigital =
    data.isDigital ?? current.isDigital ?? false;

  if (data.weightInGrams !== undefined) {
    const weightInGrams =
      typeof data.weightInGrams === "number"
        ? data.weightInGrams
        : typeof data.weightInGrams === "string" && data.weightInGrams.trim() !== ""
          ? Number(data.weightInGrams)
          : NaN;
    if (!isDigital && (!Number.isFinite(weightInGrams) || weightInGrams <= 0)) {
      throw new Error("Physical products require a positive weight in grams");
    }
    if (isDigital) {
      delete data.weightInGrams;
      data.weight = 0;
    } else {
      data.weight = weightInGrams / 1000;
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
    throw new Error(
      "Warehouse-managed products must track stock and cannot allow backorders."
    );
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
        "isDigital weight length width height packingPolicy variants"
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
      const weightInGrams =
        typeof variant.weightInGrams === "number"
          ? variant.weightInGrams
          : typeof variant.weightInGrams === "string" &&
              variant.weightInGrams.trim() !== ""
            ? Number(variant.weightInGrams)
            : NaN;
      if (Number.isFinite(weightInGrams) && weightInGrams > 0) {
        variantWeight = weightInGrams / 1000;
      }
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

    return {
      ...(variant._id ? { _id: variant._id } : {}),
      attributes: variantAttributes,
      sku: String(variant.sku ?? "").trim().toUpperCase() ||
        `${productSku}-V${index + 1}`,
      costPrice,
      price,
      salePrice,
      stock,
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
  normalizeShippingFields(data);
  const inventoryMode = parseInventoryMode(data.inventoryMode);
  const assignments = parseWarehouseAssignments(data);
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
              images,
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

  const filters = {};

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

  normalizeProductBooleanFields(data, product);
  normalizeShippingFields(data, product);

  const requestedMode = parseInventoryMode(
    data.inventoryMode,
    product.inventoryMode
  );
  if (
    product.inventoryMode === "warehouse" &&
    requestedMode !== "warehouse"
  ) {
    throw new Error(
      "Warehouse inventory mode cannot be disabled after stock has been assigned."
    );
  }
  const assignments = parseWarehouseAssignments(data);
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

  if (transitioningToWarehouse) {
    if (product.hasVariants && !Array.isArray(data.variants)) {
      data.variants = product.variants.map((variant) => ({
        _id: variant._id,
        attributes: Object.fromEntries(variant.attributes),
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
  } else if (product.inventoryMode === "warehouse") {
    preserveWarehouseSummary(data, product);
  }

  if (
    !transitioningToWarehouse &&
    product.inventoryMode === "warehouse"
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

  data.images = [
    ...existingImages,
    ...newImages,
  ];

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
      return updated;
    };

    updatedProduct =
      categoryChanged || shouldSyncAssignments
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

const deleteProduct = async (
  id
) => {
  const product =
    await Product.findById(id);

  if (!product) {
    throw new Error(
      "Product not found"
    );
  }

  if (product.inventoryMode === "warehouse") {
    const error = new Error(
      "Warehouse-managed products cannot be deleted. Deactivate the product instead."
    );
    error.statusCode = 409;
    throw error;
  }

  await productArrangementService.runInTransaction(
    async (session) => {
      const currentProduct = await Product.findById(id)
        .session(session);

      if (!currentProduct) {
        throw new productArrangementService.ArrangementError(
          "Product not found.",
          404,
          "PRODUCT_NOT_FOUND"
        );
      }

      await productArrangementService.removeProduct(
        currentProduct,
        session
      );
      const deletedProduct = await Product.findByIdAndDelete(id, {
        session,
      });

      if (!deletedProduct) {
        throw new productArrangementService.ArrangementError(
          "Product not found.",
          404,
          "PRODUCT_NOT_FOUND"
        );
      }
    }
  );

  if (product.images && product.images.length > 0) {
    await Promise.all(
      product.images.map(async (image) => {
        if (!image.publicId) {
          return;
        }

        try {
          await deleteImage(image.publicId);
        } catch (error) {
          console.error(
            "Failed to delete Cloudinary image:",
            error.message
          );
        }
      })
    );
  }

  return {
    message:
      "Product deleted successfully",
  };
};

module.exports = {
  createProduct,
  getAllProducts,
  getProductById,
  updateProduct,
  deleteProduct,
  normalizeShippingFields,
  normalizeProductBooleanFields,
  parseBooleanField,
};