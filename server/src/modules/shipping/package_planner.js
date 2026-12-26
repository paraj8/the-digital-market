const { ShippingError } = require("./shipping_errors");
const {
  isMeasurementVerificationCurrent,
} = require("./measurement_verification");
const {
  getEffectivePackingPolicy,
  isPackingPolicyVerified,
} = require("./shipping_packing_policy");

const ROTATIONS = {
  fixed: [[0, 1, 2]],
  base: [[0, 1, 2], [1, 0, 2]],
  any_orthogonal: [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ],
};

const buildStackedDimensions = (
  items,
  {
    stackingAxis = 2,
    rotationPolicy = "any_orthogonal",
  } = {}
) => {
  if (!["fixed", "base", "any_orthogonal"].includes(rotationPolicy)) {
    return null;
  }
  if (!Array.isArray(items) || items.length === 0 ||
      !Number.isInteger(stackingAxis) || stackingAxis < 0 || stackingAxis > 2) {
    return null;
  }

  const axes = [...ROTATIONS[rotationPolicy]];
  let lengthCm = 0;
  let widthCm = 0;
  let heightCm = 0;
  const orientations = [];

  for (const item of items) {
    const dimensions = [Number(item.lengthCm), Number(item.widthCm), Number(item.heightCm)];
    if (!dimensions.every((dimension) => Number.isFinite(dimension) && dimension > 0)) {
      return null;
    }
    const unique = new Map();
    for (const order of axes) {
      const candidate = order.map((index) => dimensions[index]);
      unique.set(candidate.join(","), candidate);
    }
    const permitted = [...unique.values()];
    const selected = permitted.sort((left, right) => {
      if (stackingAxis === 0) {
        return (
          left[0] - right[0] ||
          right[1] - left[1] ||
          right[2] - left[2] ||
          left.join(",").localeCompare(right.join(","))
        );
      }
      if (stackingAxis === 1) {
        return (
          left[1] - right[1] ||
          right[0] - left[0] ||
          right[2] - left[2] ||
          left.join(",").localeCompare(right.join(","))
        );
      }
      return (
        left[2] - right[2] ||
        right[0] - left[0] ||
        right[1] - left[1] ||
        left.join(",").localeCompare(right.join(","))
      );
    })[0];
    orientations.push(selected);
  }

  const stackingIndexValues = orientations.map((orientation) => orientation[stackingAxis]);
  if (stackingAxis === 0) {
    lengthCm = stackingIndexValues.reduce((total, value) => total + value, 0);
    widthCm = Math.max(...orientations.map((orientation) => orientation[1]));
    heightCm = Math.max(...orientations.map((orientation) => orientation[2]));
  } else if (stackingAxis === 1) {
    lengthCm = Math.max(...orientations.map((orientation) => orientation[0]));
    widthCm = stackingIndexValues.reduce((total, value) => total + value, 0);
    heightCm = Math.max(...orientations.map((orientation) => orientation[2]));
  } else {
    lengthCm = Math.max(...orientations.map((orientation) => orientation[0]));
    widthCm = Math.max(...orientations.map((orientation) => orientation[1]));
    heightCm = stackingIndexValues.reduce((total, value) => total + value, 0);
  }
  const volumeCm3 = lengthCm * widthCm * heightCm;
  return {
    lengthCm,
    widthCm,
    heightCm,
    volumeCm3,
    stackingAxis:
      stackingAxis === 0 ? "length" : stackingAxis === 1 ? "width" : "height",
    orientations,
  };
};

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
  const configuredPackageLimit =
    Number.isInteger(config.maxPackagesPerShipment) &&
    config.maxPackagesPerShipment > 0
      ? Math.min(config.maxPackagesPerShipment, 100)
      : 0;
  if (!configuredPackageLimit) {
    throw new ShippingError(
      "The configured package limit is invalid.",
      503,
      "SHIPPING_CONFIGURATION_INVALID"
    );
  }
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

    const policy = getEffectivePackingPolicy(product, allocation.variantId
      ? resolveVariantShippingMeasurements(product, allocation.variantId).variant
      : null);
    const stackingVerified =
      policy?.stackingAllowed === true &&
      isPackingPolicyVerified(policy, {
        weight: measurements.weight,
        length: measurements.length,
        width: measurements.width,
        height: measurements.height,
      });
    const maxStackLoadKg = stackingVerified
      ? Number(policy.maxStackLoadKg)
      : 0;
    const maximumQuantityByStackLoad = stackingVerified
      ? Math.floor(maxStackLoadKg / measurements.weight) + 1
      : 1;
    const maximumQuantityByLength = policy?.requiresSeparatePackaging === true ||
      policy?.consolidationMode === "separate"
      ? 1
      : 100;
    const maximumQuantityByWeight = Math.floor(
      (config.maxPackageWeightKg - config.packagingWeightOverheadKg) /
        measurements.weight
    );
    const maximumQuantityPerPackage = Math.min(
      maximumQuantityByLength,
      maximumQuantityByWeight,
      maximumQuantityByStackLoad
    );
    const singleUnitDimensions = {
      lengthCm: measurements.length + 2 * config.dimensionOverheadCm,
      widthCm: measurements.width + 2 * config.dimensionOverheadCm,
      heightCm: measurements.height + 2 * config.dimensionOverheadCm,
    };
    if (
      maximumQuantityPerPackage < 1 ||
      singleUnitDimensions.widthCm > config.maxPackageWidthCm ||
      singleUnitDimensions.heightCm > config.maxPackageHeightCm
    ) {
      throw new ShippingError(
        `A conservatively packed unit of ${product.title || "a shippable product"} exceeds configured package limits.`,
        422,
        "SHIPPING_PACKAGE_LIMIT_EXCEEDED"
      );
    }

    let remainingQuantity = allocation.quantity;
    while (remainingQuantity > 0) {
      if (packages.length >= configuredPackageLimit) {
        throw new ShippingError(
          "The shipment exceeds SHIPPING_MAX_PACKAGES_PER_SHIPMENT.",
          422,
          "SHIPPING_PACKAGE_COUNT_EXCEEDED"
        );
      }
      const quantity = Math.min(
        remainingQuantity,
        maximumQuantityPerPackage
      );
      const unitItems = Array.from({ length: quantity }, () => ({
        lengthCm: measurements.length,
        widthCm: measurements.width,
        heightCm: measurements.height,
      }));
      const candidateDimensions = [];
      if (stackingVerified) {
        for (const stackingAxis of [0, 1, 2]) {
          const candidate = buildStackedDimensions(unitItems, {
            stackingAxis,
            rotationPolicy: policy.rotationPolicy || "fixed",
          });
          if (candidate) {
            candidateDimensions.push({
              lengthCm: candidate.lengthCm + 2 * config.dimensionOverheadCm,
              widthCm: candidate.widthCm + 2 * config.dimensionOverheadCm,
              heightCm: candidate.heightCm + 2 * config.dimensionOverheadCm,
              strategy: `stack_${candidate.stackingAxis}`,
              selectedOrientations: candidate.orientations,
            });
          }
        }
      }
      const fixedRow = {
        lengthCm:
          measurements.length * quantity +
          2 * config.dimensionOverheadCm,
        widthCm: singleUnitDimensions.widthCm,
        heightCm: singleUnitDimensions.heightCm,
        strategy: "side_by_side_length",
        selectedOrientations: unitItems.map(() => [
          measurements.length,
          measurements.width,
          measurements.height,
        ]),
      };
      candidateDimensions.push(fixedRow);
      const carrierValidCandidates = candidateDimensions.filter(
        (candidate) =>
          candidate.lengthCm <= config.maxPackageLengthCm &&
          candidate.widthCm <= config.maxPackageWidthCm &&
          candidate.heightCm <= config.maxPackageHeightCm
      );
      const bestCandidate = (carrierValidCandidates.length
        ? carrierValidCandidates
        : candidateDimensions
      ).sort(
        (left, right) =>
          left.lengthCm * left.widthCm * left.heightCm -
            right.lengthCm * right.widthCm * right.heightCm ||
          left.lengthCm - right.lengthCm ||
          left.widthCm - right.widthCm ||
          left.heightCm - right.heightCm ||
          left.strategy.localeCompare(right.strategy)
      )[0];
      const dimensions = {
        lengthCm: bestCandidate.lengthCm,
        widthCm: bestCandidate.widthCm,
        heightCm: bestCandidate.heightCm,
      };
      const actualWeightKg =
        measurements.weight * quantity +
        config.packagingWeightOverheadKg;
      if (
        dimensions.lengthCm > config.maxPackageLengthCm ||
        dimensions.widthCm > config.maxPackageWidthCm ||
        dimensions.heightCm > config.maxPackageHeightCm ||
        actualWeightKg > config.maxPackageWeightKg
      ) {
        throw new ShippingError(
          `A packed unit of ${product.title || "a shippable product"} exceeds configured package limits.`,
          422,
          "SHIPPING_PACKAGE_LIMIT_EXCEEDED"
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
        quantity,
        packingStrategy: bestCandidate.strategy,
        selectedOrientations: bestCandidate.selectedOrientations,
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
      remainingQuantity -= quantity;
    }
  }

  return {
    packingPlanVersion: 3,
    packingMethod: "dimension_optimized_profile_free",
    packingNote:
      "Verified packing permissions determine permitted rotation and stacking. The bounded planner compares length, width, and height stacking plus side-by-side arrangements and selects the smallest valid occupied volume. Unit weight is multiplied by quantity and packaging tare is added once per parcel.",
    packages,
  };
};

module.exports = {
  validateMeasurements,
  resolveVariantShippingMeasurements,
  buildPackagePlan,
  buildStackedDimensions,
};
