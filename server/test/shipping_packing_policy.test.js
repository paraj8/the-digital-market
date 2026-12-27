const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  getEffectivePackingPolicy,
  isPackingPolicyVerified,
  normalizePackingPolicy,
} = require("../src/modules/shipping/shipping_packing_policy");

const measurements = {
  weight: 1.2,
  length: 20,
  width: 15,
  height: 4,
};

test("stores the verified sellable-unit packing policy and stack load in kilograms", () => {
  const policy = normalizePackingPolicy(
    {
      consolidationMode: "compatible_class",
      compatibilityClass: "Flexible-Flat",
      rotationPolicy: "base",
      stackingAllowed: true,
      maxStackLoadGrams: 1200,
      measurementBasisConfirmed: true,
      verifyPackingRules: true,
    },
    {
      measurements,
      verifiedBy: new mongoose.Types.ObjectId(),
    }
  );

  assert.equal(policy.compatibilityClass, "flexible-flat");
  assert.equal(policy.maxStackLoadKg, 1.2);
  assert.equal(
    policy.measurementBasis,
    "sellable_unit_excluding_outer_packaging"
  );
  assert.equal(isPackingPolicyVerified(policy, measurements), true);
});

test("packing-rule edits invalidate the existing verification fingerprint", () => {
  const original = normalizePackingPolicy(
    {
      consolidationMode: "compatible_class",
      compatibilityClass: "polybag",
      measurementBasisConfirmed: true,
      verifyPackingRules: true,
    },
    { measurements, verifiedBy: new mongoose.Types.ObjectId() }
  );
  const changed = normalizePackingPolicy(
    {
      consolidationMode: "compatible_class",
      compatibilityClass: "carton",
      measurementBasisConfirmed: true,
    },
    {
      previous: original,
      measurements,
    }
  );

  assert.equal(changed.verification, undefined);
  assert.equal(isPackingPolicyVerified(changed, measurements), false);
});

test("maps separate-packing boolean to the existing backend mode", () => {
  const separate = normalizePackingPolicy({
    requiresSeparatePackaging: true,
    combineWithOthers: false,
    consolidationMode: "combine",
  });

  test("explicitly clears a previous legacy compatibility class", () => {
    const changed = normalizePackingPolicy(
      {
        consolidationMode: "combine",
        combineWithOthers: true,
        requiresSeparatePackaging: false,
        compatibilityClass: null,
      },
      {
        previous: {
          consolidationMode: "compatible_class",
          compatibilityClass: "poly",
        },
      }
    );

    assert.equal(changed.consolidationMode, "combine");
    assert.equal(changed.compatibilityClass, null);
  });
  const automatic = normalizePackingPolicy({
    requiresSeparatePackaging: false,
    combineWithOthers: true,
    consolidationMode: "separate",
  });

  assert.equal(separate.consolidationMode, "separate");
  assert.equal(separate.requiresSeparatePackaging, true);
  assert.equal(separate.combineWithOthers, false);
  assert.equal(automatic.consolidationMode, "combine");
  assert.equal(automatic.requiresSeparatePackaging, false);
  assert.equal(automatic.combineWithOthers, true);
});

test("changing measured dimensions invalidates product packing verification", () => {
  const original = normalizePackingPolicy(
    {
      consolidationMode: "compatible_class",
      compatibilityClass: "polybag",
      measurementBasisConfirmed: true,
      verifyPackingRules: true,
    },
    { measurements, verifiedBy: new mongoose.Types.ObjectId() }
  );
  const changedMeasurements = { ...measurements, height: 5 };
  const changed = normalizePackingPolicy(
    {
      consolidationMode: "compatible_class",
      compatibilityClass: "polybag",
      measurementBasisConfirmed: true,
    },
    {
      previous: original,
      measurements: changedMeasurements,
    }
  );

  assert.equal(isPackingPolicyVerified(changed, changedMeasurements), false);
});

test("variant rules override product defaults only when explicitly enabled", () => {
  const productPolicy = {
    consolidationMode: "compatible_class",
    compatibilityClass: "polybag",
  };
  const variantPolicy = {
    consolidationMode: "separate",
    requiresSeparatePackaging: true,
    combineWithOthers: false,
    compatibilityClass: null,
  };
  const product = { packingPolicy: productPolicy };

  assert.equal(
    getEffectivePackingPolicy(product, {
      packingPolicyOverride: false,
      packingPolicy: variantPolicy,
    }),
    productPolicy
  );
  assert.equal(
    getEffectivePackingPolicy(product, {
      packingPolicyOverride: true,
      packingPolicy: variantPolicy,
    }),
    variantPolicy
  );
});
