const {
  getEffectivePackingPolicy,
  isPackingPolicyVerified,
  normalizeShippingClass,
  ROTATION_POLICIES,
} = require("./shipping_packing_policy");
const {
  resolveVariantShippingMeasurements,
} = require("./package_planner");
const {
  isMeasurementVerificationCurrent,
} = require("./measurement_verification");
const {
  isPackagingProfileVerified,
} = require("./shipping_packaging_profile_verification");
const {
  isPackagingProfileCompatible,
  isPackagingTypeCompatible,
  packagingTypeFromProfile,
} = require("./effective_packaging_configuration");

const MAX_EXPANDED_UNITS = 300;
const MAX_PACKAGES = 100;
const MAX_PLACEMENT_ATTEMPTS = 50000;

const ROTATIONS = {
  fixed: [[0, 1, 2]],
  base: [
    [0, 1, 2],
    [1, 0, 2],
  ],
  any_orthogonal: [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ],
};

const addBlocker = (blockers, code, message) => {
  if (!blockers.some((blocker) => blocker.code === code)) {
    blockers.push({ code, message });
  }
};

const dimensionsOf = (value) => [
  Number(value?.lengthCm),
  Number(value?.widthCm),
  Number(value?.heightCm),
];

const effectiveProfileExternalDimensions = (profile) => {
  const flexible = profile.geometry === "flexible_bag"
    ? profile.flexibleBagConstraints
    : null;
  if (!flexible) return dimensionsOf(profile.externalDimensionsCm);
  const allowance = flexible.externalDimensionAllowanceCm;
  const measuredEnvelopeMaximum = [
    Number(flexible.usableBagLengthCm) + Number(allowance.lengthCm),
    Number(flexible.usableOpeningWidthCm) + Number(allowance.widthCm),
    Number(flexible.maximumFillThicknessCm) + Number(allowance.heightCm),
  ];
  const configuredMaximum = dimensionsOf(profile.externalDimensionsCm);
  return measuredEnvelopeMaximum.map((dimension, index) =>
    Math.min(dimension, configuredMaximum[index])
  );
};

const effectiveProfileInternalDimensions = (profile) => {
  const flexible = profile.geometry === "flexible_bag"
    ? profile.flexibleBagConstraints
    : null;
  return flexible
    ? [
        Number(flexible.usableBagLengthCm),
        Number(flexible.usableOpeningWidthCm),
        Number(flexible.maximumFillThicknessCm),
      ]
    : dimensionsOf(profile.internalDimensionsCm);
};

const isValidDimensions = (dimensions) =>
  dimensions.every(
    (dimension) => Number.isFinite(dimension) && dimension > 0
  );

const findVariant = (product, variantId) =>
  product?.variants?.find?.(
    (candidate) => String(candidate._id) === String(variantId)
  ) || null;

const resolveAllocationInput = (allocation, profiles = []) => {
  const product = allocation.product;
  const variant =
    allocation.variant ||
    (allocation.variantId ? findVariant(product, allocation.variantId) : null);
  const resolved = allocation.measurements
    ? null
    : resolveVariantShippingMeasurements(product, allocation.variantId);
  const rawMeasurements =
    allocation.measurements || {
      weight: resolved?.weight,
      length: resolved?.length,
      width: resolved?.width,
      height: resolved?.height,
    };
  const measurements = {
    weightKg: Number(rawMeasurements.weightKg ?? rawMeasurements.weight),
    lengthCm: Number(rawMeasurements.lengthCm ?? rawMeasurements.length),
    widthCm: Number(rawMeasurements.widthCm ?? rawMeasurements.width),
    heightCm: Number(rawMeasurements.heightCm ?? rawMeasurements.height),
  };
  const policy =
    allocation.packingPolicy ||
    getEffectivePackingPolicy(product, variant);
  const packagingProfileId =
    allocation.packagingConfigurationResolved === true
      ? allocation.packagingProfileId
      : allocation.packagingProfileId ??
        (variant?.packagingProfileOverride === true
          ? variant.packagingProfileId
          : product?.packagingProfileId);
  const selectedProfile = packagingProfileId
    ? profiles.find(
        (profile) =>
          String(profile._id || profile.id) === String(packagingProfileId)
      )
    : profiles.find((profile) => profile.isDefault === true);
  const packagingType =
    allocation.packagingType ||
    product?.packagingType ||
    packagingTypeFromProfile(selectedProfile);
  let measurementVerified = allocation.measurementVerified;
  let packingPolicyVerified = allocation.packingPolicyVerified;
  if (measurementVerified === undefined && resolved) {
    const verificationContext = {
      productId: String(product._id),
      variantId: resolved.variant?._id
        ? String(resolved.variant._id)
        : null,
      source: resolved.measurementSource,
      measurements: {
        weight: measurements.weightKg,
        length: measurements.lengthCm,
        width: measurements.widthCm,
        height: measurements.heightCm,
      },
      weightUnit: resolved.source?.weightUnit,
    };
    measurementVerified =
      resolved.measurementSource === "product_fallback"
        ? isMeasurementVerificationCurrent(
            product.shippingMeasurementVerification,
            {
              ...verificationContext,
              variantId: null,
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
  }
  if (
    packingPolicyVerified === undefined &&
    policy &&
    measurements.weightKg > 0
  ) {
    packingPolicyVerified = isPackingPolicyVerified(policy, {
      weight: measurements.weightKg,
      length: measurements.lengthCm,
      width: measurements.widthCm,
      height: measurements.heightCm,
    });
  }
  return {
    measurements,
    policy,
    packagingProfileId: packagingProfileId ? String(packagingProfileId) : null,
    packagingType: packagingType || null,
    measurementVerified: measurementVerified === true,
    packingPolicyVerified: packingPolicyVerified === true,
  };
};

const profileWarehouseIds = (profile) =>
  (profile.warehouseIds || [profile.warehouseId])
    .filter(Boolean)
    .map(String);

const isProfileVerified = (profile) =>
  isPackagingProfileVerified(profile);

const isProfileAvailable = (profile, warehouseId) =>
  profile.isActive === true &&
  isProfileVerified(profile) &&
  profileWarehouseIds(profile).includes(String(warehouseId));

const getAllowedOrientations = (dimensions, itemPolicy, profilePolicy) => {
  const itemRotation = itemPolicy?.rotationPolicy || "fixed";
  const profileRotation = profilePolicy?.rotationPolicy || "fixed";
  if (
    !ROTATION_POLICIES.includes(itemRotation) ||
    !ROTATION_POLICIES.includes(profileRotation)
  ) {
    return [];
  }
  const itemAllowed = new Set(ROTATIONS[itemRotation].map((order) => order.join("")));
  const profileAllowed = new Set(
    ROTATIONS[profileRotation].map((order) => order.join(""))
  );
  return ROTATIONS.any_orthogonal
    .filter((order) => itemAllowed.has(order.join("")) && profileAllowed.has(order.join("")))
    .map((order) => ({
      order,
      dimensions: order.map((index) => dimensions[index]),
      key: order.join(""),
    }))
    .filter(
      (orientation, index, list) =>
        list.findIndex(
          (candidate) =>
            candidate.dimensions.join(",") ===
            orientation.dimensions.join(",")
        ) === index
    );
};

const overlaps = (left, right) =>
  left.x < right.x + right.lengthCm &&
  left.x + left.lengthCm > right.x &&
  left.y < right.y + right.widthCm &&
  left.y + left.widthCm > right.y &&
  left.z < right.z + right.heightCm &&
  left.z + left.heightCm > right.z;

const supportsPlacement = (placement, placements, profile) => {
  if (placement.z === 0) return { supportedBy: null };
  if (profile.stackingAllowed !== true) return null;
  const supportIndex = placements.findIndex(
    (support) =>
      Math.abs(support.z + support.heightCm - placement.z) < 1e-9 &&
      support.x <= placement.x &&
      support.y <= placement.y &&
      support.x + support.lengthCm >= placement.x + placement.lengthCm &&
      support.y + support.widthCm >= placement.y + placement.widthCm &&
      support.unit.stackingAllowed === true &&
      Number.isFinite(support.unit.maxStackLoadKg)
  );
  if (supportIndex < 0) return null;
  const support = placements[supportIndex];
  if (
    support.supportedLoadKg + placement.unit.weightKg >
    support.unit.maxStackLoadKg
  ) {
    return null;
  }
  return { supportedBy: supportIndex };
};

const propagateStackLoad = (placements, placement, supportedBy) => {
  let parentIndex = supportedBy;
  while (parentIndex !== null) {
    const parent = placements[parentIndex];
    parent.supportedLoadKg += placement.unit.weightKg;
    parentIndex = parent.supportedBy;
  }
};

const candidateCoordinates = (placements, dimensionKey, positionKey) => {
  const coordinates = new Set([0]);
  for (const placement of placements) {
    coordinates.add(
      placement[positionKey] + placement[dimensionKey]
    );
  }
  return [...coordinates].sort((left, right) => left - right);
};

const findPlacement = (
  unit,
  placements,
  profile,
  attempts
) => {
  const flexible = profile.geometry === "flexible_bag"
    ? profile.flexibleBagConstraints
    : null;
  const internal = flexible
    ? [
        Number(flexible.usableBagLengthCm) -
          Number(flexible.sealingAllowanceCm),
        Number(flexible.usableOpeningWidthCm),
        Number(flexible.maximumFillThicknessCm),
      ]
    : dimensionsOf(profile.internalDimensionsCm);
  const orientations = getAllowedOrientations(
    [unit.lengthCm, unit.widthCm, unit.heightCm],
    unit.policy,
    profile
  );
  const xCoordinates = candidateCoordinates(
    placements,
    "lengthCm",
    "x"
  );
  const yCoordinates = candidateCoordinates(
    placements,
    "widthCm",
    "y"
  );
  const zCoordinates = [...new Set([
    0,
    ...placements.map(
      (placement) => placement.z + placement.heightCm
    ),
  ])].sort((left, right) => left - right);
  const candidates = [];
  for (const z of zCoordinates) {
    for (const y of yCoordinates) {
      for (const x of xCoordinates) {
        for (const orientation of orientations) {
          attempts.count += 1;
          if (attempts.count > attempts.limit) {
            return { computationLimit: true };
          }
          const [lengthCm, widthCm, heightCm] =
            orientation.dimensions;
          const candidate = {
            x,
            y,
            z,
            lengthCm,
            widthCm,
            heightCm,
            unit,
          };
          if (
            x + lengthCm > internal[0] + 1e-9 ||
            y + widthCm > internal[1] + 1e-9 ||
            z + heightCm > internal[2] + 1e-9 ||
            placements.some((placement) => overlaps(candidate, placement))
          ) {
            continue;
          }
          const support = supportsPlacement(candidate, placements, profile);
          if (support === null) continue;
          const placement = {
            ...candidate,
            rotation: orientation.key,
            supportedBy: support.supportedBy,
            supportedLoadKg: 0,
          };
          const occupiedLengthCm =
            Math.max(
              0,
              ...placements.map((existing) => existing.x + existing.lengthCm),
              placement.x + placement.lengthCm
            );
          const occupiedWidthCm =
            Math.max(
              0,
              ...placements.map((existing) => existing.y + existing.widthCm),
              placement.y + placement.widthCm
            );
          const occupiedHeightCm =
            Math.max(
              0,
              ...placements.map((existing) => existing.z + existing.heightCm),
              placement.z + placement.heightCm
            );
          candidates.push({
            placement,
            occupiedVolumeCm3:
              occupiedLengthCm * occupiedWidthCm * occupiedHeightCm,
            occupiedHeightCm,
          });
        }
      }
    }
  }
  if (candidates.length > 0) {
    const best = candidates.sort(
      (left, right) =>
        right.placement.z - left.placement.z ||
        left.occupiedVolumeCm3 - right.occupiedVolumeCm3 ||
        left.occupiedHeightCm - right.occupiedHeightCm ||
        left.placement.x - right.placement.x ||
        left.placement.y - right.placement.y ||
        left.placement.rotation.localeCompare(right.placement.rotation)
    )[0];
    return { placement: best.placement };
  }
  return { noFit: true };
};

const sortUnits = (units) =>
  [...units].sort(
    (left, right) =>
      right.volumeCm3 - left.volumeCm3 ||
      right.weightKg - left.weightKg ||
      left.unitKey.localeCompare(right.unitKey)
  );

const sortUnitSequences = (units) => {
  const stable = [...units].sort(
    (left, right) =>
      left.unitKey.localeCompare(right.unitKey)
  );
  const byVolume = sortUnits(units);
  const byWeight = [...units].sort(
    (left, right) =>
      right.weightKg - left.weightKg ||
      right.volumeCm3 - left.volumeCm3 ||
      left.unitKey.localeCompare(right.unitKey)
  );
  const byLongestSide = [...units].sort(
    (left, right) =>
      Math.max(right.lengthCm, right.widthCm, right.heightCm) -
        Math.max(left.lengthCm, left.widthCm, left.heightCm) ||
      right.volumeCm3 - left.volumeCm3 ||
      left.unitKey.localeCompare(right.unitKey)
  );
  return [stable, byVolume, byWeight, byLongestSide].filter(
    (sequence, index, all) =>
      all.findIndex(
        (candidate) =>
          candidate.map((unit) => unit.unitKey).join("|") ===
          sequence.map((unit) => unit.unitKey).join("|")
      ) === index
  );
};

const canUseProfile = (profile, group, ignorePreference = false) => {
  if (!isProfileAvailable(profile, group.warehouseId)) return false;
  if (!isPackagingTypeCompatible(profile, group.packagingType)) return false;
  if (
    !ignorePreference &&
    group.preferredProfileId &&
    group.units.some((unit) => !unit.packagingProfileId) &&
    String(profile._id || profile.id) !== group.preferredProfileId
  ) {
    return false;
  }
  if (
    group.packagingProfileId &&
    String(profile._id || profile.id) !== group.packagingProfileId
  ) {
    return false;
  }
  if (
    group.units.some(
      (unit) =>
        unit.policy.compatibilityClass &&
        !isPackagingProfileCompatible(profile, unit.policy)
    )
  ) {
    return false;
  }
  const restrictedClasses = (profile.compatiblePackingClasses || [])
    .map(normalizeShippingClass)
    .filter(Boolean);
  if (
    restrictedClasses.length > 0 &&
    group.units.some(
      (unit) =>
        unit.shippingClass &&
        !restrictedClasses.includes(unit.shippingClass)
    )
  ) {
    return false;
  }
  if (group.mode === "separate") {
    return profile.allowSingleItemPacking !== false;
  }
  if (group.mode === "combine") {
    return true;
  }
  return group.classNames.every((className) =>
    profile.compatiblePackingClasses?.includes(className)
  );
};

const buildUnitGroups = (units, profiles) => {
  const groups = [];
  const compatibleClassGroups = new Map();
  for (const unit of units) {
    if (unit.policy.consolidationMode === "separate" ||
        unit.policy.requiresSeparatePackaging === true) {
      groups.push({
        warehouseId: unit.warehouseId,
        warehouseName: unit.warehouseName,
        warehouseCode: unit.warehouseCode,
        shippingChargeType: unit.shippingChargeType,
        packagingType: unit.packagingType,
        mode: "separate",
        className: null,
        classNames: [],
        packagingProfileId: unit.packagingProfileId,
        preferredProfileId: unit.preferredProfileId,
        requiresDefault: !unit.packagingProfileId && !unit.packagingType,
        units: [unit],
      });
      continue;
    }
    if (
      unit.policy.consolidationMode === "combine" &&
      !unit.policy.compatibilityClass
    ) {
      const key = `${unit.warehouseId}:${unit.shippingChargeType}:${unit.packagingType || ""}:combine:${unit.packagingProfileId || ""}:${unit.preferredProfileId || ""}`;
      if (!compatibleClassGroups.has(key)) {
        compatibleClassGroups.set(key, {
          warehouseId: unit.warehouseId,
          warehouseName: unit.warehouseName,
          warehouseCode: unit.warehouseCode,
          shippingChargeType: unit.shippingChargeType,
          packagingType: unit.packagingType,
          className: "combine",
          packagingProfileId: unit.packagingProfileId,
          preferredProfileId: unit.preferredProfileId,
          requiresDefault: !unit.packagingProfileId && !unit.packagingType,
          units: [],
        });
      }
      compatibleClassGroups.get(key).units.push(unit);
      compatibleClassGroups.get(key).requiresDefault =
        compatibleClassGroups.get(key).requiresDefault ||
        !unit.packagingProfileId && !unit.packagingType;
      continue;
    }
    const key = `${unit.warehouseId}:${unit.shippingChargeType}:${unit.packagingType || ""}:${unit.policy.compatibilityClass}:${unit.packagingProfileId || ""}:${unit.preferredProfileId || ""}`;
    if (!compatibleClassGroups.has(key)) {
      compatibleClassGroups.set(key, {
        warehouseId: unit.warehouseId,
        warehouseName: unit.warehouseName,
        warehouseCode: unit.warehouseCode,
        shippingChargeType: unit.shippingChargeType,
        packagingType: unit.packagingType,
        className: unit.policy.compatibilityClass,
        packagingProfileId: unit.packagingProfileId,
        preferredProfileId: unit.preferredProfileId,
        requiresDefault: !unit.packagingProfileId && !unit.packagingType,
        units: [],
      });
    }
    compatibleClassGroups.get(key).units.push(unit);
    compatibleClassGroups.get(key).requiresDefault =
      compatibleClassGroups.get(key).requiresDefault ||
      !unit.packagingProfileId && !unit.packagingType;
  }

  const classGroups = [...compatibleClassGroups.values()].sort(
    (left, right) =>
      left.warehouseId.localeCompare(right.warehouseId) ||
      left.className.localeCompare(right.className)
  );
  for (const classGroup of classGroups) {
    if (classGroup.className === "combine") {
      groups.push({
        ...classGroup,
        mode: "combine",
        classNames: [],
      });
      continue;
    }
    const compatibleGroup = groups.find(
      (group) =>
        group.mode === "compatible_class" &&
        group.warehouseId === classGroup.warehouseId &&
        group.shippingChargeType === classGroup.shippingChargeType &&
        group.packagingType === classGroup.packagingType &&
        group.packagingProfileId === classGroup.packagingProfileId &&
        group.preferredProfileId === classGroup.preferredProfileId &&
        profiles.some(
          (profile) =>
            isProfileAvailable(profile, group.warehouseId) &&
            [...group.classNames, classGroup.className].every((className) =>
              profile.compatiblePackingClasses?.includes(className)
            )
        )
    );
    if (compatibleGroup) {
      compatibleGroup.classNames.push(classGroup.className);
      compatibleGroup.units.push(...classGroup.units);
    } else {
      groups.push({
        ...classGroup,
        mode: "compatible_class",
        packagingProfileId: classGroup.packagingProfileId,
        preferredProfileId: classGroup.preferredProfileId,
        requiresDefault: classGroup.requiresDefault,
        classNames: [classGroup.className],
      });
    }
  }
  return groups;
};

const profileExternalLimitFailure = (profile, config) => {
  if (!config) return false;
  if (profile.geometry === "flexible_bag") return false;
  const external = dimensionsOf(profile.externalDimensionsCm);
  return (
    (Number.isFinite(config.maxPackageLengthCm) &&
      external[0] > config.maxPackageLengthCm) ||
    (Number.isFinite(config.maxPackageWidthCm) &&
      external[1] > config.maxPackageWidthCm) ||
    (Number.isFinite(config.maxPackageHeightCm) &&
      external[2] > config.maxPackageHeightCm)
  );
};

const packIntoProfile = (units, profile, config, attempts) => {
  if (profile.allowSingleItemPacking === false && units.length === 1) {
    return { placements: [], reason: "SINGLE_ITEM_NOT_ALLOWED" };
  }
  if (profileExternalLimitFailure(profile, config)) {
    return { placements: [], reason: "CARRIER_DIMENSION_LIMIT" };
  }
  const candidates = [];
  for (const sequence of sortUnitSequences(units)) {
    const placements = [];
    let payloadWeightKg = 0;
    let reason = "NO_GEOMETRIC_FIT";
    for (const unit of sequence) {
      if (
        payloadWeightKg + unit.weightKg >
        Number(profile.maxPayloadWeightKg) + 1e-9
      ) {
        reason = "PROFILE_PAYLOAD_LIMIT";
        continue;
      }
      const result = findPlacement(unit, placements, profile, attempts);
      if (result.computationLimit) {
        return { placements, reason: "COMPUTATION_LIMIT" };
      }
      if (!result.placement) {
        if (profile.stackingAllowed !== true && placements.length > 0) {
          reason = "STACKING_RESTRICTION";
        }
        continue;
      }
      if (
        config &&
        Number.isFinite(config.maxPackageWeightKg) &&
        payloadWeightKg +
          unit.weightKg +
          Number(profile.emptyPackagingWeightKg) >
          config.maxPackageWeightKg + 1e-9
      ) {
        reason = "CARRIER_WEIGHT_LIMIT";
        continue;
      }
      if (result.placement.supportedBy !== null) {
        propagateStackLoad(
          placements,
          result.placement,
          result.placement.supportedBy
        );
      }
      placements.push(result.placement);
      payloadWeightKg += unit.weightKg;
    }
    if (
      profile.allowSingleItemPacking === false &&
      placements.length === 1
    ) {
      continue;
    }
    const occupied = [
      Math.max(0, ...placements.map((item) => item.x + item.lengthCm)),
      Math.max(0, ...placements.map((item) => item.y + item.widthCm)),
      Math.max(0, ...placements.map((item) => item.z + item.heightCm)),
    ];
    const flex = profile.geometry === "flexible_bag"
      ? profile.flexibleBagConstraints
      : null;
    const external = flex
      ? [
          occupied[0] +
            Number(flex.externalDimensionAllowanceCm.lengthCm),
          occupied[1] +
            Number(flex.externalDimensionAllowanceCm.widthCm),
          occupied[2] +
            Number(flex.externalDimensionAllowanceCm.heightCm),
        ]
      : dimensionsOf(profile.externalDimensionsCm);
    const externalMaximum = effectiveProfileExternalDimensions(profile);
    const girthCm =
      external[0] + 2 * (external[1] + external[2]);
    if (
      external.some((dimension, index) =>
        !Number.isFinite(dimension) ||
        dimension <= 0 ||
        dimension > externalMaximum[index] + 1e-9
      ) ||
      (flex && girthCm > Number(flex.maximumGirthCm) + 1e-9) ||
      (config &&
        ((Number.isFinite(config.maxPackageLengthCm) &&
          external[0] > config.maxPackageLengthCm + 1e-9) ||
          (Number.isFinite(config.maxPackageWidthCm) &&
            external[1] > config.maxPackageWidthCm + 1e-9) ||
          (Number.isFinite(config.maxPackageHeightCm) &&
            external[2] > config.maxPackageHeightCm + 1e-9)))
    ) {
      reason = "CARRIER_DIMENSION_LIMIT";
      continue;
    }
    const externalVolume = external.reduce((total, value) => total * value, 1);
    const occupiedVolume = placements.reduce(
      (total, placement) =>
        total +
        placement.lengthCm *
          placement.widthCm *
          placement.heightCm,
      0
    );
    candidates.push({
      placements,
      payloadWeightKg,
      reason,
      occupiedVolume,
      externalVolume,
      externalDimensionsCm: external,
      key: placements
        .map((placement) =>
          [
            placement.unit.unitKey,
            placement.rotation,
            placement.x,
            placement.y,
            placement.z,
          ].join(":")
        )
        .sort()
        .join("|"),
    });
  }
  const deduplicated = candidates.filter(
    (candidate, index, all) =>
      all.findIndex((other) => other.key === candidate.key) === index
  );
  return deduplicated.sort(
    (left, right) =>
      right.placements.length - left.placements.length ||
      left.externalVolume - right.externalVolume ||
      right.occupiedVolume - left.occupiedVolume ||
      left.payloadWeightKg - right.payloadWeightKg ||
      left.key.localeCompare(right.key)
  )[0] || { placements: [], reason: "NO_GEOMETRIC_FIT" };
};

const contentsFromPlacements = (placements) => {
  const contents = new Map();
  for (const placement of placements) {
    const unit = placement.unit;
    const key = [
      unit.orderItemIndex,
      unit.productId,
      unit.variantId || "",
      unit.sku,
      unit.weightKg,
      unit.lengthCm,
      unit.widthCm,
      unit.heightCm,
    ].join(":");
    const current = contents.get(key);
    if (current) {
      current.quantity += 1;
    } else {
      contents.set(key, {
        orderItemIndex: unit.orderItemIndex,
        productId: unit.productId,
        variantId: unit.variantId,
        sku: unit.sku,
        quantity: 1,
        unitWeightKg: unit.weightKg,
        unitLengthCm: unit.lengthCm,
        unitWidthCm: unit.widthCm,
        unitHeightCm: unit.heightCm,
      });
    }
  }
  return [...contents.values()];
};

const buildSafeDefaultPackages = (groups, config, attempts) => {
  const packages = [];
  const unpacked = [];
  const splitReasons = [];
  const packageLimit =
    Number.isInteger(config?.maxPackagesPerShipment) &&
    config.maxPackagesPerShipment > 0
      ? Math.min(MAX_PACKAGES, config.maxPackagesPerShipment)
      : MAX_PACKAGES;
  const overheadCm =
    Number.isFinite(config?.dimensionOverheadCm)
      ? Math.max(0, config.dimensionOverheadCm)
      : 0;
  const virtualProfile = {
    internalDimensionsCm: {
      lengthCm: config?.maxPackageLengthCm,
      widthCm: config?.maxPackageWidthCm,
      heightCm: config?.maxPackageHeightCm,
    },
    externalDimensionsCm: {
      lengthCm: config?.maxPackageLengthCm,
      widthCm: config?.maxPackageWidthCm,
      heightCm: config?.maxPackageHeightCm,
    },
    stackingAllowed: false,
    rotationPolicy: "any_orthogonal",
  };

  for (const group of groups) {
    let remaining = [...group.units];
    while (remaining.length > 0) {
      if (packages.length >= packageLimit) {
        unpacked.push(...remaining.map((unit) => ({
          orderItemIndex: unit.orderItemIndex,
          productId: unit.productId,
          variantId: unit.variantId,
          quantity: 1,
          reason: "PACKAGE_LIMIT",
        })));
        break;
      }
      const placements = [];
      let payloadWeightKg = 0;
      let selectedSequence = null;
      const safeCandidates = [];
      for (const sequence of sortUnitSequences(remaining)) {
        const candidatePlacements = [];
        let candidatePayloadWeightKg = 0;
        for (const unit of sequence) {
          const result = findPlacement(
            unit,
            candidatePlacements,
            virtualProfile,
            attempts
          );
          if (!result.placement) continue;
          if (
            candidatePayloadWeightKg + unit.weightKg +
            Number(config?.packagingWeightOverheadKg || 0) >
            config?.maxPackageWeightKg + 1e-9
          ) {
            continue;
          }
          if (result.placement.supportedBy !== null) {
            propagateStackLoad(
              candidatePlacements,
              result.placement,
              result.placement.supportedBy
            );
          }
          candidatePlacements.push(result.placement);
          candidatePayloadWeightKg += unit.weightKg;
        }
        if (candidatePlacements.length === 0) continue;
        const lengthCm =
          Math.max(...candidatePlacements.map((placement) =>
            placement.x + placement.lengthCm
          )) + 2 * overheadCm;
        const widthCm =
          Math.max(...candidatePlacements.map((placement) =>
            placement.y + placement.widthCm
          )) + 2 * overheadCm;
        const heightCm =
          Math.max(...candidatePlacements.map((placement) =>
            placement.z + placement.heightCm
          )) + 2 * overheadCm;
        if (
          lengthCm > config.maxPackageLengthCm ||
          widthCm > config.maxPackageWidthCm ||
          heightCm > config.maxPackageHeightCm
        ) {
          continue;
        }
        const tareKg = Number(config?.packagingWeightOverheadKg || 0);
        const actualWeightKg = candidatePayloadWeightKg + tareKg;
        const volumeCm3 = lengthCm * widthCm * heightCm;
        const volumetricWeightKg =
          volumeCm3 / config.volumetricDivisorCm3PerKg;
        const chargeableWeightKg = Math.max(actualWeightKg, volumetricWeightKg);
        safeCandidates.push({
          placements: candidatePlacements,
          payloadWeightKg: candidatePayloadWeightKg,
          lengthCm,
          widthCm,
          heightCm,
          volumeCm3,
          actualWeightKg,
          chargeableWeightKg,
        });
      }
      const selectedCandidate = safeCandidates.sort(
        (left, right) =>
          left.chargeableWeightKg - right.chargeableWeightKg ||
          left.volumeCm3 - right.volumeCm3 ||
          left.lengthCm - right.lengthCm ||
          left.widthCm - right.widthCm ||
          left.heightCm - right.heightCm ||
          left.placements
            .map((placement) => placement.unit.unitKey)
            .sort()
            .join("|")
            .localeCompare(
              right.placements
                .map((placement) => placement.unit.unitKey)
                .sort()
                .join("|")
            )
      )[0];
      if (selectedCandidate) {
        selectedSequence = selectedCandidate.placements;
        payloadWeightKg = selectedCandidate.payloadWeightKg;
      }
      if (selectedSequence) {
        placements.push(...selectedSequence);
      }
      if (placements.length === 0) {
        const unit = remaining[0];
        unpacked.push({
          orderItemIndex: unit.orderItemIndex,
          productId: unit.productId,
          variantId: unit.variantId,
          quantity: 1,
          reason: "NO_SAFE_DEFAULT_PACKING_FIT",
        });
        remaining = remaining.slice(1);
        continue;
      }

      const placedKeys = new Set(
        placements.map((placement) => placement.unit.unitKey)
      );
      const lengthCm =
        Math.max(...placements.map((placement) =>
          placement.x + placement.lengthCm
        )) + 2 * overheadCm;
      const widthCm =
        Math.max(...placements.map((placement) =>
          placement.y + placement.widthCm
        )) + 2 * overheadCm;
      const heightCm =
        Math.max(...placements.map((placement) =>
          placement.z + placement.heightCm
        )) + 2 * overheadCm;
      if (
        lengthCm > config.maxPackageLengthCm ||
        widthCm > config.maxPackageWidthCm ||
        heightCm > config.maxPackageHeightCm
      ) {
        unpacked.push(...placements.map((placement) => ({
          orderItemIndex: placement.unit.orderItemIndex,
          productId: placement.unit.productId,
          variantId: placement.unit.variantId,
          quantity: 1,
          reason: "CARRIER_DIMENSION_LIMIT",
        })));
        break;
      }
      const tareKg = Number(config?.packagingWeightOverheadKg || 0);
      const actualWeightKg = payloadWeightKg + tareKg;
      const volumeCm3 = lengthCm * widthCm * heightCm;
      const volumetricWeightKg =
        volumeCm3 / config.volumetricDivisorCm3PerKg;
      packages.push({
        packageNumber: packages.length + 1,
        warehouseId: group.warehouseId,
        warehouseName: group.warehouseName,
        warehouseCode: group.warehouseCode,
        shippingChargeType: group.shippingChargeType,
        packagingProfileSnapshot: null,
        contents: contentsFromPlacements(placements),
        placements: placements.map((placement) => ({
          placementId: `package-${packages.length + 1}:unit-${placement.unit.unitKey}`,
          packageId: `package-${packages.length + 1}`,
          orderItemIndex: placement.unit.orderItemIndex,
          productId: placement.unit.productId,
          variantId: placement.unit.variantId,
          productName: placement.unit.productName,
          sku: placement.unit.sku,
          originalDimensionsCm: {
            lengthCm: placement.unit.lengthCm,
            widthCm: placement.unit.widthCm,
            heightCm: placement.unit.heightCm,
          },
          orientedDimensionsCm: {
            lengthCm: placement.lengthCm,
            widthCm: placement.widthCm,
            heightCm: placement.heightCm,
          },
          xCm: placement.x,
          yCm: placement.y,
          zCm: placement.z,
          lengthCm: placement.lengthCm,
          widthCm: placement.widthCm,
          heightCm: placement.heightCm,
          rotation: placement.rotation,
          orientation: placement.rotation,
          weightKg: placement.unit.weightKg,
        })),
        internalDimensionsCm: {
          lengthCm: lengthCm - 2 * overheadCm,
          widthCm: widthCm - 2 * overheadCm,
          heightCm: heightCm - 2 * overheadCm,
        },
        occupiedProductVolumeCm3: placements.reduce(
          (total, placement) =>
            total +
            placement.lengthCm *
              placement.widthCm *
              placement.heightCm,
          0
        ),
        spaceUtilizationPercent:
          Math.max(0,
            (placements.reduce(
              (total, placement) =>
                total +
                placement.lengthCm *
                  placement.widthCm *
                  placement.heightCm,
              0
            ) / volumeCm3) * 100
          ),
        packingStrategy: "safe_default_3d",
        productPayloadWeightKg: payloadWeightKg,
        packagingTareWeightKg: tareKg,
        actualWeightKg,
        volumetricWeightKg,
        chargeableWeightKg: Math.max(actualWeightKg, volumetricWeightKg),
        lengthCm,
        widthCm,
        heightCm,
        volumeCm3,
      });
      if (placements.length < remaining.length) {
        splitReasons.push({
          warehouseId: group.warehouseId,
          reason: "SAFE_DEFAULT_PACKAGE_LIMIT",
        });
      }
      remaining = remaining.filter(
        (unit) => !placedKeys.has(unit.unitKey)
      );
    }
  }
  return { packages, unpacked, splitReasons };
};

const packageSnapshot = (profile) => {
  const [internalLengthCm, internalWidthCm, internalHeightCm] =
    effectiveProfileInternalDimensions(profile);
  const [externalLengthCm, externalWidthCm, externalHeightCm] =
    effectiveProfileExternalDimensions(profile);
  return {
    profileId: String(profile._id || profile.id || ""),
    code: profile.code,
    name: profile.name,
    type: profile.type,
    geometry: profile.geometry || "rigid",
    nominalSizePresetKey: profile.nominalSizePresetKey || null,
    nominalDimensionsCm: profile.nominalDimensionsCm || null,
    flexibleBagConstraints: profile.flexibleBagConstraints || null,
    revision: Number(profile.revision),
    internalDimensionsCm: {
      lengthCm: internalLengthCm,
      widthCm: internalWidthCm,
      heightCm: internalHeightCm,
    },
    externalDimensionsCm: {
      lengthCm: externalLengthCm,
      widthCm: externalWidthCm,
      heightCm: externalHeightCm,
    },
    emptyPackagingWeightKg: Number(profile.emptyPackagingWeightKg),
    maxPayloadWeightKg: Number(profile.maxPayloadWeightKg),
  };
};

const buildConsolidatedPackagePlan = ({
  allocations,
  profiles,
  preferredProfileId = null,
  config = null,
  configurationBlockers = [],
  maxExpandedUnits = MAX_EXPANDED_UNITS,
  maxPlacementAttempts = MAX_PLACEMENT_ATTEMPTS,
}) => {
  const blockers = [...configurationBlockers];
  const unpacked = [];
  const splitReasons = [];
  const units = [];
  if (!Array.isArray(allocations) || !Array.isArray(profiles)) {
    return {
      ready: false,
      packingMethod: "conservative_3d_first_fit_v1",
      packages: [],
      unpacked: [],
      splitReasons: [],
      blockers: [
        {
          code: "INPUT_INVALID",
          message: "Packing allocations and profiles must be arrays.",
        },
      ],
      placementAttempts: 0,
      globallyOptimal: false,
    };
  }

  let totalQuantity = 0;
  for (const allocation of allocations) {
    const quantity = Number(allocation?.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      addBlocker(
        blockers,
        "ALLOCATION_QUANTITY_INVALID",
        "Every allocation must have a positive whole-number quantity."
      );
      return {
        ready: false,
        packingMethod: "conservative_3d_first_fit_v1",
        packages: [],
        unpacked: [],
        splitReasons: [],
        blockers,
        placementAttempts: 0,
        globallyOptimal: false,
      };
    }
    totalQuantity += quantity;
    if (totalQuantity > maxExpandedUnits) {
      addBlocker(
        blockers,
        "EXPANSION_LIMIT",
        `Preview quantity exceeds the ${maxExpandedUnits}-unit computation limit.`
      );
      return {
        ready: false,
        packingMethod: "conservative_3d_first_fit_v1",
        packages: [],
        unpacked: allocations.map((item, allocationIndex) => ({
          allocationIndex,
          quantity: Number(item.quantity) || 0,
          reason: "EXPANSION_LIMIT",
        })),
        splitReasons: [],
        blockers,
        placementAttempts: 0,
        globallyOptimal: false,
      };
    }
  }

  allocations.forEach((allocation, allocationIndex) => {
    const quantity = Number(allocation.quantity);
    const resolved = resolveAllocationInput(allocation, profiles);
    const measurements = resolved.measurements;
    if (!allocation.warehouseId) {
      addBlocker(
        blockers,
        "WAREHOUSE_REQUIRED",
        "Each sellable-unit allocation must resolve to a warehouse before packing."
      );
      unpacked.push({
        allocationIndex,
        quantity,
        reason: "WAREHOUSE_REQUIRED",
      });
      return;
    }
    const measurementIsValid =
      Number.isFinite(measurements.weightKg) &&
      measurements.weightKg > 0 &&
      isValidDimensions([
        measurements.lengthCm,
        measurements.widthCm,
        measurements.heightCm,
      ]);
    if (!measurementIsValid) {
      addBlocker(
        blockers,
        "MEASUREMENTS_INVALID",
        "Every sellable unit requires positive weight and dimensions."
      );
      unpacked.push({
        allocationIndex,
        quantity,
        reason: "MEASUREMENTS_INVALID",
      });
      return;
    }
    if (!resolved.measurementVerified) {
      addBlocker(
        blockers,
        "MEASUREMENTS_UNVERIFIED",
        "Unverified or stale sellable-unit measurements cannot be packed."
      );
      unpacked.push({
        allocationIndex,
        quantity,
        reason: "MEASUREMENTS_UNVERIFIED",
      });
      return;
    }
    const policy = resolved.policy;
    if (
      !policy ||
      !["combine", "separate", "compatible_class"].includes(
        policy.consolidationMode
      )
    ) {
      addBlocker(
        blockers,
        "PACKING_POLICY_INVALID",
        "A valid packing policy is required."
      );
      unpacked.push({
        allocationIndex,
        quantity,
        reason: "PACKING_POLICY_INVALID",
      });
      return;
    }
    if (
      policy.consolidationMode === "compatible_class" ||
      policy.compatibilityClass
    ) {
      if (
        !resolved.packingPolicyVerified ||
        typeof policy.compatibilityClass !== "string" ||
        !policy.compatibilityClass.trim()
      ) {
        addBlocker(
          blockers,
          "PACKING_POLICY_UNVERIFIED",
          "Compatible-class rules and their measurement basis must be verified."
        );
        unpacked.push({
          allocationIndex,
          quantity,
          reason: "PACKING_POLICY_UNVERIFIED",
        });
        return;
      }
    }
    if (
      policy.stackingAllowed === true &&
      (!resolved.packingPolicyVerified ||
        !Number.isFinite(Number(policy.maxStackLoadKg)) ||
        Number(policy.maxStackLoadKg) <= 0)
    ) {
      addBlocker(
        blockers,
        "STACKING_POLICY_UNVERIFIED",
        "Stacking requires verified rules and a positive maximum supported load."
      );
      unpacked.push({
        allocationIndex,
        quantity,
        reason: "STACKING_POLICY_UNVERIFIED",
      });
      return;
    }

    for (let unitIndex = 0; unitIndex < quantity; unitIndex += 1) {
      units.push({
        unitKey: `${allocationIndex}:${unitIndex}`,
        orderItemIndex: Number.isInteger(allocation.orderItemIndex)
          ? allocation.orderItemIndex
          : allocationIndex,
        productId: String(allocation.productId || `synthetic-${allocationIndex}`),
        variantId: allocation.variantId
          ? String(allocation.variantId)
          : null,
        sku: String(allocation.sku || ""),
        productName: String(
          allocation.productName ||
          allocation.product?.title ||
          allocation.name ||
          ""
        ),
        warehouseId: String(allocation.warehouseId || ""),
        warehouseName: allocation.warehouseName || "",
        warehouseCode: allocation.warehouseCode || "",
        shippingChargeType:
          allocation.product?.shippingChargeType === "charge"
            ? "charge"
            : "free",
        shippingClass: normalizeShippingClass(
          allocation.product?.shippingClass
        ),
        packagingType: resolved.packagingType,
        weightKg: measurements.weightKg,
        lengthCm: measurements.lengthCm,
        widthCm: measurements.widthCm,
        heightCm: measurements.heightCm,
        volumeCm3:
          measurements.lengthCm *
          measurements.widthCm *
          measurements.heightCm,
        policy: {
          ...policy,
          compatibilityClass: policy.compatibilityClass
            ? String(policy.compatibilityClass).trim().toLowerCase()
            : null,
          maxStackLoadKg: Number(policy.maxStackLoadKg),
        },
        packagingProfileId: resolved.packagingProfileId,
        preferredProfileId: allocation.preferredProfileId
          ? String(allocation.preferredProfileId)
          : preferredProfileId
            ? String(preferredProfileId)
            : null,
        stackingAllowed: policy.stackingAllowed === true,
        maxStackLoadKg: Number(policy.maxStackLoadKg),
      });
    }
  });

  const groups = buildUnitGroups(units, profiles);

  const attempts = { count: 0, limit: maxPlacementAttempts };
  const packages = [];
  const packageLimit =
    Number.isInteger(config?.maxPackagesPerShipment) &&
    config.maxPackagesPerShipment > 0
      ? Math.min(MAX_PACKAGES, config.maxPackagesPerShipment)
      : MAX_PACKAGES;
  const availableProfiles = profiles.filter(
    (profile) => profile && profile.isActive === true && isProfileVerified(profile)
  );
  for (const group of groups) {
    let remaining = [...group.units];
    if (
      group.requiresDefault &&
      !availableProfiles.some(
        (profile) =>
          profile.isDefault === true &&
          isProfileAvailable(profile, group.warehouseId)
      )
    ) {
      addBlocker(
        blockers,
        "GLOBAL_DEFAULT_PROFILE_REQUIRED",
        "A compatible, active, verified global default packaging profile is required for products inheriting packaging settings."
      );
      unpacked.push(
        ...remaining.map((unit) => ({
          orderItemIndex: unit.orderItemIndex,
          productId: unit.productId,
          variantId: unit.variantId,
          quantity: 1,
          reason: "GLOBAL_DEFAULT_PROFILE_REQUIRED",
        }))
      );
      continue;
    }
    const profilesForGroup = availableProfiles
      .filter((profile) => canUseProfile(profile, group))
      .sort(
        (left, right) =>
          effectiveProfileExternalDimensions(left).reduce((a, b) => a * b, 1) -
            effectiveProfileExternalDimensions(right).reduce(
              (a, b) => a * b,
              1
            ) ||
          String(left.code).localeCompare(String(right.code))
      );
    if (profilesForGroup.length === 0) {
      const hasUnverifiedProfile = profiles.some(
        (profile) =>
          profileWarehouseIds(profile).includes(group.warehouseId) &&
          profile.isActive === true &&
          !isProfileVerified(profile)
      );
      const code = hasUnverifiedProfile
        ? "PACKAGING_PROFILE_UNVERIFIED_OR_INCOMPATIBLE"
        : "NO_COMPATIBLE_PACKAGING_PROFILE";
      addBlocker(
        blockers,
        code,
        "No active, verified packaging profile is available for this warehouse and packing policy."
      );
      unpacked.push(
        ...remaining.map((unit) => ({
          orderItemIndex: unit.orderItemIndex,
          productId: unit.productId,
          variantId: unit.variantId,
          quantity: 1,
          reason: code,
        }))
      );
      continue;
    }
    while (remaining.length > 0) {
      if (packages.length >= packageLimit) {
        addBlocker(
          blockers,
          "PACKAGE_LIMIT",
          `The preview exceeded the ${packageLimit}-package shipment or computation limit.`
        );
        unpacked.push(
          ...remaining.map((unit) => ({
            orderItemIndex: unit.orderItemIndex,
            productId: unit.productId,
            variantId: unit.variantId,
            quantity: 1,
            reason: "PACKAGE_LIMIT",
          }))
        );
        break;
      }
      const candidates = profilesForGroup.map((profile) => ({
        profile,
        ...packIntoProfile(remaining, profile, config, attempts),
      }));
      if (candidates.some((candidate) => candidate.reason === "COMPUTATION_LIMIT")) {
        addBlocker(
          blockers,
          "COMPUTATION_LIMIT",
          `The preview exceeded the ${maxPlacementAttempts}-placement computation limit.`
        );
        unpacked.push(
          ...remaining.map((unit) => ({
            orderItemIndex: unit.orderItemIndex,
            productId: unit.productId,
            variantId: unit.variantId,
            quantity: 1,
            reason: "COMPUTATION_LIMIT",
          }))
        );
        break;
      }
      const best = candidates
        .filter((candidate) => candidate.placements.length > 0)
        .sort(
          (left, right) =>
            right.placements.length - left.placements.length ||
            (() => {
              const leftPayload = left.placements.reduce(
                (total, placement) => total + placement.unit.weightKg,
                0
              );
              const rightPayload = right.placements.reduce(
                (total, placement) => total + placement.unit.weightKg,
                0
              );
              const leftExternal = left.externalDimensionsCm;
              const rightExternal = right.externalDimensionsCm;
              const leftVolume = leftExternal.reduce((total, value) => total * value, 1);
              const rightVolume = rightExternal.reduce((total, value) => total * value, 1);
              const divisor =
                Number.isFinite(config?.volumetricDivisorCm3PerKg) &&
                config.volumetricDivisorCm3PerKg > 0
                  ? config.volumetricDivisorCm3PerKg
                  : 5000;
              const leftChargeable = Math.max(
                leftPayload + Number(left.profile.emptyPackagingWeightKg),
                leftVolume / divisor
              );
              const rightChargeable = Math.max(
                rightPayload + Number(right.profile.emptyPackagingWeightKg),
                rightVolume / divisor
              );
              return leftChargeable - rightChargeable;
            })() ||
            effectiveProfileExternalDimensions(left.profile).reduce(
              (a, b) => a * b,
              1
            ) -
              effectiveProfileExternalDimensions(right.profile).reduce(
                (a, b) => a * b,
                1
              ) ||
            String(left.profile.code).localeCompare(
              String(right.profile.code)
            )
        )[0];
      if (!best) {
        const reason =
          candidates.find((candidate) => candidate.reason)?.reason ||
          "NO_GEOMETRIC_FIT";
        addBlocker(
          blockers,
          reason,
          reason === "CARRIER_DIMENSION_LIMIT"
            ? "No verified profile satisfies the configured carrier dimension limits."
            : reason === "CARRIER_WEIGHT_LIMIT"
              ? "The package gross weight exceeds the configured carrier weight limit."
                : reason === "SINGLE_ITEM_NOT_ALLOWED"
                  ? "This verified profile is not permitted for a single sellable unit."
              : reason === "PROFILE_PAYLOAD_LIMIT"
                ? "The remaining sellable units exceed the profile payload limit."
                : "A sellable unit cannot be placed without violating profile or stacking rules."
        );
        unpacked.push(
          ...remaining.map((unit) => ({
            orderItemIndex: unit.orderItemIndex,
            productId: unit.productId,
            variantId: unit.variantId,
            quantity: 1,
            reason,
          }))
        );
        break;
      }

      const placedKeys = new Set(
        best.placements.map((placement) => placement.unit.unitKey)
      );
      const payloadWeightKg = best.placements.reduce(
        (total, placement) => total + placement.unit.weightKg,
        0
      );
      const actualWeightKg =
        payloadWeightKg + Number(best.profile.emptyPackagingWeightKg);
      const external = best.externalDimensionsCm;
      const internal = effectiveProfileInternalDimensions(best.profile);
      const volumeCm3 = external.reduce((total, dimension) => total * dimension, 1);
      const volumetricWeightKg =
        Number.isFinite(config?.volumetricDivisorCm3PerKg) &&
        config.volumetricDivisorCm3PerKg > 0
          ? volumeCm3 / config.volumetricDivisorCm3PerKg
          : null;
      packages.push({
        packageNumber: packages.length + 1,
        warehouseId: group.warehouseId,
        warehouseName: group.warehouseName,
        warehouseCode: group.warehouseCode,
        shippingChargeType: group.shippingChargeType,
        packagingProfileSnapshot: packageSnapshot(best.profile),
        contents: contentsFromPlacements(best.placements),
        placements: best.placements.map((placement) => ({
          placementId: `package-${packages.length + 1}:unit-${placement.unit.unitKey}`,
          packageId: `package-${packages.length + 1}`,
          orderItemIndex: placement.unit.orderItemIndex,
          productId: placement.unit.productId,
          variantId: placement.unit.variantId,
          productName: placement.unit.productName,
          sku: placement.unit.sku,
          originalDimensionsCm: {
            lengthCm: placement.unit.lengthCm,
            widthCm: placement.unit.widthCm,
            heightCm: placement.unit.heightCm,
          },
          orientedDimensionsCm: {
            lengthCm: placement.lengthCm,
            widthCm: placement.widthCm,
            heightCm: placement.heightCm,
          },
          xCm: placement.x,
          yCm: placement.y,
          zCm: placement.z,
          lengthCm: placement.lengthCm,
          widthCm: placement.widthCm,
          heightCm: placement.heightCm,
          rotation: placement.rotation,
          orientation: placement.rotation,
          weightKg: placement.unit.weightKg,
        })),
        internalDimensionsCm: {
          lengthCm: internal[0],
          widthCm: internal[1],
          heightCm: internal[2],
        },
        occupiedProductVolumeCm3: best.placements.reduce(
          (total, placement) =>
            total +
            placement.lengthCm *
              placement.widthCm *
              placement.heightCm,
          0
        ),
        spaceUtilizationPercent:
          (best.placements.reduce(
            (total, placement) =>
              total +
              placement.lengthCm *
                placement.widthCm *
                placement.heightCm,
            0
          ) / volumeCm3) * 100,
        packingStrategy:
          best.profile.geometry === "flexible_bag"
            ? "verified_flexible_bag_envelope"
            : "verified_profile_3d",
        productPayloadWeightKg: payloadWeightKg,
        packagingTareWeightKg: Number(best.profile.emptyPackagingWeightKg),
        actualWeightKg,
        volumetricWeightKg,
        chargeableWeightKg:
          volumetricWeightKg === null
            ? null
            : Math.max(actualWeightKg, volumetricWeightKg),
        lengthCm: external[0],
        widthCm: external[1],
        heightCm: external[2],
        volumeCm3,
      });
      const nextRemaining = remaining.filter(
        (unit) => !placedKeys.has(unit.unitKey)
      );
      if (nextRemaining.length > 0) {
        splitReasons.push({
          warehouseId: group.warehouseId,
          packingClass: group.classNames.join(","),
          reason: best.reason || "PACKAGE_CAPACITY_OR_GEOMETRY",
          remainingUnits: nextRemaining.length,
        });
      }
      remaining = nextRemaining;
    }
  }

  if (
    Number.isFinite(config?.maxPackagesPerShipment) &&
    packages.length > config.maxPackagesPerShipment
  ) {
    addBlocker(
      blockers,
      "MAX_PACKAGES_PER_SHIPMENT",
      "The consolidated plan exceeds the configured maximum packages per shipment."
    );
  }
  if (
    !Number.isFinite(config?.volumetricDivisorCm3PerKg) ||
    config.volumetricDivisorCm3PerKg <= 0
  ) {
    addBlocker(
      blockers,
      "VOLUMETRIC_DIVISOR_MISSING",
      "Volumetric and chargeable weights are unavailable until the volumetric divisor is configured."
    );
  }
  const packagedQuantity = packages.reduce(
    (total, packageItem) =>
      total +
      packageItem.contents.reduce(
        (contentsTotal, content) => contentsTotal + content.quantity,
        0
      ),
    0
  );
  const unpackedQuantity = unpacked.reduce(
    (total, item) => total + item.quantity,
    0
  );
  if (packagedQuantity + unpackedQuantity !== totalQuantity) {
    addBlocker(
      blockers,
      "QUANTITY_RECONCILIATION_FAILED",
      "Packed and unpacked quantities do not reconcile to the requested quantities."
    );
  }

  return {
    ready:
      blockers.length === 0 &&
      unpacked.length === 0 &&
      packagedQuantity === totalQuantity,
    packingMethod: "conservative_3d_first_fit_v1",
    packingNote:
      "Bounded deterministic placement heuristic; it is not globally optimal and does not apply compression.",
    packages,
    unpacked,
    splitReasons,
    blockers,
    placementAttempts: attempts.count,
    globallyOptimal: false,
  };
};

module.exports = {
  MAX_EXPANDED_UNITS,
  MAX_PACKAGES,
  MAX_PLACEMENT_ATTEMPTS,
  buildConsolidatedPackagePlan,
  getAllowedOrientations,
};
