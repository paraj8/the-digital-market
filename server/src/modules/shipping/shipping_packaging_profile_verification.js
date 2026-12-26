const crypto = require("node:crypto");

const profileConfiguration = (profile) => ({
  type: profile.type,
  ...(profile.nominalSizePresetKey
    ? { nominalSizePresetKey: profile.nominalSizePresetKey }
    : {}),
  ...(profile.nominalDimensionsCm
    ? {
        nominalDimensionsCm: {
        lengthCm: Number(profile.nominalDimensionsCm.lengthCm),
        widthCm: Number(profile.nominalDimensionsCm.widthCm),
        },
      }
    : {}),
  ...(profile.geometry === "flexible_bag"
    ? {
        geometry: "flexible_bag",
        flexibleBagConstraints: {
          usableOpeningWidthCm: Number(
            profile.flexibleBagConstraints.usableOpeningWidthCm
          ),
          usableBagLengthCm: Number(
            profile.flexibleBagConstraints.usableBagLengthCm
          ),
          sealingAllowanceCm: Number(
            profile.flexibleBagConstraints.sealingAllowanceCm
          ),
          maximumFillThicknessCm: Number(
            profile.flexibleBagConstraints.maximumFillThicknessCm
          ),
          maximumGirthCm: Number(
            profile.flexibleBagConstraints.maximumGirthCm
          ),
          externalDimensionAllowanceCm: {
            lengthCm: Number(
              profile.flexibleBagConstraints.externalDimensionAllowanceCm.lengthCm
            ),
            widthCm: Number(
              profile.flexibleBagConstraints.externalDimensionAllowanceCm.widthCm
            ),
            heightCm: Number(
              profile.flexibleBagConstraints.externalDimensionAllowanceCm.heightCm
            ),
          },
        },
      }
    : {}),
  internalDimensionsCm: {
    lengthCm: Number(profile.internalDimensionsCm.lengthCm),
    widthCm: Number(profile.internalDimensionsCm.widthCm),
    heightCm: Number(profile.internalDimensionsCm.heightCm),
  },
  externalDimensionsCm: {
    lengthCm: Number(profile.externalDimensionsCm.lengthCm),
    widthCm: Number(profile.externalDimensionsCm.widthCm),
    heightCm: Number(profile.externalDimensionsCm.heightCm),
  },
  emptyPackagingWeightKg: Number(profile.emptyPackagingWeightKg),
  maxPayloadWeightKg: Number(profile.maxPayloadWeightKg),
  warehouseIds: (profile.warehouseIds || []).map(String).sort(),
  compatiblePackingClasses: [
    ...(profile.compatiblePackingClasses || []),
  ].sort(),
  allowSingleItemPacking: profile.allowSingleItemPacking !== false,
  rotationPolicy: profile.rotationPolicy,
  stackingAllowed: profile.stackingAllowed === true,
});

const buildPackagingProfileFingerprint = (profile) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify(profileConfiguration(profile)))
    .digest("hex");

const isPositiveFinite = (value) =>
  Number.isFinite(Number(value)) && Number(value) > 0;

const isDimensionsComplete = (dimensions) =>
  dimensions &&
  ["lengthCm", "widthCm", "heightCm"].every((key) =>
    isPositiveFinite(dimensions[key])
  );

const isPackagingProfileComplete = (profile) => {
  if (
    !profile ||
    !isPositiveFinite(profile.emptyPackagingWeightKg) ||
    !isPositiveFinite(profile.maxPayloadWeightKg) ||
    !Array.isArray(profile.warehouseIds) ||
    profile.warehouseIds.length === 0 ||
    !Array.isArray(profile.compatiblePackingClasses) ||
    typeof profile.allowSingleItemPacking !== "boolean" ||
    !["fixed", "base", "any_orthogonal"].includes(profile.rotationPolicy) ||
    typeof profile.stackingAllowed !== "boolean"
  ) {
    return false;
  }
  if (profile.geometry === "flexible_bag") {
    const constraints = profile.flexibleBagConstraints;
    const allowances = constraints?.externalDimensionAllowanceCm;
    const nominal = profile.nominalDimensionsCm;
    return (
      profile.type === "courier_bag" &&
      (!nominal ||
        (isPositiveFinite(nominal.lengthCm) &&
          isPositiveFinite(nominal.widthCm))) &&
      isPositiveFinite(constraints?.usableOpeningWidthCm) &&
      isPositiveFinite(constraints?.usableBagLengthCm) &&
      constraints?.sealingAllowanceCm !== null &&
      constraints?.sealingAllowanceCm !== undefined &&
      Number.isFinite(Number(constraints.sealingAllowanceCm)) &&
      Number(constraints.sealingAllowanceCm) >= 0 &&
      isPositiveFinite(constraints?.maximumFillThicknessCm) &&
      isPositiveFinite(constraints?.maximumGirthCm) &&
      allowances &&
      ["lengthCm", "widthCm", "heightCm"].every(
        (key) =>
          allowances[key] !== null &&
          allowances[key] !== undefined &&
          Number.isFinite(Number(allowances[key])) &&
          Number(allowances[key]) >= 0
      )
    );
  }
  const internal = profile.internalDimensionsCm;
  const external = profile.externalDimensionsCm;
  return (
    profile.geometry === "rigid" &&
    isDimensionsComplete(internal) &&
    isDimensionsComplete(external) &&
    ["lengthCm", "widthCm", "heightCm"].every(
      (key) => Number(internal[key]) <= Number(external[key])
    )
  );
};

const isPackagingProfileVerified = (profile) =>
  isPackagingProfileComplete(profile) &&
  Number.isInteger(Number(profile?.verifiedRevision)) &&
  Number(profile.verifiedRevision) === Number(profile.revision) &&
  profile.verificationFingerprint ===
    buildPackagingProfileFingerprint(profile);

module.exports = {
  buildPackagingProfileFingerprint,
  isPackagingProfileComplete,
  isPackagingProfileVerified,
};
