const { ShippingError } = require("./shipping_errors");
const {
  isMeasurementVerificationCurrent,
} = require("./measurement_verification");

const resolveVariantShippingMeasurements = (product, variantId = null) => {
  const variant = variantId
    ? (typeof product?.variants?.id === "function"
        ? product.variants.id(variantId)
        : product?.variants?.find(
            (candidate) => String(candidate._id) === String(variantId)
          ))
    : null;
  const variantHasMeasurements =
    variant &&
    Number.isFinite(Number(variant.weight)) &&
    Number(variant.weight) > 0 &&
    Number.isFinite(Number(variant.length)) &&
    Number(variant.length) > 0 &&
    Number.isFinite(Number(variant.width)) &&
    Number(variant.width) > 0 &&
    Number.isFinite(Number(variant.height)) &&
    Number(variant.height) > 0;

  const source = variantHasMeasurements ? variant : product;
  return {
    weight: Number(source?.weight),
    length: Number(source?.length),
    width: Number(source?.width),
    height: Number(source?.height),
    usedVariantMeasurements: Boolean(variantHasMeasurements),
    measurementSource: variantHasMeasurements
      ? "variant"
      : variant
        ? "product_fallback"
        : "product",
    variant,
    source,
  };
};

const validateMeasurements = (product, config, variantId = null) => {
  const resolved = resolveVariantShippingMeasurements(product, variantId);
  const measurements = {
    weight: resolved.weight,
    length: resolved.length,
    width: resolved.width,
    height: resolved.height,
  };
  if (
    Object.values(measurements).some(
      (value) => !Number.isFinite(value) || value <= 0
    )
  ) {
    throw new ShippingError(
      `Valid packed-unit weight and dimensions are required for ${product.title || "a shippable product"}.`,
      422,
      "SHIPPING_MEASUREMENTS_REQUIRED"
    );
  }
  const productId = String(product._id);
  const verificationContext = {
    productId,
    variantId: resolved.variant?._id
      ? String(resolved.variant._id)
      : null,
    source: resolved.measurementSource,
    measurements,
    weightUnit: resolved.source?.weightUnit,
  };
  const isVerified =
    resolved.measurementSource === "product_fallback"
      ? isMeasurementVerificationCurrent(
          product.shippingMeasurementVerification,
          {
            productId,
            source: "product",
            measurements: {
              weight: Number(product.weight),
              length: Number(product.length),
              width: Number(product.width),
              height: Number(product.height),
            },
            weightUnit: product.weightUnit,
          }
        ) &&
        isMeasurementVerificationCurrent(
          resolved.variant?.shippingMeasurementVerification,
          verificationContext
        )
      : isMeasurementVerificationCurrent(
          resolved.source?.shippingMeasurementVerification,
          verificationContext
        );
  if (!isVerified) {
    throw new ShippingError(
      `Shipping measurements for ${product.title || "a shippable product"} require administrator verification.`,
      422,
      "SHIPPING_MEASUREMENTS_UNVERIFIED"
    );
  }
  if (config.weightUnit !== "kg" || config.dimensionUnit !== "cm") {
    throw new ShippingError(
      "Package planning requires kilogram and centimetre measurements.",
      503,
      "SHIPPING_CONFIGURATION_INVALID"
    );
  }
  return measurements;
};

const buildPackagePlan = (allocations, config) => {
  if (!Array.isArray(allocations)) {
    throw new ShippingError(
      "Warehouse allocation preview is invalid.",
      500,
      "SHIPPING_ALLOCATION_INVALID"
    );
  }

  const packages = [];
  for (const allocation of allocations) {
    const product = allocation.product;
    if (
      !product ||
      product.isDigital === true ||
      product.shippingRequired === false
    ) {
      continue;
    }
    const measurements = validateMeasurements(
      product,
      config,
      allocation.variantId
    );
    if (!Number.isInteger(allocation.quantity) || allocation.quantity < 1) {
      throw new ShippingError(
        "Package allocation quantity must be a positive whole number.",
        422,
        "SHIPPING_ALLOCATION_INVALID"
      );
    }

    const dimensions = {
      lengthCm:
        measurements.length * allocation.quantity +
        2 * config.dimensionOverheadCm,
      widthCm: measurements.width + 2 * config.dimensionOverheadCm,
      heightCm: measurements.height + 2 * config.dimensionOverheadCm,
    };
    const actualWeightKg =
      measurements.weight * allocation.quantity +
      config.packagingWeightOverheadKg;
    if (
      dimensions.lengthCm > config.maxPackageLengthCm ||
      dimensions.widthCm > config.maxPackageWidthCm ||
      dimensions.heightCm > config.maxPackageHeightCm ||
      actualWeightKg > config.maxPackageWeightKg
    ) {
      throw new ShippingError(
        `A conservatively packed allocation of ${product.title || "a shippable product"} exceeds configured package limits.`,
        422,
        "SHIPPING_PACKAGE_LIMIT_EXCEEDED"
      );
    }

    if (packages.length >= config.maxPackagesPerShipment) {
      throw new ShippingError(
        "The shipment exceeds SHIPPING_MAX_PACKAGES_PER_SHIPMENT.",
        422,
        "SHIPPING_PACKAGE_COUNT_EXCEEDED"
      );
    }

    const volumeCm3 =
      dimensions.lengthCm * dimensions.widthCm * dimensions.heightCm;
    const volumetricWeightKg =
      volumeCm3 / config.volumetricDivisorCm3PerKg;
    packages.push({
      packageNumber: packages.length + 1,
      orderItemIndex: allocation.orderItemIndex,
      productId: String(product._id),
      variantId: allocation.variantId
        ? String(allocation.variantId)
        : null,
      warehouseId: String(allocation.warehouseId),
      warehouseName: allocation.warehouseName,
      warehouseCode: allocation.warehouseCode,
      quantity: allocation.quantity,
      shippingChargeType:
        product.shippingChargeType === "charge" ? "charge" : "free",
      actualWeightKg,
      volumetricWeightKg,
      chargeableWeightKg: Math.max(
        actualWeightKg,
        volumetricWeightKg
      ),
      ...dimensions,
      volumeCm3,
    });
  }

  return {
    packingPlanVersion: 2,
    packingMethod: "conservative_single_variant_row",
    packingNote:
      "Each product and variant allocation is one package: identical sellable units are placed in a single row along the measured length, without rotation or stacking. Unit weight is multiplied by quantity, packaging overhead is added once, and dimension overhead is added to each outer side. Different allocations remain separate; this plan does not optimize carton packing.",
    packages,
  };
};

module.exports = {
  validateMeasurements,
  resolveVariantShippingMeasurements,
  buildPackagePlan,
};
