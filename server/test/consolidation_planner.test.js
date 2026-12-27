const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildConsolidatedPackagePlan,
  MAX_EXPANDED_UNITS,
} = require("../src/modules/shipping/consolidation_planner");
const {
  buildPackingPolicyFingerprint,
  normalizePackingPolicy,
} = require("../src/modules/shipping/shipping_packing_policy");
const {
  buildVerificationFingerprint,
} = require("../src/modules/shipping/measurement_verification");
const {
  buildPackagingProfileFingerprint,
} = require("../src/modules/shipping/shipping_packaging_profile_verification");

const config = {
  weightUnit: "kg",
  dimensionUnit: "cm",
  maxPackageWeightKg: 20,
  maxPackageLengthCm: 100,
  maxPackageWidthCm: 100,
  maxPackageHeightCm: 100,
  volumetricDivisorCm3PerKg: 5000,
  maxPackagesPerShipment: 100,
  packagingWeightOverheadKg: 3,
  dimensionOverheadCm: 5,
};

const makePolicy = ({
  mode = "compatible_class",
  className = "polybag",
  rotationPolicy = "fixed",
  stackingAllowed = true,
  maxStackLoadKg = 2,
} = {}) => ({
  consolidationMode: mode,
  compatibilityClass: className,
  rotationPolicy,
  stackingAllowed,
  maxStackLoadKg,
});

const makeItem = (overrides = {}) => ({
  orderItemIndex: 0,
  productId: "product-a",
  variantId: "variant-a",
  sku: "POLY-A",
  warehouseId: "warehouse-a",
  quantity: 1,
  measurements: {
    weightKg: 0.25,
    lengthCm: 20,
    widthCm: 15,
    heightCm: 2,
  },
  packingPolicy: makePolicy(),
  measurementVerified: true,
  packingPolicyVerified: true,
  ...overrides,
});

const makeProfile = (overrides = {}) => {
  const profile = {
    id: "profile-small",
    code: "SMALL",
    name: "Small carton",
    type: "carton",
    geometry: "rigid",
    revision: 1,
    warehouseIds: ["warehouse-a"],
    internalDimensionsCm: {
      lengthCm: 22,
      widthCm: 17,
      heightCm: 10,
    },
    externalDimensionsCm: {
      lengthCm: 24,
      widthCm: 19,
      heightCm: 12,
    },
    emptyPackagingWeightKg: 0.08,
    maxPayloadWeightKg: 5,
    compatiblePackingClasses: ["polybag"],
    allowSingleItemPacking: true,
    rotationPolicy: "fixed",
    stackingAllowed: true,
    isActive: true,
    isDefault: true,
    ...overrides,
  };
  if (overrides.isVerified === false) return profile;
  profile.verifiedRevision = profile.revision;
  profile.verificationFingerprint = buildPackagingProfileFingerprint(profile);
  return profile;
};

const plan = (allocations, profiles = [makeProfile()], options = {}) =>
  buildConsolidatedPackagePlan({
    allocations,
    profiles,
    config,
    ...options,
  });

const makeEnvelopeProfile = (overrides = {}) =>
  makeProfile({
    id: "profile-envelope",
    code: "ENVELOPE",
    name: "Flexible envelope",
    type: "courier_bag",
    geometry: "flexible_bag",
    isDefault: false,
    internalDimensionsCm: {
      lengthCm: 30,
      widthCm: 20,
      heightCm: 4,
    },
    externalDimensionsCm: {
      lengthCm: 30,
      widthCm: 20,
      heightCm: 5,
    },
    flexibleBagConstraints: {
      usableOpeningWidthCm: 20,
      usableBagLengthCm: 30,
      sealingAllowanceCm: 3,
      maximumFillThicknessCm: 4,
      maximumGirthCm: 100,
      externalDimensionAllowanceCm: {
        lengthCm: 2,
        widthCm: 2,
        heightCm: 1,
      },
    },
    emptyPackagingWeightKg: 0.005,
    ...overrides,
  });

test("typed products select a compatible verified envelope without requiring a global default", () => {
  const carton = makeProfile({ isDefault: true });
  const envelope = makeEnvelopeProfile();
  const result = plan(
    [makeItem({ packagingType: "envelope" })],
    [carton, envelope]
  );

  assert.equal(result.ready, true);
  assert.equal(result.packages.length, 1);
  assert.equal(result.packages[0].packagingProfileSnapshot.type, "courier_bag");
  assert.equal(result.packages[0].actualWeightKg, 0.255);
});

test("shipping class restrictions exclude unsuitable profiles before choosing a package", () => {
  const lightProfile = makeEnvelopeProfile({
    id: "profile-light",
    code: "BAG-LIGHT",
    compatiblePackingClasses: ["polybag", "light"],
  });
  const heavyProfile = makeEnvelopeProfile({
    id: "profile-heavy",
    code: "BAG-HEAVY",
    internalDimensionsCm: { lengthCm: 40, widthCm: 30, heightCm: 10 },
    externalDimensionsCm: { lengthCm: 42, widthCm: 32, heightCm: 11 },
    compatiblePackingClasses: ["polybag", "heavy"],
  });
  const result = plan(
    [
      makeItem({
        packagingType: "envelope",
        product: { shippingClass: "heavy" },
      }),
    ],
    [lightProfile, heavyProfile]
  );

  assert.equal(result.ready, true);
  assert.equal(
    result.packages[0].packagingProfileSnapshot.profileId,
    "profile-heavy"
  );
});

test("legacy flexible-bag rigid height does not affect planned dimensions or snapshots", () => {
  const allocation = [makeItem({ packagingType: "envelope" })];
  const normal = plan(allocation, [makeEnvelopeProfile()]);
  const staleHeight = plan(allocation, [
    makeEnvelopeProfile({
      externalDimensionsCm: {
        lengthCm: 30,
        widthCm: 20,
        heightCm: 56,
      },
    }),
  ]);

  assert.equal(normal.ready, true);
  assert.equal(staleHeight.ready, true);
  assert.deepEqual(
    [
      staleHeight.packages[0].lengthCm,
      staleHeight.packages[0].widthCm,
      staleHeight.packages[0].heightCm,
      staleHeight.packages[0].volumetricWeightKg,
    ],
    [
      normal.packages[0].lengthCm,
      normal.packages[0].widthCm,
      normal.packages[0].heightCm,
      normal.packages[0].volumetricWeightKg,
    ]
  );
  assert.equal(
    staleHeight.packages[0].packagingProfileSnapshot.externalDimensionsCm.heightCm,
    5
  );
});

test("flexible-bag planning retains a smaller configured external limit", () => {
  const result = plan(
    [makeItem({ packagingType: "envelope" })],
    [
      makeEnvelopeProfile({
        externalDimensionsCm: {
          lengthCm: 21,
          widthCm: 20,
          heightCm: 5,
        },
      }),
    ]
  );
  assert.equal(result.ready, false);
  assert.equal(result.packages.length, 0);
});

test("envelope products do not fall back to a carton when no verified envelope exists", () => {
  const result = plan(
    [makeItem({ packagingType: "envelope" })],
    [makeProfile({ isDefault: true })]
  );

  assert.equal(result.ready, false);
  assert.equal(
    result.blockers.some(
      (blocker) => blocker.code === "NO_COMPATIBLE_PACKAGING_PROFILE"
    ),
    true
  );
});

test("carton products only use rigid carton profiles", () => {
  const carton = makeProfile({ isDefault: true });
  const envelope = makeEnvelopeProfile();
  const result = plan(
    [makeItem({ packagingType: "carton" })],
    [carton, envelope]
  );

  assert.equal(result.ready, true);
  assert.equal(result.packages[0].packagingProfileSnapshot.type, "carton");
  assert.equal(result.packages[0].packagingProfileSnapshot.geometry, "rigid");
});

test("consolidates quantities of an identical verified polybag sellable unit", () => {
  const result = plan([
    makeItem({
      quantity: 3,
      packingPolicy: makePolicy({ maxStackLoadKg: 0.6 }),
    }),
  ]);
  assert.equal(result.ready, true);
  assert.equal(result.packages.length, 1);
  assert.equal(result.packages[0].contents[0].quantity, 3);
  assert.equal(result.packages[0].productPayloadWeightKg, 0.75);
  assert.equal(result.packages[0].packagingTareWeightKg, 0.08);
  assert.equal(result.packages[0].actualWeightKg, 0.83);
  assert.equal(result.packages[0].lengthCm, 24);
  assert.equal(result.packages[0].volumeCm3, 24 * 19 * 12);
});

test("combines compatible different product sizes using non-overlapping placements", () => {
  const result = plan([
    makeItem({
      quantity: 2,
      measurements: {
        weightKg: 0.25,
        lengthCm: 20,
        widthCm: 15,
        heightCm: 2,
      },
    }),
    makeItem({
      orderItemIndex: 1,
      productId: "product-b",
      variantId: "variant-b",
      sku: "POLY-B",
      quantity: 1,
      measurements: {
        weightKg: 0.18,
        lengthCm: 14,
        widthCm: 10,
        heightCm: 4,
      },
    }),
  ]);
  assert.equal(result.ready, true);
  assert.equal(result.packages.length, 1);
  assert.equal(result.packages[0].contents.length, 2);
  assert.ok(Math.abs(result.packages[0].productPayloadWeightKg - 0.68) < 1e-9);
  const placements = result.packages[0].placements;
  for (let left = 0; left < placements.length; left += 1) {
    for (let right = left + 1; right < placements.length; right += 1) {
      const a = placements[left];
      const b = placements[right];
      const overlaps =
        a.xCm < b.xCm + b.lengthCm &&
        a.xCm + a.lengthCm > b.xCm &&
        a.yCm < b.yCm + b.widthCm &&
        a.yCm + a.widthCm > b.yCm &&
        a.zCm < b.zCm + b.heightCm &&
        a.zCm + a.heightCm > b.zCm;
      assert.equal(overlaps, false);
    }
  }
});

test("combines distinct packing classes only when one verified profile explicitly supports both", () => {
  const result = plan(
    [
      makeItem(),
      makeItem({
        orderItemIndex: 1,
        productId: "product-b",
        variantId: "variant-b",
        sku: "POLY-SMALL",
        measurements: {
          weightKg: 0.18,
          lengthCm: 14,
          widthCm: 10,
          heightCm: 4,
        },
        packingPolicy: makePolicy({
          className: "polybag-small",
          stackingAllowed: false,
        }),
      }),
    ],
    [
      makeProfile({
        internalDimensionsCm: {
          lengthCm: 40,
          widthCm: 17,
          heightCm: 10,
        },
        externalDimensionsCm: {
          lengthCm: 42,
          widthCm: 19,
          heightCm: 12,
        },
        compatiblePackingClasses: ["polybag", "polybag-small"],
        stackingAllowed: false,
      }),
    ]
  );

  assert.equal(result.ready, true);
  assert.equal(result.packages.length, 1);
  assert.equal(result.packages[0].contents.length, 2);
});

test("keeps free-shipping and chargeable units in separate physical packages", () => {
  const result = plan([
    makeItem({
      product: { shippingChargeType: "charge" },
    }),
    makeItem({
      orderItemIndex: 1,
      productId: "product-b",
      variantId: "variant-b",
      sku: "POLY-B",
      product: { shippingChargeType: "free" },
    }),
  ]);

  assert.equal(result.ready, true);
  assert.equal(result.packages.length, 2);
  assert.deepEqual(
    result.packages.map((packageItem) => packageItem.shippingChargeType),
    ["charge", "free"]
  );
});

test("resolves verified variant measurements and packing overrides from product records", () => {
  const measurements = {
    weight: 0.25,
    length: 20,
    width: 15,
    height: 2,
  };
  const variantPolicy = makePolicy({ stackingAllowed: false });
  variantPolicy.verification = {
    status: "verified",
    fingerprint: buildPackingPolicyFingerprint({
      policy: variantPolicy,
      measurements,
    }),
  };
  const variant = {
    _id: "variant-a",
    weight: measurements.weight,
    length: measurements.length,
    width: measurements.width,
    height: measurements.height,
    weightUnit: "kg",
    packingPolicyOverride: true,
    packingPolicy: variantPolicy,
    shippingMeasurementVerification: {
      status: "verified",
      source: "variant",
      fingerprint: buildVerificationFingerprint({
        productId: "product-a",
        variantId: "variant-a",
        source: "variant",
        measurements,
        weightUnit: "kg",
      }),
    },
  };
  const result = plan(
    [
      {
        product: {
          _id: "product-a",
          weight: 2,
          length: 50,
          width: 40,
          height: 30,
          weightUnit: "kg",
          packingPolicy: makePolicy({
            mode: "combine",
            className: null,
            stackingAllowed: false,
          }),
          variants: [variant],
        },
        variantId: "variant-a",
        warehouseId: "warehouse-a",
        quantity: 1,
      },
    ],
    [makeProfile({ stackingAllowed: false })]
  );

  assert.equal(result.ready, true);
  assert.equal(result.packages[0].contents[0].unitWeightKg, 0.25);
  assert.equal(result.packages[0].productPayloadWeightKg, 0.25);
});

test("allows a verified product measurement fallback only when both records remain current", () => {
  const measurements = {
    weight: 0.5,
    length: 20,
    width: 15,
    height: 2,
  };
  const product = {
    _id: "product-a",
    weight: measurements.weight,
    length: measurements.length,
    width: measurements.width,
    height: measurements.height,
    weightUnit: "kg",
    packingPolicy: makePolicy({
      mode: "combine",
      className: null,
      stackingAllowed: false,
    }),
    variants: [
      {
        _id: "variant-a",
        weight: null,
        length: null,
        width: null,
        height: null,
        shippingMeasurementVerification: {
          status: "verified",
          source: "product_fallback",
          fingerprint: buildVerificationFingerprint({
            productId: "product-a",
            variantId: "variant-a",
            source: "product_fallback",
            measurements,
            weightUnit: "kg",
          }),
        },
      },
    ],
  };
  product.shippingMeasurementVerification = {
    status: "verified",
    source: "product",
    fingerprint: buildVerificationFingerprint({
      productId: "product-a",
      source: "product",
      measurements,
      weightUnit: "kg",
    }),
  };

  const result = plan(
    [
      {
        product,
        variantId: "variant-a",
        warehouseId: "warehouse-a",
        quantity: 1,
      },
    ],
    [makeProfile()]
  );
  assert.equal(result.ready, true);
  assert.equal(result.packages[0].contents[0].unitWeightKg, 0.5);

  product.variants[0].shippingMeasurementVerification.fingerprint = "stale";
  const stale = plan(
    [
      {
        product,
        variantId: "variant-a",
        warehouseId: "warehouse-a",
        quantity: 1,
      },
    ],
    [makeProfile()]
  );
  assert.equal(stale.ready, false);
  assert.ok(
    stale.blockers.some(
      (blocker) => blocker.code === "MEASUREMENTS_UNVERIFIED"
    )
  );
});

test("splits units that cannot geometrically fit the same profile", () => {
  const result = plan(
    [
      makeItem({
        quantity: 2,
        packingPolicy: makePolicy({ stackingAllowed: false }),
      }),
    ],
    [
      makeProfile({
        internalDimensionsCm: {
          lengthCm: 20,
          widthCm: 15,
          heightCm: 2,
        },
        stackingAllowed: false,
      }),
    ]
  );

  assert.equal(result.ready, true);
  assert.equal(result.packages.length, 2);
  assert.ok(result.splitReasons.length > 0);
});

test("does not mix products from incompatible classes", () => {
  const result = plan([
    makeItem({ quantity: 1 }),
    makeItem({
      orderItemIndex: 1,
      productId: "product-b",
      variantId: "variant-b",
      sku: "CARTON",
      packingPolicy: makePolicy({ className: "rigid" }),
    }),
  ]);
  assert.equal(result.ready, false);
  assert.equal(result.packages.length, 1);
  assert.equal(result.unpacked[0].reason, "NO_COMPATIBLE_PACKAGING_PROFILE");
});

test("keeps allocations from different warehouses in separate packages", () => {
  const result = plan([
    makeItem(),
    makeItem({
      orderItemIndex: 1,
      warehouseId: "warehouse-b",
      productId: "product-b",
      variantId: "variant-b",
    }),
  ], [
    makeProfile({
      warehouseIds: ["warehouse-a", "warehouse-b"],
    }),
  ]);
  assert.equal(result.ready, true);
  assert.equal(result.packages.length, 2);
  assert.deepEqual(
    result.packages.map((packageItem) => packageItem.warehouseId),
    ["warehouse-a", "warehouse-b"]
  );
});

test("returns blockers for unverified or stale measurements and packing rules", () => {
  const result = plan([
    makeItem({ measurementVerified: false }),
    makeItem({
      orderItemIndex: 1,
      measurementVerified: true,
      packingPolicyVerified: false,
    }),
  ]);
  assert.equal(result.ready, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "MEASUREMENTS_UNVERIFIED"));
  assert.ok(result.blockers.some((blocker) => blocker.code === "PACKING_POLICY_UNVERIFIED"));
});

test("an unverified profile is ignored when a verified default profile is available", () => {
  const result = plan(
    [makeItem()],
    [
      makeProfile(),
      makeProfile({
        id: "profile-unverified",
        isDefault: false,
        isVerified: false,
      }),
    ]
  );
  assert.equal(result.ready, true);
  assert.equal(result.packages.length, 1);
});

test("respects profiles that are not verified for single-unit packages", () => {
  const result = plan(
    [makeItem()],
    [makeProfile({ allowSingleItemPacking: false })]
  );
  assert.equal(result.ready, false);
  assert.equal(result.packages.length, 0);
  assert.ok(
    result.blockers.some(
      (blocker) => blocker.code === "SINGLE_ITEM_NOT_ALLOWED"
    )
  );
});

test("honors rotation restrictions and allows only explicitly permitted base rotation", () => {
  const item = makeItem({
    measurements: {
      weightKg: 0.25,
      lengthCm: 10,
      widthCm: 20,
      heightCm: 2,
    },
    packingPolicy: makePolicy({
      rotationPolicy: "base",
      stackingAllowed: false,
      maxStackLoadKg: null,
    }),
  });
  const profile = makeProfile({
    internalDimensionsCm: {
      lengthCm: 20,
      widthCm: 10,
      heightCm: 2,
    },
    externalDimensionsCm: {
      lengthCm: 22,
      widthCm: 12,
      heightCm: 4,
    },
    rotationPolicy: "base",
    stackingAllowed: false,
  });
  assert.equal(plan([item], [profile]).packages.length, 1);
  assert.equal(
    plan(
      [item],
      [makeProfile({ ...profile, rotationPolicy: "fixed" })]
    ).packages.length,
    0
  );
});

test("splits packages when stack rules or profile payload limits are reached", () => {
  const noStack = plan([
    makeItem({
      quantity: 2,
      packingPolicy: makePolicy({
        stackingAllowed: false,
        maxStackLoadKg: null,
      }),
    }),
  ]);
  assert.equal(noStack.ready, true);
  assert.equal(noStack.packages.length, 2);

  const weightSplit = plan(
    [makeItem({ quantity: 2 })],
    [makeProfile({ maxPayloadWeightKg: 0.3 })]
  );
  assert.equal(weightSplit.ready, true);
  assert.equal(weightSplit.packages.length, 2);
  assert.ok(weightSplit.splitReasons.length > 0);
});

test("respects configured maximum packages per shipment", () => {
  const result = plan(
    [
      makeItem({
        quantity: 2,
        packingPolicy: makePolicy({ stackingAllowed: false }),
      }),
    ],
    [makeProfile({ stackingAllowed: false })],
    { config: { ...config, maxPackagesPerShipment: 1 } }
  );

  assert.equal(result.ready, false);
  assert.equal(result.packages.length, 1);
  assert.ok(result.blockers.some((blocker) => blocker.code === "PACKAGE_LIMIT"));
  assert.equal(result.unpacked.length, 1);
});

test("rejects profiles exceeding configured carrier dimension limits", () => {
  const result = plan([makeItem()], [
    makeProfile({
      externalDimensionsCm: {
        lengthCm: 101,
        widthCm: 19,
        heightCm: 12,
      },
    }),
  ]);

  assert.equal(result.ready, false);
  assert.equal(result.packages.length, 0);
  assert.ok(
    result.blockers.some(
      (blocker) => blocker.code === "CARRIER_DIMENSION_LIMIT"
    )
  );
});

test("uses external dimensions and adds packaging tare exactly once", () => {
  const result = plan([makeItem({ quantity: 2 })]);
  const packageItem = result.packages[0];
  assert.equal(packageItem.productPayloadWeightKg, 0.5);
  assert.equal(packageItem.packagingTareWeightKg, 0.08);
  assert.equal(packageItem.actualWeightKg, 0.58);
  assert.equal(packageItem.lengthCm, 24);
  assert.equal(packageItem.volumetricWeightKg, 24 * 19 * 12 / 5000);
});

test("keeps package and content quantities exactly reconciled", () => {
  const result = plan([
    makeItem({ quantity: 2 }),
    makeItem({
      orderItemIndex: 1,
      sku: "POLY-B",
      quantity: 3,
    }),
  ]);
  assert.equal(
    result.packages.reduce(
      (sum, packageItem) =>
        sum +
        packageItem.contents.reduce(
          (contentSum, content) => contentSum + content.quantity,
          0
        ),
      0
    ),
    5
  );
});

test("planner output is deterministic and does not claim global optimality", () => {
  const allocations = [makeItem({ quantity: 2 })];
  const first = plan(allocations);
  const second = plan(allocations);
  assert.deepEqual(first, second);
  assert.equal(first.globallyOptimal, false);
});

test("profile-free packing is blocked instead of estimating unverified packaging", () => {
  const result = plan(
    [
      makeItem({
        productId: "controller",
        sku: "CONTROLLER",
        quantity: 1,
        measurements: {
          weightKg: 0.2,
          lengthCm: 10,
          widthCm: 10,
          heightCm: 10,
        },
        packingPolicy: makePolicy({
          rotationPolicy: "fixed",
          stackingAllowed: true,
          maxStackLoadKg: 5,
        }),
      }),
      makeItem({
        orderItemIndex: 1,
        productId: "meesho-polybag",
        sku: "MEESHO-6X8",
        quantity: 1,
        measurements: {
          weightKg: 0.099,
          lengthCm: 16,
          widthCm: 14,
          heightCm: 2,
        },
        packingPolicy: makePolicy({
          rotationPolicy: "fixed",
          stackingAllowed: true,
          maxStackLoadKg: 5,
        }),
      }),
    ],
    [],
    {
      config: {
        ...config,
        dimensionOverheadCm: 1,
        packagingWeightOverheadKg: 0.05,
      },
    }
  );

  assert.equal(result.ready, false);
  assert.equal(result.packages.length, 0);
  assert.ok(
    result.blockers.some(
      (blocker) =>
        blocker.code === "NO_COMPATIBLE_PACKAGING_PROFILE" ||
        blocker.code === "PACKAGING_PROFILE_UNVERIFIED_OR_INCOMPATIBLE"
    )
  );
});

test("optimizes the game controller and Meesho polybag into a smaller stacked profile", () => {
  const result = plan(
    [
      makeItem({
        productId: "controller",
        sku: "CONTROLLER",
        quantity: 1,
        measurements: {
          weightKg: 0.2,
          lengthCm: 10,
          widthCm: 10,
          heightCm: 10,
        },
        packingPolicy: makePolicy({
          rotationPolicy: "any_orthogonal",
          stackingAllowed: true,
          maxStackLoadKg: 0.5,
        }),
      }),
      makeItem({
        orderItemIndex: 1,
        productId: "meesho-polybag",
        variantId: "polybag-1",
        sku: "MEESHO-6X8",
        quantity: 1,
        measurements: {
          weightKg: 0.099,
          lengthCm: 16,
          widthCm: 14,
          heightCm: 2,
        },
        packingPolicy: makePolicy({
          mode: "compatible_class",
          className: "polybag",
          rotationPolicy: "any_orthogonal",
          stackingAllowed: true,
          maxStackLoadKg: 0.3,
        }),
      }),
    ],
    [
      makeProfile({
        internalDimensionsCm: {
          lengthCm: 16,
          widthCm: 14,
          heightCm: 12,
        },
        externalDimensionsCm: {
          lengthCm: 18,
          widthCm: 16,
          heightCm: 14,
        },
        emptyPackagingWeightKg: 0.05,
        rotationPolicy: "any_orthogonal",
        stackingAllowed: true,
      }),
    ]
  );

  assert.equal(result.ready, true);
  assert.equal(result.packages.length, 1);
  assert.deepEqual(
    [
      result.packages[0].lengthCm,
      result.packages[0].widthCm,
      result.packages[0].heightCm,
    ],
    [18, 16, 14]
  );
  assert.ok(result.packages[0].placements.length >= 2);
  assert.ok(
    result.packages[0].placements.every(
      (placement) =>
        placement.xCm >= 0 &&
        placement.yCm >= 0 &&
        placement.zCm >= 0 &&
        placement.xCm + placement.orientedDimensionsCm.lengthCm <= 16 &&
        placement.yCm + placement.orientedDimensionsCm.widthCm <= 14 &&
        placement.zCm + placement.orientedDimensionsCm.heightCm <= 12
    )
  );
  const polybag = result.packages[0].placements.find(
    (placement) => placement.sku === "MEESHO-6X8"
  );
  const controller = result.packages[0].placements.find(
    (placement) => placement.sku === "CONTROLLER"
  );
  assert.ok(polybag);
  assert.ok(controller);
  assert.ok(
    polybag.zCm === 0 ||
    polybag.zCm + polybag.orientedDimensionsCm.heightCm ===
      controller.zCm
  );
  assert.match(result.packages[0].packingStrategy, /profile_3d/);
});

test("bounds quantity expansion before allocating unit objects", () => {
  const result = plan(
    [makeItem({ quantity: MAX_EXPANDED_UNITS + 1 })],
    [makeProfile()]
  );
  assert.equal(result.ready, false);
  assert.equal(result.packages.length, 0);
  assert.ok(result.blockers.some((blocker) => blocker.code === "EXPANSION_LIMIT"));
});

test("returns an explicit computation blocker when placement attempts are exhausted", () => {
  const result = plan(
    [makeItem({ quantity: 2 })],
    [makeProfile()],
    { maxPlacementAttempts: 1 }
  );
  assert.equal(result.ready, false);
  assert.ok(result.blockers.some((blocker) => blocker.code === "COMPUTATION_LIMIT"));
});

test("blocks the Jamnagar sample cart when no verified profile exists", () => {
  const sampleConfig = {
    ...config,
    packagingWeightOverheadKg: 0.05,
    dimensionOverheadCm: 0,
  };
  const result = buildConsolidatedPackagePlan({
    allocations: [
      makeItem({
        productId: "game-controller",
        quantity: 1,
        warehouseId: "jamnagar",
        measurements: {
          weightKg: 0.2,
          lengthCm: 10,
          widthCm: 10,
          heightCm: 10,
        },
        packingPolicy: makePolicy({ mode: "combine", stackingAllowed: false }),
      }),
      makeItem({
        orderItemIndex: 1,
        productId: "meesho-100-pack",
        quantity: 1,
        warehouseId: "jamnagar",
        measurements: {
          weightKg: 0.099,
          lengthCm: 16,
          widthCm: 14,
          heightCm: 2,
        },
        packingPolicy: makePolicy({ mode: "combine", stackingAllowed: false }),
      }),
    ],
    profiles: [],
    config: sampleConfig,
  });
  assert.equal(result.ready, false);
  assert.equal(result.packages.length, 0);
  assert.ok(
    result.blockers.some(
      (blocker) =>
        blocker.code === "NO_COMPATIBLE_PACKAGING_PROFILE" ||
        blocker.code === "PACKAGING_PROFILE_UNVERIFIED_OR_INCOMPATIBLE"
    )
  );
});

test("packing verification fingerprints include sellable-unit measurements", () => {
  const measurements = {
    weight: 0.25,
    length: 20,
    width: 15,
    height: 2,
  };
  const policy = normalizePackingPolicy(
    {
      consolidationMode: "compatible_class",
      compatibilityClass: "polybag",
      measurementBasisConfirmed: true,
      verifyPackingRules: true,
    },
    {
      measurements,
      verifiedBy: "admin",
    }
  );
  assert.notEqual(
    policy.verification.fingerprint,
    buildPackingPolicyFingerprint({
      policy,
      measurements: { ...measurements, height: 3 },
    })
  );
});
