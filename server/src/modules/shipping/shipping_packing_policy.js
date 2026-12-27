const crypto = require("node:crypto");
const { classes: PACKING_CLASSES } = require("../../../../shared/packing_classes.json");
const PACKING_CLASS_VALUES = new Set(
  PACKING_CLASSES.map((packingClass) => packingClass.value)
);

const ROTATION_POLICIES = ["fixed", "base", "any_orthogonal"];

const normalizeCompatibilityClass = (value) => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") {
    throw new Error("Packing compatibility class must be text.");
  }
  const normalized = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(normalized)) {
    throw new Error(
      "Packing compatibility class must be 1-64 letters, numbers, hyphens, or underscores."
    );
  }
  return normalized;
};

const normalizeShippingClass = (value) => {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return PACKING_CLASS_VALUES.has(normalized) ? normalized : null;
};

const normalizePackingPolicy = (
  value,
  {
    previous = null,
    measurements,
    verifiedBy = null,
    verify = false,
    measurementBasisConfirmed = false,
  } = {}
) => {
  let input = value;
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch {
      throw new Error("Invalid packing policy data.");
    }
  }
  if (input === undefined || input === null) input = previous || {};
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Invalid packing policy data.");
  }

  let consolidationMode =
    input.consolidationMode ??
    previous?.consolidationMode ??
    "combine";
  if (input.requiresSeparatePackaging === true) {
    consolidationMode = "separate";
  } else if (
    input.combineWithOthers === true &&
    consolidationMode === "separate"
  ) {
    consolidationMode = "combine";
  }
  if (!["combine", "separate", "compatible_class"].includes(consolidationMode)) {
    throw new Error("Invalid packing consolidation mode.");
  }
  const compatibilityClass = normalizeCompatibilityClass(
    Object.prototype.hasOwnProperty.call(input, "compatibilityClass")
      ? input.compatibilityClass
      : previous?.compatibilityClass
  );
  if (consolidationMode === "compatible_class" && !compatibilityClass) {
    throw new Error(
      "Compatible-class consolidation requires an explicit compatibility class."
    );
  }

  const rotationPolicy =
    input.rotationPolicy ?? previous?.rotationPolicy ?? "fixed";
  if (!ROTATION_POLICIES.includes(rotationPolicy)) {
    throw new Error("Invalid packing rotation policy.");
  }

  const stackingAllowed =
    input.stackingAllowed ?? previous?.stackingAllowed ?? false;
  if (typeof stackingAllowed !== "boolean") {
    throw new Error("Packing stacking permission must be a boolean.");
  }

  let maxStackLoadKg =
    input.maxStackLoadGrams !== undefined
      ? Number(input.maxStackLoadGrams) / 1000
      : input.maxStackLoadKg !== undefined
        ? Number(input.maxStackLoadKg)
        : Number(previous?.maxStackLoadKg || 0);
  if (!stackingAllowed) {
    maxStackLoadKg = null;
  } else if (!Number.isFinite(maxStackLoadKg) || maxStackLoadKg <= 0) {
    throw new Error(
      "Stacking permission requires a positive verified maximum stack load."
    );
  }

  if (
    input.measurementBasisConfirmed !== undefined &&
    typeof input.measurementBasisConfirmed !== "boolean"
  ) {
    throw new Error("Packing measurement confirmation must be a boolean.");
  }
  const basisWasConfirmed =
    measurementBasisConfirmed === true ||
    input.measurementBasisConfirmed === true;
  const measurementBasis =
    basisWasConfirmed
      ? "sellable_unit_excluding_outer_packaging"
      : input.measurementBasisConfirmed === false
        ? null
        : input.measurementBasis ??
          previous?.measurementBasis ??
          null;
  if (
    measurementBasis !== null &&
    measurementBasis !== "sellable_unit_excluding_outer_packaging"
  ) {
    throw new Error("Invalid packing measurement basis.");
  }

  const policy = {
    consolidationMode,
    combineWithOthers:
      consolidationMode !== "separate",
    requiresSeparatePackaging:
      consolidationMode === "separate",
    compatibilityClass,
    rotationPolicy,
    stackingAllowed,
    maxStackLoadKg,
    measurementBasis,
  };
  const fingerprint = buildPackingPolicyFingerprint({
    policy,
    measurements,
  });
  const previousVerification = previous?.verification;
  let verification;
  if (
    previousVerification?.status === "verified" &&
    previousVerification.fingerprint === fingerprint
  ) {
    verification = previousVerification;
  }
  if (verify === true || input.verifyPackingRules === true) {
    if (!verifiedBy) {
      throw new Error("An administrator is required to verify packing rules.");
    }
    if (!measurementsAreValid(measurements)) {
      throw new Error(
        "Valid shipping measurements are required to verify packing rules."
      );
    }
    if (
      consolidationMode === "compatible_class" &&
      measurementBasis !== "sellable_unit_excluding_outer_packaging"
    ) {
      throw new Error(
        "Confirm that measurements describe one complete sellable unit, excluding courier packaging."
      );
    }
    verification = {
      status: "verified",
      fingerprint,
      verifiedAt: new Date(),
      verifiedBy,
    };
  }
  return {
    ...policy,
    ...(verification ? { verification } : {}),
  };
};

const measurementsAreValid = (measurements) =>
  measurements &&
  ["weight", "length", "width", "height"].every(
    (key) =>
      Number.isFinite(Number(measurements[key])) &&
      Number(measurements[key]) > 0
  );

const buildPackingPolicyFingerprint = ({ policy, measurements }) => {
  const input = {
    policy: {
      consolidationMode: policy?.consolidationMode ?? "combine",
      combineWithOthers: policy?.combineWithOthers !== false &&
        policy?.consolidationMode !== "separate",
      requiresSeparatePackaging:
        policy?.requiresSeparatePackaging === true ||
        policy?.consolidationMode === "separate",
      compatibilityClass: policy?.compatibilityClass ?? null,
      rotationPolicy: policy?.rotationPolicy ?? "fixed",
      stackingAllowed: policy?.stackingAllowed === true,
      maxStackLoadKg:
        policy?.stackingAllowed === true
          ? Number(policy.maxStackLoadKg)
          : null,
      measurementBasis: policy?.measurementBasis ?? null,
    },
    measurements: {
      weight: Number(measurements?.weight),
      length: Number(measurements?.length),
      width: Number(measurements?.width),
      height: Number(measurements?.height),
      weightUnit: "kg",
      dimensionUnit: "cm",
    },
  };
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
};

const isPackingPolicyVerified = (policy, measurements) =>
  policy?.verification?.status === "verified" &&
  policy.verification.fingerprint ===
    buildPackingPolicyFingerprint({ policy, measurements });

const getEffectivePackingPolicy = (product, variant = null) => {
  const policy =
    variant?.packingPolicyOverride === true && variant.packingPolicy
      ? variant.packingPolicy
      : product?.packingPolicy;
  if (policy?.consolidationMode === "separate" &&
      policy.requiresSeparatePackaging !== true &&
      !policy.compatibilityClass) {
    return {
      ...policy,
      consolidationMode: "combine",
      combineWithOthers: true,
      requiresSeparatePackaging: false,
    };
  }
  return policy || {
        consolidationMode: "combine",
        combineWithOthers: true,
        requiresSeparatePackaging: false,
        compatibilityClass: null,
        rotationPolicy: "fixed",
        stackingAllowed: false,
        maxStackLoadKg: null,
      };
};

module.exports = {
  PACKING_CLASSES,
  normalizeShippingClass,
  ROTATION_POLICIES,
  buildPackingPolicyFingerprint,
  getEffectivePackingPolicy,
  isPackingPolicyVerified,
  normalizeCompatibilityClass,
  normalizePackingPolicy,
};
