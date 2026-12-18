const crypto = require("node:crypto");

const isPositiveMeasurement = (value) =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

const hasValidShippingMeasurements = (measurements) =>
  isPositiveMeasurement(measurements?.weight) &&
  isPositiveMeasurement(measurements?.length) &&
  isPositiveMeasurement(measurements?.width) &&
  isPositiveMeasurement(measurements?.height);

const buildVerificationFingerprint = ({
  productId,
  variantId = null,
  source,
  measurements,
  weightUnit,
}) =>
  crypto
    .createHash("sha256")
    .update(
      JSON.stringify([
        "shipping-measurements-v1",
        String(productId),
        variantId ? String(variantId) : null,
        source,
        weightUnit ?? null,
        measurements?.weight ?? null,
        measurements?.length ?? null,
        measurements?.width ?? null,
        measurements?.height ?? null,
      ])
    )
    .digest("hex");

const buildRawMeasurementFingerprint = ({
  productId,
  variantId = null,
  measurements,
}) =>
  crypto
    .createHash("sha256")
    .update(
      JSON.stringify([
        "shipping-measurement-snapshot-v1",
        String(productId),
        variantId ? String(variantId) : null,
        measurements?.weightPresent === true,
        measurements?.weight ?? null,
        measurements?.weightUnitPresent === true,
        measurements?.weightUnit ?? null,
        measurements?.lengthPresent === true,
        measurements?.length ?? null,
        measurements?.widthPresent === true,
        measurements?.width ?? null,
        measurements?.heightPresent === true,
        measurements?.height ?? null,
      ])
    )
    .digest("hex");

const isMeasurementVerificationCurrent = (
  verification,
  context
) =>
  verification?.status === "verified" &&
  verification.source === context.source &&
  context.weightUnit === "kg" &&
  hasValidShippingMeasurements(context.measurements) &&
  verification.fingerprint ===
    buildVerificationFingerprint(context);

module.exports = {
  buildRawMeasurementFingerprint,
  buildVerificationFingerprint,
  hasValidShippingMeasurements,
  isMeasurementVerificationCurrent,
};
