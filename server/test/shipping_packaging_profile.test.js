const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  buildPackagingProfileFingerprint,
  createShippingPackagingProfileService,
  isPackagingProfileVerified,
  normalizeProfileInput,
} = require("../src/modules/shipping/shipping_packaging_profile_service");
const { listPolybagPresets } = require(
  "../src/modules/shipping/shipping_polybag_presets"
);
const { getPolybagPreset } = require(
  "../src/modules/shipping/shipping_polybag_presets"
);

const warehouseId = "64a000000000000000000001";
const adminId = "64a000000000000000000002";
const validInput = () => ({
  code: "SMALL-CARTON",
  name: "Small carton",
  type: "carton",
  internalDimensionsCm: {
    lengthCm: 20,
    widthCm: 15,
    heightCm: 10,
  },
  externalDimensionsCm: {
    lengthCm: 22,
    widthCm: 17,
    heightCm: 12,
  },
  emptyPackagingWeightGrams: 80,
  maxPayloadWeightGrams: 2000,
  warehouseIds: [warehouseId],
  compatiblePackingClasses: ["polybag"],
  allowSingleItemPacking: true,
  rotationPolicy: "base",
  stackingAllowed: true,
  isActive: false,
});

test("normalizes packaging tare grams into kilogram storage", () => {
  const normalized = normalizeProfileInput(validInput());

  assert.equal(normalized.emptyPackagingWeightKg, 0.08);
  assert.equal(normalized.maxPayloadWeightKg, 2);
  assert.equal(normalized.warehouseIds[0].toString(), warehouseId);
  assert.deepEqual(normalized.compatiblePackingClasses, ["polybag"]);
});

test("accepts exactly 5000 grams and preserves decimal milligram precision", () => {
  const whole = normalizeProfileInput({
    ...validInput(),
    emptyPackagingWeightGrams: 500,
    maxPayloadWeightGrams: 5000,
  });
  assert.equal(whole.maxPayloadWeightKg, 5);

  const decimal = normalizeProfileInput({
    ...validInput(),
    emptyPackagingWeightGrams: 0.5,
    maxPayloadWeightGrams: 5000.001,
  });
  assert.equal(decimal.emptyPackagingWeightKg, 0.0005);
  assert.equal(decimal.maxPayloadWeightKg, 5.000001);

  assert.throws(
    () => normalizeProfileInput({
      ...validInput(),
      maxPayloadWeightGrams: 5000.0001,
    }),
    /up to 3 decimal/
  );
});

test("saves incomplete packaging measurements only as inactive, unverified drafts", async () => {
  let savedProfile = null;
  const ProfileModel = {
    async create(input) {
      savedProfile = {
        ...input,
        _id: new mongoose.Types.ObjectId("64a000000000000000000031"),
      };
      return savedProfile;
    },
    findOne() {
      return { lean: async () => ({ ...savedProfile }) };
    },
    async findOneAndUpdate() {
      assert.fail("An incomplete profile must not be verified");
    },
  };
  const service = createShippingPackagingProfileService({
    ProfileModel,
    WarehouseModel: { countDocuments: async () => 0 },
  });

  test("unarchives a profile as inactive while preserving verification data", async () => {
    const archivedProfile = {
      _id: new mongoose.Types.ObjectId("64a000000000000000000041"),
      code: "ARCHIVED-PACKAGE",
      name: "Archived package",
      type: "carton",
      geometry: "rigid",
      isActive: false,
      archivedAt: new Date("2026-01-01T00:00:00.000Z"),
      archivedBy: new mongoose.Types.ObjectId(adminId),
      internalDimensionsCm: {
        lengthCm: 20,
        widthCm: 15,
        heightCm: 10,
      },
      externalDimensionsCm: {
        lengthCm: 22,
        widthCm: 17,
        heightCm: 12,
      },
      emptyPackagingWeightKg: 0.08,
      maxPayloadWeightKg: 2,
      warehouseIds: [new mongoose.Types.ObjectId(warehouseId)],
      compatiblePackingClasses: ["polybag"],
      allowSingleItemPacking: true,
      rotationPolicy: "base",
      stackingAllowed: true,
      revision: 3,
      verifiedRevision: 3,
      verifiedAt: new Date("2026-01-02T00:00:00.000Z"),
    };
    archivedProfile.verificationFingerprint =
      buildPackagingProfileFingerprint(archivedProfile);
    let updateFilter;
    let updateSet;
    const ProfileModel = {
      async findOneAndUpdate(filter, update) {
        updateFilter = filter;
        updateSet = update.$set;
        return {
          ...archivedProfile,
          isActive: false,
          archivedAt: null,
          archivedBy: null,
        };
      },
    };
    const service = createShippingPackagingProfileService({
      ProfileModel,
    });

    const profile = await service.unarchiveProfile(
      archivedProfile._id,
      adminId
    );

    assert.equal(String(updateFilter._id), String(archivedProfile._id));
    assert.equal(updateSet.isActive, false);
    assert.equal(updateSet.archivedAt, null);
    assert.equal(updateSet.archivedBy, null);
    assert.equal(profile.isActive, false);
    assert.equal(profile.archivedAt, null);
    assert.equal(profile.verificationStatus, "verified");
  });
  const draft = await service.createProfile({
    ...validInput(),
    code: "BAG-DRAFT",
    name: "Incomplete polybag draft",
    type: "courier_bag",
    geometry: "flexible_bag",
    nominalSizePresetKey: "6x8",
    flexibleBagConstraints: {
      usableOpeningWidthCm: null,
      usableBagLengthCm: null,
      sealingAllowanceCm: null,
      maximumFillThicknessCm: null,
      maximumGirthCm: null,
      externalDimensionAllowanceCm: {
        lengthCm: null,
        widthCm: null,
        heightCm: null,
      },
    },
    emptyPackagingWeightGrams: null,
    maxPayloadWeightGrams: null,
    warehouseIds: [],
    isActive: false,
  });

  assert.equal(draft.isActive, false);
  assert.equal(draft.verificationStatus, "unverified");
  assert.equal(draft.emptyPackagingWeightKg, null);
  assert.equal(draft.flexibleBagConstraints.sealingAllowanceCm, null);
  await assert.rejects(
    service.verifyProfile(
      draft._id,
      { expectedRevision: 1, confirmation: true },
      adminId
    ),
    (error) => error.code === "SHIPPING_PACKAGING_PROFILE_INCOMPLETE"
  );
});

test("rejects profile internal dimensions larger than its external dimensions", () => {
  const input = validInput();
  input.internalDimensionsCm.lengthCm = 23;
  assert.throws(
    () => normalizeProfileInput(input),
    /cannot exceed the external/
  );
});

const flexibleBagInput = (overrides = {}) => ({
  ...validInput(),
  code: "BAG-8X12",
  name: "8 × 12 envelope",
  type: "courier_bag",
  geometry: "flexible_bag",
  nominalSizePresetKey: "8x12",
  internalDimensionsCm: undefined,
  externalDimensionsCm: {
    lengthCm: 200,
    widthCm: 200,
    heightCm: 56,
  },
  flexibleBagConstraints: {
    usableOpeningWidthCm: 18,
    usableBagLengthCm: 28,
    sealingAllowanceCm: 2,
    maximumFillThicknessCm: 3,
    maximumGirthCm: 80,
    externalDimensionAllowanceCm: {
      lengthCm: 1,
      widthCm: 1,
      heightCm: 0.5,
    },
  },
  ...overrides,
});

test("lists only business polybag presets and preserves legacy preset lookup", () => {
  const presets = new Map(
    listPolybagPresets().map((preset) => [preset.key, preset])
  );
  assert.deepEqual([...presets.keys()], ["6x8", "10x12", "12x16", "16x20"]);
  assert.deepEqual(presets.get("6x8").nominalDimensionsCm, {
    lengthCm: 20.32,
    widthCm: 15.24,
  });
  assert.deepEqual(presets.get("10x12").nominalDimensionsCm, {
    lengthCm: 30.48,
    widthCm: 25.4,
  });
  assert.deepEqual(presets.get("12x16").nominalDimensionsCm, {
    lengthCm: 40.64,
    widthCm: 30.48,
  });
  assert.deepEqual(presets.get("16x20").nominalDimensionsCm, {
    lengthCm: 50.8,
    widthCm: 40.64,
  });
  assert.deepEqual(getPolybagPreset("8x6").nominalDimensionsCm, {
    lengthCm: 15.24,
    widthCm: 20.32,
  });
});

test("normalizes nominal envelope presets without treating flat dimensions as rigid capacity", () => {
  const normalized = normalizeProfileInput(flexibleBagInput());

  assert.deepEqual(normalized.nominalDimensionsCm, {
    lengthCm: 30.48,
    widthCm: 20.32,
  });
  assert.deepEqual(normalized.internalDimensionsCm, {
    lengthCm: 28,
    widthCm: 18,
    heightCm: 3,
  });
  assert.deepEqual(normalized.externalDimensionsCm, {
    lengthCm: 29,
    widthCm: 19,
    heightCm: 3.5,
  });
  assert.equal(normalized.nominalSizePresetKey, "8x12");
});

test("rejects unknown presets and never infers flexible opening width from nominal width", () => {
  assert.throws(
    () => normalizeProfileInput(flexibleBagInput({ nominalSizePresetKey: "8x99" })),
    /preset is invalid/
  );
  const normalized = normalizeProfileInput(
    flexibleBagInput({
      nominalSizePresetKey: null,
      nominalDimensionsCm: { lengthCm: 30.48, widthCm: 20.32 },
      flexibleBagConstraints: {
        ...flexibleBagInput().flexibleBagConstraints,
        usableOpeningWidthCm: 17,
      },
    })
  );
  assert.equal(normalized.flexibleBagConstraints.usableOpeningWidthCm, 17);
  assert.equal(normalized.internalDimensionsCm.widthCm, 17);
});

test("rejects missing flexible-bag allowances instead of silently treating them as zero", () => {
  const input = flexibleBagInput();
  input.flexibleBagConstraints.externalDimensionAllowanceCm.heightCm = null;
  assert.throws(
    () => normalizeProfileInput({ ...input, isActive: true }),
    /External height allowance must be a non-negative number/
  );
  assert.throws(
    () =>
      normalizeProfileInput(
        {
          ...flexibleBagInput({
          flexibleBagConstraints: {
            ...flexibleBagInput().flexibleBagConstraints,
            sealingAllowanceCm: "",
          },
          }),
          isActive: true,
        }
      ),
    /Bag sealing allowance must be a non-negative number/
  );
});

test("nominal preset changes invalidate verification while legacy profiles retain their fingerprint", () => {
  const legacy = normalizeProfileInput(validInput());
  const verifiedLegacy = {
    ...legacy,
    revision: 1,
    verifiedRevision: 1,
    verificationFingerprint: buildPackagingProfileFingerprint(legacy),
  };
  assert.equal(isPackagingProfileVerified(verifiedLegacy), true);

  const bag = normalizeProfileInput(flexibleBagInput());
  const verifiedBag = {
    ...bag,
    revision: 1,
    verifiedRevision: 1,
    verificationFingerprint: buildPackagingProfileFingerprint(bag),
  };
  assert.equal(isPackagingProfileVerified(verifiedBag), true);
  assert.equal(
    isPackagingProfileVerified({
      ...verifiedBag,
      nominalSizePresetKey: "10x12",
    }),
    false
  );
});

test("profile verification becomes stale when the physical configuration changes", () => {
  const normalized = normalizeProfileInput(validInput());
  const verified = {
    ...normalized,
    revision: 1,
    verifiedRevision: 1,
    verificationFingerprint: buildPackagingProfileFingerprint(normalized),
  };
  assert.equal(isPackagingProfileVerified(verified), true);

  const changed = {
    ...verified,
    externalDimensionsCm: {
      ...verified.externalDimensionsCm,
      heightCm: 13,
    },
  };
  assert.equal(isPackagingProfileVerified(changed), false);
});

test("profile creation and verification use an explicit admin confirmation", async () => {
  let savedProfile = null;
  const ProfileModel = {
    async create(input) {
      savedProfile = {
        ...input,
        _id: new mongoose.Types.ObjectId(),
        toObject() {
          return { ...this };
        },
      };
      return savedProfile;
    },
    findOne(filter) {
      return {
        lean: async () =>
          savedProfile &&
          String(savedProfile._id) === String(filter._id) &&
          savedProfile.revision === filter.revision
            ? { ...savedProfile }
            : null,
      };
    },
    async findOneAndUpdate(filter, update) {
      if (
        !savedProfile ||
        String(savedProfile._id) !== String(filter._id) ||
        savedProfile.revision !== filter.revision
      ) {
        return null;
      }
      Object.assign(savedProfile, update.$set);
      return savedProfile;
    },
  };
  const service = createShippingPackagingProfileService({
    ProfileModel,
    WarehouseModel: {
      countDocuments: async () => 1,
    },
    now: () => new Date("2026-01-01T00:00:00Z"),
  });
  const created = await service.createProfile(validInput());
  assert.equal(created.emptyPackagingWeightKg, 0.08);
  assert.equal(created.revision, 1);
  assert.equal(created.verificationStatus, "unverified");

  await assert.rejects(
    service.verifyProfile(
      created._id,
      { expectedRevision: 1, confirmation: false },
      adminId
    ),
    /Explicit confirmation/
  );
  const verified = await service.verifyProfile(
    created._id,
    { expectedRevision: 1, confirmation: true },
    adminId
  );
  assert.equal(verified.verificationStatus, "verified");
  assert.equal(verified.verifiedRevision, 1);
  assert.equal(String(verified.verifiedBy), adminId);

  const activated = await service.updateProfile(created._id, {
    ...validInput(),
    isActive: true,
    expectedRevision: 1,
  });
  assert.equal(activated.isActive, true);
  assert.equal(activated.verificationStatus, "verified");
});

test("unverified packaging profiles cannot be created or activated", async () => {
  let savedProfile = null;
  const ProfileModel = {
    async create(input) {
      savedProfile = {
        ...input,
        _id: new mongoose.Types.ObjectId("64a000000000000000000003"),
      };
      return savedProfile;
    },
    findOne(filter) {
      return {
        lean: async () =>
          savedProfile?.revision === filter.revision
            ? { ...savedProfile }
            : null,
      };
    },
    async findOneAndUpdate() {
      assert.fail("Unverified activation must not update the profile");
    },
  };
  const service = createShippingPackagingProfileService({
    ProfileModel,
    WarehouseModel: { countDocuments: async () => 1 },
  });

  await assert.rejects(
    service.createProfile({ ...validInput(), isActive: true }),
    (error) => error.code === "SHIPPING_PACKAGING_PROFILE_UNVERIFIED"
  );
  await service.createProfile(validInput());
  await assert.rejects(
    service.updateProfile(savedProfile._id, {
      ...validInput(),
      isActive: true,
      expectedRevision: 1,
    }),
    (error) => error.code === "SHIPPING_PACKAGING_PROFILE_UNVERIFIED"
  );
});

test("profile verification requires an authenticated administrator", async () => {
  const service = createShippingPackagingProfileService();
  await assert.rejects(
    service.verifyProfile(
      "64a000000000000000000003",
      { expectedRevision: 1, confirmation: true },
      "not-an-admin-id"
    ),
    (error) =>
      error.statusCode === 401 &&
      error.code === "SHIPPING_PACKAGING_ADMIN_REQUIRED"
  );
});

test("reusable polybag values require an explicitly designated verified default", async () => {
  const normalized = normalizeProfileInput(
    flexibleBagInput({ nominalSizePresetKey: "10x12" })
  );
  const verifiedProfile = {
    ...normalized,
    isDefaultForSize: true,
    revision: 1,
    verifiedRevision: 1,
    verificationFingerprint: buildPackagingProfileFingerprint(normalized),
  };
  const unverifiedProfile = {
    ...normalizeProfileInput(
      flexibleBagInput({
        code: "BAG-8X12-UNVERIFIED",
        name: "Unverified envelope",
        flexibleBagConstraints: {
          ...flexibleBagInput().flexibleBagConstraints,
          usableOpeningWidthCm: 99,
        },
        nominalSizePresetKey: "10x12",
      })
    ),
    revision: 1,
  };
  const service = createShippingPackagingProfileService({
    ProfileModel: {
      find(filter) {
        assert.deepEqual(filter, {
          type: "courier_bag",
          geometry: "flexible_bag",
          isDefaultForSize: true,
          nominalSizePresetKey: { $in: ["6x8", "10x12", "12x16", "16x20"] },
          archivedAt: null,
        });
        return {
          sort() {
            return this;
          },
          lean: async () => [unverifiedProfile, verifiedProfile],
        };
      },
    },
  });
  const presets = await service.listReusablePolybagPresetMeasurements();
  const preset = presets.find((entry) => entry.key === "10x12");

  assert.deepEqual(preset.reusableMeasurements.flexibleBagConstraints, {
    usableOpeningWidthCm: 18,
    usableBagLengthCm: 28,
    sealingAllowanceCm: 2,
    maximumFillThicknessCm: 3,
    maximumGirthCm: 80,
    externalDimensionAllowanceCm: {
      lengthCm: 1,
      widthCm: 1,
      heightCm: 0.5,
    },
  });
  assert.equal(
    presets.find((entry) => entry.key === "6x8").reusableMeasurements,
    null
  );
});

test("designates only an unchanged verified polybag and advances its verification revision", async () => {
  const normalized = normalizeProfileInput(
    flexibleBagInput({ nominalSizePresetKey: "10x12" })
  );
  const current = {
    ...normalized,
    _id: new mongoose.Types.ObjectId("64a000000000000000000041"),
    isDefaultForSize: false,
    revision: 1,
    verifiedRevision: 1,
    verificationFingerprint: buildPackagingProfileFingerprint(normalized),
    verifiedAt: new Date("2026-01-01T00:00:00.000Z"),
    verifiedBy: new mongoose.Types.ObjectId(adminId),
    archivedAt: null,
  };
  const ProfileModel = {
    findOne(filter) {
      return {
        lean: async () =>
          filter._id && String(filter._id) === String(current._id)
            ? { ...current }
            : null,
      };
    },
    async findOneAndUpdate(filter, update) {
      if (String(filter._id) !== String(current._id)) return null;
      Object.assign(current, update.$set);
      return { ...current };
    },
  };
  const service = createShippingPackagingProfileService({
    ProfileModel,
    WarehouseModel: { countDocuments: async () => 1 },
  });

  const updated = await service.updateProfile(current._id, {
    ...flexibleBagInput({ nominalSizePresetKey: "10x12" }),
    isDefaultForSize: true,
    expectedRevision: 1,
  });

  assert.equal(updated.isDefaultForSize, true);
  assert.equal(updated.revision, 2);
  assert.equal(updated.verifiedRevision, 2);
  assert.equal(isPackagingProfileVerified(updated), true);
});

test("reusable specifications include only current verified profiles", async () => {
  const profile = {
    ...normalizeProfileInput(validInput()),
    _id: new mongoose.Types.ObjectId("64a000000000000000000021"),
    revision: 3,
    verifiedRevision: 3,
    archivedAt: null,
  };
  profile.verificationFingerprint =
    buildPackagingProfileFingerprint(profile);
  const staleProfile = {
    ...profile,
    _id: new mongoose.Types.ObjectId("64a000000000000000000022"),
    revision: 4,
  };
  const service = createShippingPackagingProfileService({
    ProfileModel: {
      find(filter) {
        assert.deepEqual(filter, { archivedAt: null });
        return {
          sort() {
            return this;
          },
          lean: async () => [profile, staleProfile],
        };
      },
    },
  });

  const specifications = await service.listVerifiedSpecifications();

  assert.deepEqual(
    specifications.map((entry) => String(entry._id)),
    [String(profile._id)]
  );
  assert.equal(specifications[0].verificationStatus, "verified");
});

test("profile edit and verification reject stale revisions", async () => {
  const current = {
    ...normalizeProfileInput(validInput()),
    _id: new mongoose.Types.ObjectId("64a000000000000000000003"),
    revision: 2,
    verificationFingerprint: null,
    verifiedRevision: null,
    verifiedAt: null,
    verifiedBy: null,
  };
  const ProfileModel = {
    findOne() {
      return { lean: async () => null };
    },
    async findOneAndUpdate() {
      return null;
    },
  };
  const service = createShippingPackagingProfileService({
    ProfileModel,
    WarehouseModel: { countDocuments: async () => 1 },
  });
  await assert.rejects(
    service.updateProfile(current._id, {
      ...validInput(),
      expectedRevision: 1,
    }),
    (error) => error.code === "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
  );
});
