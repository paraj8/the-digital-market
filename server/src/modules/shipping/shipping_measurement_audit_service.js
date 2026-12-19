const mongoose = require("mongoose");
const Product = require("../products/products_model");
const ProductShippingMeasurementAudit = require(
  "./shipping_measurement_audit_model"
);
const {
  getPackagePlanningConfig,
} = require("./shipping_config");
const {
  buildRawMeasurementFingerprint,
  buildVerificationFingerprint,
  hasValidShippingMeasurements,
  isMeasurementVerificationCurrent,
} = require("./measurement_verification");
const { runMongoTransaction } = require("../../services/mongo_transaction_service");

const STATUS_FILTERS = new Set([
  "all",
  "needs_review",
  "missing_weight_unit",
  "invalid_weight_unit",
  "invalid_weight",
  "invalid_dimensions",
  "variant_fallback",
  "package_limit",
  "verified",
]);
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

const createAuditError = (message, statusCode, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

const readRawSnapshot = (record) => {
  const weightUnitPresent = Object.prototype.hasOwnProperty.call(
    record,
    "weightUnit"
  );
  return {
    weightPresent: Object.prototype.hasOwnProperty.call(record, "weight"),
    weight: record.weight ?? null,
    weightUnitPresent,
    weightUnit: weightUnitPresent ? record.weightUnit : null,
    lengthPresent: Object.prototype.hasOwnProperty.call(record, "length"),
    length: record.length ?? null,
    widthPresent: Object.prototype.hasOwnProperty.call(record, "width"),
    width: record.width ?? null,
    heightPresent: Object.prototype.hasOwnProperty.call(record, "height"),
    height: record.height ?? null,
  };
};

const auditSnapshot = (record, effectiveMeasurements = null) => {
  const raw = readRawSnapshot(record);
  return {
    weight: raw.weight,
    weightUnitPresent: raw.weightUnitPresent,
    weightUnit: raw.weightUnit,
    length: raw.length,
    width: raw.width,
    height: raw.height,
    effectiveWeightKg: effectiveMeasurements?.weight ?? null,
    effectiveLengthCm: effectiveMeasurements?.length ?? null,
    effectiveWidthCm: effectiveMeasurements?.width ?? null,
    effectiveHeightCm: effectiveMeasurements?.height ?? null,
  };
};

const getMeasurements = (record) => ({
  weight: record?.weight,
  length: record?.length,
  width: record?.width,
  height: record?.height,
});

const isValidWeight = (weight) =>
  typeof weight === "number" && Number.isFinite(weight) && weight > 0;

const isValidDimension = (dimension) =>
  typeof dimension === "number" &&
  Number.isFinite(dimension) &&
  dimension > 0;

const hasOwnMeasurements = (record) =>
  hasValidShippingMeasurements(getMeasurements(record));

const getVerification = (record, context) =>
  isMeasurementVerificationCurrent(
    record?.shippingMeasurementVerification,
    context
  );

const getResolvedRecord = (product, variant = null) => {
  const isVariant = Boolean(variant);
  const ownMeasurements = getMeasurements(variant || product);
  const variantHasMeasurements =
    isVariant && hasOwnMeasurements(variant);
  const usesProductFallback = isVariant && !variantHasMeasurements;
  const effectiveMeasurements = usesProductFallback
    ? getMeasurements(product)
    : ownMeasurements;
  const measurementSource = usesProductFallback
    ? "product_fallback"
    : isVariant
      ? "variant"
      : "product";
  const target = variant || product;
  const targetUnitPresent = Object.prototype.hasOwnProperty.call(
    target,
    "weightUnit"
  );
  const weightUnit = targetUnitPresent ? target.weightUnit : null;
  const productId = String(product._id);
  const variantId = variant ? String(variant._id) : null;
  const verificationContext = {
    productId,
    variantId,
    source: measurementSource,
    measurements: effectiveMeasurements,
    weightUnit: usesProductFallback
      ? product.weightUnit
      : weightUnit,
  };
  const productFallbackVerified = usesProductFallback
    ? getVerification(product, {
        productId,
        source: "product",
        measurements: getMeasurements(product),
        weightUnit: product.weightUnit,
      })
    : false;
  const variantFallbackVerified = usesProductFallback
    ? getVerification(variant, verificationContext)
    : false;
  const isVerified = usesProductFallback
    ? productFallbackVerified && variantFallbackVerified
    : getVerification(target, verificationContext);
  const staleVerification = usesProductFallback
    ? (product.shippingMeasurementVerification?.status === "verified" &&
        !productFallbackVerified) ||
      (variant.shippingMeasurementVerification?.status === "verified" &&
        !variantFallbackVerified)
    : target.shippingMeasurementVerification?.status === "verified" &&
      !isVerified;

  return {
    productId,
    variantId,
    title: product.title,
    productSku: product.sku,
    variantSku: variant?.sku || "",
    scope: isVariant ? "variant" : "product",
    rawSnapshot: readRawSnapshot(target),
    ownMeasurements,
    effectiveMeasurements,
    measurementSource,
    weightUnit,
    weightUnitPresent: targetUnitPresent,
    isVerified,
    staleVerification,
    usesProductFallback,
  };
};

const getPackageLimits = (getConfig) => {
  try {
    return getConfig();
  } catch (error) {
    if (
      error?.code === "SHIPPING_CONFIGURATION_INVALID" ||
      error?.code === "SHIPPING_CONFIGURATION_MISSING"
    ) {
      return null;
    }
    throw error;
  }
};

const exceedsPackageLimits = (measurements, limits) => {
  if (!limits || !hasValidShippingMeasurements(measurements)) {
    return false;
  }
  const weightKg =
    measurements.weight + limits.packagingWeightOverheadKg;
  const lengthCm =
    measurements.length + 2 * limits.dimensionOverheadCm;
  const widthCm =
    measurements.width + 2 * limits.dimensionOverheadCm;
  const heightCm =
    measurements.height + 2 * limits.dimensionOverheadCm;
  return (
    weightKg > limits.maxPackageWeightKg ||
    lengthCm > limits.maxPackageLengthCm ||
    widthCm > limits.maxPackageWidthCm ||
    heightCm > limits.maxPackageHeightCm
  );
};

const buildAuditRecord = (product, variant, limits) => {
  const resolved = getResolvedRecord(product, variant);
  const productMeasurementsVerified = getVerification(product, {
    productId: String(product._id),
    source: "product",
    measurements: getMeasurements(product),
    weightUnit: product.weightUnit,
  });
  const issues = [];
  if (!resolved.weightUnitPresent) {
    issues.push("missing_weight_unit");
  } else if (resolved.weightUnit !== "kg") {
    issues.push("invalid_weight_unit");
  }
  if (!isValidWeight(resolved.ownMeasurements.weight)) {
    issues.push("invalid_weight");
  }
  if (
    !isValidDimension(resolved.ownMeasurements.length) ||
    !isValidDimension(resolved.ownMeasurements.width) ||
    !isValidDimension(resolved.ownMeasurements.height)
  ) {
    issues.push("invalid_dimensions");
  }
  if (resolved.usesProductFallback) {
    issues.push("variant_fallback");
  }
  if (exceedsPackageLimits(resolved.effectiveMeasurements, limits)) {
    issues.push("package_limit");
  }
  if (!resolved.isVerified) {
    issues.push("needs_review");
  }

  const snapshot = resolved.rawSnapshot;
  const weightGramsEquivalent =
    snapshot.weightUnitPresent &&
    snapshot.weightUnit === "kg" &&
    isValidWeight(snapshot.weight)
      ? snapshot.weight * 1000
      : null;

  return {
    id: `${resolved.scope}:${resolved.variantId || resolved.productId}`,
    productId: resolved.productId,
    productTitle: resolved.title,
    productSku: resolved.productSku,
    variantId: resolved.variantId,
    variantSku: resolved.variantSku,
    scope: resolved.scope,
    weight: snapshot.weight,
    weightUnit:
      typeof snapshot.weightUnit === "string"
        ? snapshot.weightUnit
        : null,
    weightUnitPresent: snapshot.weightUnitPresent,
    weightGramsEquivalent,
    lengthCm: snapshot.length,
    widthCm: snapshot.width,
    heightCm: snapshot.height,
    effectiveMeasurements: resolved.effectiveMeasurements,
    measurementSource: resolved.measurementSource,
    productMeasurementsVerified,
    verified: resolved.isVerified,
    staleVerification: resolved.staleVerification,
    issues,
    version: Number.isInteger(product.__v) ? product.__v : 0,
    versionPresent: Object.prototype.hasOwnProperty.call(product, "__v"),
    updatedAt: product.updatedAt ?? null,
    measurementFingerprint: buildRawMeasurementFingerprint({
      productId: resolved.productId,
      variantId: resolved.variantId,
      measurements: snapshot,
    }),
  };
};

const matchesStatus = (record, status) => {
  if (!status || status === "all") return true;
  if (status === "verified") return record.verified;
  if (status === "needs_review") return !record.verified;
  return record.issues.includes(status);
};

const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parsePagination = (query = {}) => {
  const page = Number(query.page ?? 1);
  const limit = Number(query.limit ?? DEFAULT_PAGE_SIZE);
  const status = String(query.status ?? "all");
  if (!Number.isInteger(page) || page < 1) {
    throw createAuditError("Page must be a positive whole number.", 400, "MEASUREMENT_AUDIT_QUERY_INVALID");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw createAuditError(`Limit must be between 1 and ${MAX_PAGE_SIZE}.`, 400, "MEASUREMENT_AUDIT_QUERY_INVALID");
  }
  if (!STATUS_FILTERS.has(status)) {
    throw createAuditError("Measurement status filter is invalid.", 400, "MEASUREMENT_AUDIT_QUERY_INVALID");
  }
  return { page, limit, status };
};

const normalizeCorrectionInput = (input = {}) => {
  if (input.confirmation !== true) {
    throw createAuditError(
      "Explicit confirmation is required before saving shipping measurements.",
      400,
      "MEASUREMENT_CONFIRMATION_REQUIRED"
    );
  }
  if (
    !Number.isInteger(input.expectedVersion) ||
    input.expectedVersion < 0 ||
    typeof input.expectedVersionPresent !== "boolean" ||
    typeof input.measurementFingerprint !== "string" ||
    !/^[a-f0-9]{64}$/.test(input.measurementFingerprint)
  ) {
    throw createAuditError(
      "The measurement snapshot is invalid or expired. Reload the audit record.",
      409,
      "MEASUREMENT_SNAPSHOT_STALE"
    );
  }
  const action = input.action ?? "correct";
  if (!["correct", "verify_fallback"].includes(action)) {
    throw createAuditError("Measurement action is invalid.", 400, "MEASUREMENT_ACTION_INVALID");
  }
  if (action === "verify_fallback") {
    return {
      action,
      expectedVersion: input.expectedVersion,
      expectedVersionPresent: input.expectedVersionPresent,
      measurementFingerprint: input.measurementFingerprint,
      reason: String(input.reason ?? "").trim().slice(0, 500),
    };
  }

  const weightInGrams = Number(input.weightInGrams);
  const dimensions = {
    length: Number(input.lengthCm),
    width: Number(input.widthCm),
    height: Number(input.heightCm),
  };
  if (!Number.isInteger(weightInGrams) || weightInGrams <= 0) {
    throw createAuditError("Enter a positive whole-number weight in grams.", 422, "MEASUREMENT_WEIGHT_INVALID");
  }
  if (
    Object.values(dimensions).some(
      (value) => !Number.isFinite(value) || value <= 0
    )
  ) {
    throw createAuditError("Enter positive dimensions in centimetres.", 422, "MEASUREMENT_DIMENSIONS_INVALID");
  }
  return {
    action,
    weight: weightInGrams / 1000,
    weightInGrams,
    length: dimensions.length,
    width: dimensions.width,
    height: dimensions.height,
    expectedVersion: input.expectedVersion,
    expectedVersionPresent: input.expectedVersionPresent,
    measurementFingerprint: input.measurementFingerprint,
    reason: String(input.reason ?? "").trim().slice(0, 500),
  };
};

const buildVersionFilter = (versionPresent, version) =>
  versionPresent ? version : { $exists: false };

const createShippingMeasurementAuditService = ({
  ProductModel = Product,
  AuditModel = ProductShippingMeasurementAudit,
  runTransaction = runMongoTransaction,
  getConfig = getPackagePlanningConfig,
  now = () => new Date(),
} = {}) => {
  const listMeasurements = async (query = {}) => {
    const { page, limit, status } = parsePagination(query);
    const search = String(query.search ?? "").trim().slice(0, 100);
    const filter = { isDigital: { $ne: true } };
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { title: regex },
        { sku: regex },
        { "variants.sku": regex },
      ];
    }
    const limits = getPackageLimits(getConfig);
    const summary = {
      total: 0,
      verified: 0,
      needsReview: 0,
      missingWeightUnit: 0,
      invalidWeightUnit: 0,
      invalidWeight: 0,
      invalidDimensions: 0,
      variantFallback: 0,
      packageLimit: 0,
    };
    const records = [];
    const offset = (page - 1) * limit;
    const cursor = ProductModel.collection
      .find(filter, {
        projection: {
          title: 1,
          sku: 1,
          isDigital: 1,
          weight: 1,
          weightUnit: 1,
          length: 1,
          width: 1,
          height: 1,
          shippingMeasurementVerification: 1,
          variants: 1,
          __v: 1,
          updatedAt: 1,
        },
      })
      .sort({ _id: 1 })
      .batchSize(100);

    try {
      for await (const product of cursor) {
        if (product.isDigital === true) continue;
        const rows = [
          buildAuditRecord(product, null, limits),
          ...(product.variants || []).map((variant) =>
            buildAuditRecord(product, variant, limits)
          ),
        ];
        for (const row of rows) {
          summary.total += 1;
          summary.verified += row.verified ? 1 : 0;
          summary.needsReview += row.verified ? 0 : 1;
          summary.missingWeightUnit += row.issues.includes("missing_weight_unit") ? 1 : 0;
          summary.invalidWeightUnit += row.issues.includes("invalid_weight_unit") ? 1 : 0;
          summary.invalidWeight += row.issues.includes("invalid_weight") ? 1 : 0;
          summary.invalidDimensions += row.issues.includes("invalid_dimensions") ? 1 : 0;
          summary.variantFallback += row.issues.includes("variant_fallback") ? 1 : 0;
          summary.packageLimit += row.issues.includes("package_limit") ? 1 : 0;
          if (!matchesStatus(row, status)) continue;
          const matchingCount = summary.filteredCount || 0;
          if (
            matchingCount >= offset &&
            matchingCount < offset + limit
          ) {
            records.push(row);
          }
          summary.filteredCount = (summary.filteredCount || 0) + 1;
        }
      }
    } finally {
      await cursor.close();
    }

    const total = summary.filteredCount || 0;
    delete summary.filteredCount;
    return {
      records,
      summary,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
      packageLimitsAvailable: Boolean(limits),
    };
  };

  const getMeasurementReadinessSummary = async () => {
    const limits = getPackageLimits(getConfig);
    const summary = {
      totalPhysicalProducts: 0,
      verifiedProducts: 0,
      totalVariants: 0,
      verifiedVariants: 0,
      totalMeasurements: 0,
      verifiedMeasurements: 0,
      unverifiedMeasurements: 0,
      staleVerifications: 0,
      invalidMeasurements: 0,
      measurementsExceedingPackageLimits: 0,
      productsBlockedFromQuotePlanning: 0,
      packageLimitsAvailable: Boolean(limits),
    };
    const cursor = ProductModel.collection
      .find(
        { isDigital: { $ne: true } },
        {
          projection: {
            title: 1,
            sku: 1,
            isDigital: 1,
            shippingRequired: 1,
            hasVariants: 1,
            weight: 1,
            weightUnit: 1,
            length: 1,
            width: 1,
            height: 1,
            shippingMeasurementVerification: 1,
            variants: 1,
          },
        }
      )
      .batchSize(100);

    try {
      for await (const product of cursor) {
        if (product.isDigital === true) continue;
        summary.totalPhysicalProducts += 1;
        const productRecord = buildAuditRecord(product, null, limits);
        const variantRecords = (product.variants || []).map((variant) =>
          buildAuditRecord(product, variant, limits)
        );
        summary.totalVariants += variantRecords.length;
        summary.verifiedProducts += productRecord.verified ? 1 : 0;
        summary.verifiedVariants += variantRecords.filter(
          (record) => record.verified
        ).length;

        for (const record of [productRecord, ...variantRecords]) {
          summary.totalMeasurements += 1;
          summary.verifiedMeasurements += record.verified ? 1 : 0;
          summary.unverifiedMeasurements += record.verified ? 0 : 1;
          summary.staleVerifications += record.staleVerification ? 1 : 0;
          summary.invalidMeasurements += record.issues.some((issue) =>
            ["invalid_weight_unit", "invalid_weight", "invalid_dimensions"].includes(
              issue
            )
          )
            ? 1
            : 0;
          summary.measurementsExceedingPackageLimits +=
            record.issues.includes("package_limit") ? 1 : 0;
        }

        if (product.shippingRequired === false) continue;
        const activeVariantRecords = variantRecords.filter(
          (_record, index) => product.variants[index].isActive !== false
        );
        const quoteCandidates =
          product.hasVariants === true
            ? activeVariantRecords
            : [productRecord];
        const blocked =
          quoteCandidates.length === 0 ||
          quoteCandidates.some(
            (record) =>
              !record.verified || record.issues.includes("package_limit")
          );
        summary.productsBlockedFromQuotePlanning += blocked ? 1 : 0;
      }
    } finally {
      await cursor.close();
    }

    return summary;
  };

  const saveMeasurementReview = async (
    productId,
    target,
    input,
    adminUser
  ) => {
    if (!mongoose.isValidObjectId(productId)) {
      throw createAuditError("Product ID is invalid.", 400, "PRODUCT_ID_INVALID");
    }
    const scope = target?.scope;
    if (!["product", "variant"].includes(scope)) {
      throw createAuditError("Measurement scope is invalid.", 400, "MEASUREMENT_SCOPE_INVALID");
    }
    if (scope === "variant" && !mongoose.isValidObjectId(target.variantId)) {
      throw createAuditError("Variant ID is invalid.", 400, "VARIANT_ID_INVALID");
    }
    if (!mongoose.isValidObjectId(adminUser)) {
      throw createAuditError("Administrator identity is invalid.", 401, "ADMIN_ID_INVALID");
    }
    const correction = normalizeCorrectionInput(input);
    if (correction.action === "verify_fallback" && scope !== "variant") {
      throw createAuditError("Only a variant can confirm product-level fallback measurements.", 400, "MEASUREMENT_ACTION_INVALID");
    }

    try {
      await AuditModel.createCollection();
    } catch (error) {
      if (error?.code !== 48 && error?.codeName !== "NamespaceExists") {
        throw error;
      }
    }

    return runTransaction(async (session) => {
      const productObjectId = new mongoose.Types.ObjectId(productId);
      const variantObjectId =
        scope === "variant"
          ? new mongoose.Types.ObjectId(target.variantId)
          : null;
      const current = await ProductModel.collection.findOne(
        { _id: productObjectId },
        { session }
      );
      if (!current) {
        throw createAuditError("Product not found.", 404, "PRODUCT_NOT_FOUND");
      }
      if (current.isDigital === true) {
        throw createAuditError(
          "Digital products do not have physical shipping measurements.",
          409,
          "DIGITAL_PRODUCT_MEASUREMENTS_UNSUPPORTED"
        );
      }
      const variant = variantObjectId
        ? (current.variants || []).find(
            (item) => String(item._id) === String(variantObjectId)
          )
        : null;
      if (variantObjectId && !variant) {
        throw createAuditError("Variant not found.", 404, "VARIANT_NOT_FOUND");
      }
      const targetRecord = variant || current;
      const currentVersionPresent = Object.prototype.hasOwnProperty.call(
        current,
        "__v"
      );
      const currentVersion = currentVersionPresent ? current.__v : 0;
      const currentFingerprint = buildRawMeasurementFingerprint({
        productId,
        variantId: variantObjectId ? String(variantObjectId) : null,
        measurements: readRawSnapshot(targetRecord),
      });
      if (
        currentVersion !== correction.expectedVersion ||
        currentVersionPresent !== correction.expectedVersionPresent ||
        currentFingerprint !== correction.measurementFingerprint
      ) {
        throw createAuditError(
          "Measurements changed after this record was loaded. Reload before saving.",
          409,
          "MEASUREMENT_SNAPSHOT_STALE"
        );
      }

      const beforeEffectiveMeasurements =
        scope === "variant" &&
        !hasValidShippingMeasurements(variant)
          ? getMeasurements(current)
          : getMeasurements(targetRecord);
      const before = auditSnapshot(
        targetRecord,
        beforeEffectiveMeasurements
      );
      let afterMeasurements;
      let measurementSource;
      let action;
      if (correction.action === "verify_fallback") {
        const parentMeasurements = getMeasurements(current);
        if (
          hasValidShippingMeasurements(variant) ||
          !isMeasurementVerificationCurrent(
            current.shippingMeasurementVerification,
            {
              productId: String(productId),
              source: "product",
              measurements: parentMeasurements,
              weightUnit: current.weightUnit,
            }
          )
        ) {
          throw createAuditError(
            "The product measurements must be verified and the variant must be incomplete before fallback can be confirmed.",
            409,
            "VARIANT_FALLBACK_NOT_VERIFIABLE"
          );
        }
        afterMeasurements = parentMeasurements;
        measurementSource = "product_fallback";
        action = "verify_variant_fallback";
      } else {
        afterMeasurements = {
          weight: correction.weight,
          length: correction.length,
          width: correction.width,
          height: correction.height,
        };
        measurementSource = scope === "variant" ? "variant" : "product";
        action = scope === "variant"
          ? "correct_variant"
          : "correct_product";
      }

      const weightUnit = correction.action === "verify_fallback"
        ? current.weightUnit
        : "kg";
      if (
        correction.action === "verify_fallback" &&
        weightUnit !== "kg"
      ) {
        throw createAuditError(
          "The product fallback weight unit is not verified as kilograms.",
          409,
          "VARIANT_FALLBACK_NOT_VERIFIABLE"
        );
      }
      const fingerprint = buildVerificationFingerprint({
        productId,
        variantId: variantObjectId ? String(variantObjectId) : null,
        source: measurementSource,
        measurements: afterMeasurements,
        weightUnit,
      });
      const verification = {
        status: "verified",
        source: measurementSource,
        fingerprint,
        verifiedAt: now(),
        verifiedBy: new mongoose.Types.ObjectId(adminUser),
      };
      const updatedAt = now();
      const update = {
        $set: {
          updatedAt,
          ...(scope === "product"
            ? {
                weight: afterMeasurements.weight,
                weightUnit: "kg",
                length: afterMeasurements.length,
                width: afterMeasurements.width,
                height: afterMeasurements.height,
                shippingMeasurementVerification: verification,
              }
            : correction.action === "verify_fallback"
              ? {
                  "variants.$.shippingMeasurementVerification": verification,
                }
              : {
                  "variants.$.weight": afterMeasurements.weight,
                  "variants.$.weightUnit": "kg",
                  "variants.$.length": afterMeasurements.length,
                  "variants.$.width": afterMeasurements.width,
                  "variants.$.height": afterMeasurements.height,
                  "variants.$.shippingMeasurementVerification": verification,
                }),
        },
        $inc: { __v: 1 },
      };
      const filter = {
        _id: productObjectId,
        __v: buildVersionFilter(
          currentVersionPresent,
          correction.expectedVersion
        ),
        ...(variantObjectId ? { "variants._id": variantObjectId } : {}),
      };
      const result = await ProductModel.collection.updateOne(
        filter,
        update,
        { session }
      );
      if (result.matchedCount !== 1) {
        throw createAuditError(
          "Measurements changed while saving. Reload before retrying.",
          409,
          "MEASUREMENT_SNAPSHOT_STALE"
        );
      }

      const after = auditSnapshot(
        correction.action === "verify_fallback"
          ? targetRecord
          : {
              weight: afterMeasurements.weight,
              weightUnit: "kg",
              length: afterMeasurements.length,
              width: afterMeasurements.width,
              height: afterMeasurements.height,
            },
        correction.action === "verify_fallback"
          ? afterMeasurements
          : afterMeasurements
      );
      await AuditModel.create(
        [
          {
            product: productObjectId,
            productTitle: current.title,
            productSku: current.sku,
            variantId: variantObjectId,
            variantSku: variant?.sku || "",
            action,
            before,
            after,
            reason: correction.reason,
            productVersionBefore: currentVersion,
            productVersionAfter: currentVersion + 1,
            adminUser: new mongoose.Types.ObjectId(adminUser),
          },
        ],
        { session }
      );
      return {
        success: true,
        action,
        version: currentVersion + 1,
        measurements: afterMeasurements,
        verification,
      };
    });
  };

  const listHistory = async (productId, measurementKey) => {
    if (!mongoose.isValidObjectId(productId)) {
      throw createAuditError("Product ID is invalid.", 400, "PRODUCT_ID_INVALID");
    }
    const filter = { product: new mongoose.Types.ObjectId(productId) };
    if (measurementKey !== "product") {
      if (!mongoose.isValidObjectId(measurementKey)) {
        throw createAuditError("Measurement record ID is invalid.", 400, "MEASUREMENT_ID_INVALID");
      }
      filter.variantId = new mongoose.Types.ObjectId(measurementKey);
    } else {
      filter.variantId = null;
    }
    const history = await AuditModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(MAX_PAGE_SIZE)
      .lean();
    return history;
  };

  return {
    listMeasurements,
    getMeasurementReadinessSummary,
    listHistory,
    saveMeasurementReview,
  };
};

const defaultService = createShippingMeasurementAuditService();

module.exports = {
  buildAuditRecord,
  buildRawMeasurementFingerprint,
  createShippingMeasurementAuditService,
  normalizeCorrectionInput,
  parsePagination,
  readRawSnapshot,
  ...defaultService,
};
