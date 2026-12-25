const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  buildPackagingProfileFingerprint,
  createShippingPackagingProfileService,
  isPackagingProfileVerified,
  normalizeProfileInput,
} = require("../src/modules/shipping/shipping_packaging_profile_service");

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
    maxPayloadWeightGrams: 5000.001,
  });
  assert.equal(decimal.maxPayloadWeightKg, 5.000001);

  assert.throws(
    () => normalizeProfileInput({
      ...validInput(),
      maxPayloadWeightGrams: 5000.0001,
    }),
    /up to 3 decimal/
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
