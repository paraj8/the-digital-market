const crypto = require("node:crypto");
const mongoose = require("mongoose");
const ShippingPackagingProfile = require(
  "./shipping_packaging_profile_model"
);
const Warehouse = require("../warehouses/warehouse_model");
const { normalizeCompatibilityClass } = require(
  "./shipping_packing_policy"
);

const PROFILE_TYPES = ["carton", "courier_bag", "other"];
const ROTATION_POLICIES = ["fixed", "base", "any_orthogonal"];

const createProfileError = (message, statusCode = 400, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code || "SHIPPING_PACKAGING_PROFILE_INVALID";
  return error;
};

const parseBoolean = (value, label) => {
  if (typeof value !== "boolean") {
    throw createProfileError(`${label} must be a boolean.`);
  }
  return value;
};

const parsePositive = (value, label) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw createProfileError(`${label} must be a positive number.`);
  }
  return parsed;
};

const normalizeWeightGrams = (value, label) => {
  if (
    typeof value !== "number" &&
    typeof value !== "string"
  ) {
    throw createProfileError(`${label} must be a positive number.`);
  }
  const text = String(value).trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,3})?$/.test(text)) {
    throw createProfileError(
      `${label} must be a positive whole gram or decimal with up to 3 decimal places.`
    );
  }
  const grams = Number(text);
  if (!Number.isFinite(grams) || grams <= 0) {
    throw createProfileError(`${label} must be a positive number.`);
  }
  return grams;
};

const gramsToKg = (grams) =>
  Number((grams / 1000).toFixed(6));

const normalizeDimensions = (value, label) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw createProfileError(`${label} are required.`);
  }
  const dimensions = {
    lengthCm: parsePositive(value.lengthCm, `${label} length`),
    widthCm: parsePositive(value.widthCm, `${label} width`),
    heightCm: parsePositive(value.heightCm, `${label} height`),
  };
  if (Object.values(dimensions).some((dimension) => dimension > 10000)) {
    throw createProfileError(`${label} must not exceed 10000 cm.`);
  }
  return dimensions;
};

const normalizeObjectIds = (value, label) => {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
    throw createProfileError(`${label} must contain 1 to 100 entries.`);
  }
  const ids = value.map((entry) => String(entry));
  if (
    ids.some((id) => !mongoose.isValidObjectId(id)) ||
    new Set(ids).size !== ids.length
  ) {
    throw createProfileError(`${label} contains an invalid or duplicate ID.`);
  }
  return ids.map((id) => new mongoose.Types.ObjectId(id));
};

const normalizeClasses = (value) => {
  if (!Array.isArray(value) || value.length > 50) {
    throw createProfileError("Compatible packing classes are invalid.");
  }
  const classes = value.map(normalizeCompatibilityClass);
  if (new Set(classes).size !== classes.length) {
    throw createProfileError("Compatible packing classes must be unique.");
  }
  return classes;
};

const normalizeProfileInput = (input) => {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw createProfileError("Packaging profile input is invalid.");
  }
  const type = input.type;
  if (!PROFILE_TYPES.includes(type)) {
    throw createProfileError("Packaging type is invalid.");
  }
  if (!ROTATION_POLICIES.includes(input.rotationPolicy)) {
    throw createProfileError("Packaging rotation policy is invalid.");
  }
  const stackingAllowed = parseBoolean(
    input.stackingAllowed,
    "Stacking permission"
  );
  const allowSingleItemPacking =
    input.allowSingleItemPacking === undefined
      ? true
      : parseBoolean(
          input.allowSingleItemPacking,
          "Single-item packing permission"
        );
  const emptyPackagingWeightKg =
    input.emptyPackagingWeightGrams !== undefined
      ? gramsToKg(normalizeWeightGrams(
          input.emptyPackagingWeightGrams,
          "Empty packaging weight"
        ))
      : parsePositive(
          input.emptyPackagingWeightKg,
          "Empty packaging weight"
        );
  const maxPayloadWeightKg =
    input.maxPayloadWeightGrams !== undefined
      ? gramsToKg(normalizeWeightGrams(
          input.maxPayloadWeightGrams,
          "Maximum payload weight"
        ))
      : parsePositive(input.maxPayloadWeightKg, "Maximum payload weight");
  if (emptyPackagingWeightKg > 1000 || maxPayloadWeightKg > 100000) {
    throw createProfileError("Packaging weights exceed supported limits.");
  }
  const code = String(input.code ?? "").trim().toUpperCase();
  const name = String(input.name ?? "").trim();
  if (!/^[A-Z0-9][A-Z0-9_-]{1,47}$/.test(code)) {
    throw createProfileError(
      "Profile code must be 2-48 letters, numbers, hyphens, or underscores."
    );
  }
  if (!name || name.length > 120) {
    throw createProfileError("Profile name must contain 1-120 characters.");
  }
  if (
    input.isActive !== undefined &&
    typeof input.isActive !== "boolean"
  ) {
    throw createProfileError("Profile active status must be a boolean.");
  }
  const internalDimensionsCm = normalizeDimensions(
    input.internalDimensionsCm,
    "Internal dimensions"
  );
  const externalDimensionsCm = normalizeDimensions(
    input.externalDimensionsCm,
    "External dimensions"
  );
  if (
    internalDimensionsCm.lengthCm > externalDimensionsCm.lengthCm ||
    internalDimensionsCm.widthCm > externalDimensionsCm.widthCm ||
    internalDimensionsCm.heightCm > externalDimensionsCm.heightCm
  ) {
    throw createProfileError(
      "Internal usable dimensions cannot exceed the external shipping dimensions."
    );
  }
  return {
    code,
    name,
    type,
    internalDimensionsCm,
    externalDimensionsCm,
    emptyPackagingWeightKg,
    maxPayloadWeightKg,
    warehouseIds: normalizeObjectIds(
      input.warehouseIds,
      "Warehouse availability"
    ),
    compatiblePackingClasses: normalizeClasses(
      input.compatiblePackingClasses ?? []
    ),
    allowSingleItemPacking,
    rotationPolicy: input.rotationPolicy,
    stackingAllowed,
    isActive: input.isActive === true,
  };
};

const profileConfiguration = (profile) => ({
  type: profile.type,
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
  warehouseIds: profile.warehouseIds
    .map(String)
    .sort(),
  compatiblePackingClasses: [...profile.compatiblePackingClasses].sort(),
  allowSingleItemPacking: profile.allowSingleItemPacking !== false,
  rotationPolicy: profile.rotationPolicy,
  stackingAllowed: profile.stackingAllowed === true,
});

const buildPackagingProfileFingerprint = (profile) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify(profileConfiguration(profile)))
    .digest("hex");

const isPackagingProfileVerified = (profile) =>
  Number.isInteger(Number(profile.verifiedRevision)) &&
  Number(profile.verifiedRevision) === Number(profile.revision) &&
  profile.verificationFingerprint ===
    buildPackagingProfileFingerprint(profile);

const shapeProfile = (profile) => {
  const value = profile?.toObject ? profile.toObject() : profile;
  return {
    ...value,
    status: value.archivedAt
      ? "archived"
      : isPackagingProfileVerified(value)
        ? value.isActive
          ? "active"
          : "verified_inactive"
        : "unverified",
    verificationStatus: isPackagingProfileVerified(value)
      ? "verified"
      : "unverified",
  };
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const createShippingPackagingProfileService = ({
  ProfileModel = ShippingPackagingProfile,
  WarehouseModel = Warehouse,
  now = () => new Date(),
} = {}) => {
  const assertWarehousesActive = async (warehouseIds) => {
    const activeCount = await WarehouseModel.countDocuments({
      _id: { $in: warehouseIds },
      isActive: true,
    });
    if (activeCount !== warehouseIds.length) {
      throw createProfileError(
        "Every packaging profile warehouse must be active.",
        409,
        "SHIPPING_PACKAGING_WAREHOUSE_INVALID"
      );
    }
  };

  const listProfiles = async (query = {}) => {
    const page = Number(query.page ?? 1);
    const limit = Number(query.limit ?? 20);
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    ) {
      throw createProfileError("Pagination values are invalid.");
    }
    const filter = {};
    const conditions = [];
    const search = String(query.search ?? "").trim();
    if (search) {
      const expression = new RegExp(escapeRegex(search), "i");
      filter.archivedAt = null;
      conditions.push({ $or: [
        { code: expression },
        { name: expression },
        { compatiblePackingClasses: expression },
      ] });
    }
    if (query.type) {
      if (!PROFILE_TYPES.includes(query.type)) {
        throw createProfileError("Packaging type filter is invalid.");
      }
      filter.type = query.type;
    }
    if (query.warehouseId) {
      if (!mongoose.isValidObjectId(String(query.warehouseId))) {
        throw createProfileError("Warehouse filter is invalid.");
      }
      filter.warehouseIds = new mongoose.Types.ObjectId(
        String(query.warehouseId)
      );
    }
    if (query.status === "active") {
      filter.isActive = true;
      filter.archivedAt = null;
    } else if (query.status === "inactive") {
      filter.isActive = false;
      filter.archivedAt = null;
    } else if (query.status === "archived") {
      filter.archivedAt = { $ne: null };
    } else if (query.status === "needs_reverification") {
      filter.archivedAt = null;
      conditions.push({
        $or: [
          { verifiedRevision: null },
          { $expr: { $ne: ["$verifiedRevision", "$revision"] } },
          { verificationFingerprint: null },
        ],
      });
    }
    else if (query.status === "verified") {
      conditions.push({
        $expr: { $eq: ["$verifiedRevision", "$revision"] },
        verificationFingerprint: { $type: "string" },
      });
    } else if (query.status === "unverified") {
      filter.archivedAt = null;
      conditions.push({
        $or: [
          { verifiedRevision: null },
          { $expr: { $ne: ["$verifiedRevision", "$revision"] } },
        ],
      });
    } else if (query.status && query.status !== "all") {
      throw createProfileError("Profile status filter is invalid.");
    }
    if (conditions.length > 0) filter.$and = conditions;

    const [records, total] = await Promise.all([
      ProfileModel.find(filter)
        .sort({ name: 1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      ProfileModel.countDocuments(filter),
    ]);
    return {
      records: records.map(shapeProfile),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  };

  const createProfile = async (input) => {
    const profile = normalizeProfileInput(input);
    if (profile.isActive) {
      throw createProfileError(
        "A packaging profile must be verified before it can be activated.",
        409,
        "SHIPPING_PACKAGING_PROFILE_UNVERIFIED"
      );
    }
    await assertWarehousesActive(profile.warehouseIds);
    try {
      const created = await ProfileModel.create({
        ...profile,
        revision: 1,
        verificationFingerprint: null,
        verifiedRevision: null,
        verifiedAt: null,
        verifiedBy: null,
      });
      return shapeProfile(created);
    } catch (error) {
      if (error?.code === 11000) {
        throw createProfileError(
          "A packaging profile already uses this code.",
          409,
          "SHIPPING_PACKAGING_PROFILE_CODE_CONFLICT"
        );
      }
      throw error;
    }
  };

  const updateProfile = async (id, input) => {
    if (!mongoose.isValidObjectId(String(id))) {
      throw createProfileError("Packaging profile ID is invalid.");
    }
    const expectedRevision = Number(input?.expectedRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      throw createProfileError("An expected profile revision is required.");
    }
    const next = normalizeProfileInput(input);
    await assertWarehousesActive(next.warehouseIds);
    const current = await ProfileModel.findOne({
      _id: id,
      revision: expectedRevision,
    }).lean();
    if (!current) {
      throw createProfileError(
        "The profile changed after it was loaded. Reload before saving.",
        409,
        "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
      );
    }
    const preserveVerification =
      buildPackagingProfileFingerprint(current) ===
      buildPackagingProfileFingerprint(next);
    if (
      next.isActive &&
      (!preserveVerification || !isPackagingProfileVerified(current))
    ) {
      throw createProfileError(
        "A packaging profile must be verified before it can be activated. Deactivate it before changing its verified packing configuration.",
        409,
        "SHIPPING_PACKAGING_PROFILE_UNVERIFIED"
      );
    }
    const nextRevision = expectedRevision + 1;
    const update = {
      $set: {
        ...next,
        revision: nextRevision,
        ...(preserveVerification
          ? {
              verificationFingerprint: current.verificationFingerprint,
              verifiedRevision: current.verifiedRevision === expectedRevision
                ? nextRevision
                : null,
              verifiedAt: current.verifiedAt,
              verifiedBy: current.verifiedBy,
            }
          : {
              verificationFingerprint: null,
              verifiedRevision: null,
              verifiedAt: null,
              verifiedBy: null,
            }),
      },
    };
    const updated = await ProfileModel.findOneAndUpdate(
      { _id: id, revision: expectedRevision },
      update,
      { new: true, runValidators: true }
    );
    if (!updated) {
      throw createProfileError(
        "The profile changed while it was being saved. Reload before saving.",
        409,
        "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
      );
    }
    return shapeProfile(updated);
  };

  const verifyProfile = async (id, input, adminUserId) => {
    if (!mongoose.isValidObjectId(String(id))) {
      throw createProfileError("Packaging profile ID is invalid.");
    }
    if (input?.confirmation !== true) {
      throw createProfileError(
        "Explicit confirmation is required to verify a packaging profile."
      );
    }
    const expectedRevision = Number(input.expectedRevision);
    if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
      throw createProfileError("An expected profile revision is required.");
    }
    if (!mongoose.isValidObjectId(String(adminUserId))) {
      throw createProfileError(
        "An authenticated administrator is required to verify a profile.",
        401,
        "SHIPPING_PACKAGING_ADMIN_REQUIRED"
      );
    }
    const current = await ProfileModel.findOne({
      _id: id,
      revision: expectedRevision,
    }).lean();
    if (!current) {
      throw createProfileError(
        "The profile changed after it was loaded. Reload before verifying.",
        409,
        "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
      );
    }
    const fingerprint = buildPackagingProfileFingerprint(current);
    const updated = await ProfileModel.findOneAndUpdate(
      { _id: id, revision: expectedRevision },
      {
        $set: {
          verificationFingerprint: fingerprint,
          verifiedRevision: expectedRevision,
          verifiedAt: now(),
          verifiedBy: new mongoose.Types.ObjectId(String(adminUserId)),
        },
      },
      { new: true, runValidators: true }
    );
    if (!updated) {
      throw createProfileError(
        "The profile changed while verification was being saved. Reload and verify again.",
        409,
        "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
      );
    }
    return shapeProfile(updated);
  };

  const duplicateProfile = async (id, adminUserId) => {
    if (!mongoose.isValidObjectId(String(id))) {
      throw createProfileError("Packaging profile ID is invalid.");
    }
    if (!mongoose.isValidObjectId(String(adminUserId))) {
      throw createProfileError(
        "An authenticated administrator is required to duplicate a profile.",
        401,
        "SHIPPING_PACKAGING_ADMIN_REQUIRED"
      );
    }
    const current = await ProfileModel.findById(id).lean();
    if (!current) {
      throw createProfileError("Packaging profile was not found.", 404);
    }
    const base = `${current.code}-COPY`.slice(0, 48);
    let code = base;
    let suffix = 2;
    while (await ProfileModel.exists({ code })) {
      code = `${base.slice(0, 43)}-${suffix}`.slice(0, 48);
      suffix += 1;
      if (suffix > 1000) {
        throw createProfileError("A unique duplicate code could not be generated.");
      }
    }
    const duplicated = await ProfileModel.create({
      code,
      name: `${current.name} copy`.slice(0, 120),
      type: current.type,
      internalDimensionsCm: current.internalDimensionsCm,
      externalDimensionsCm: current.externalDimensionsCm,
      emptyPackagingWeightKg: current.emptyPackagingWeightKg,
      maxPayloadWeightKg: current.maxPayloadWeightKg,
      warehouseIds: current.warehouseIds,
      compatiblePackingClasses: current.compatiblePackingClasses,
      allowSingleItemPacking: current.allowSingleItemPacking,
      rotationPolicy: current.rotationPolicy,
      stackingAllowed: current.stackingAllowed,
      isActive: false,
      revision: 1,
      verificationFingerprint: null,
      verifiedRevision: null,
      verifiedAt: null,
      verifiedBy: null,
      archivedAt: null,
      archivedBy: null,
    });
    return shapeProfile(duplicated);
  };

  const archiveProfile = async (id, adminUserId) => {
    if (!mongoose.isValidObjectId(String(id))) {
      throw createProfileError("Packaging profile ID is invalid.");
    }
    if (!mongoose.isValidObjectId(String(adminUserId))) {
      throw createProfileError(
        "An authenticated administrator is required to archive a profile.",
        401,
        "SHIPPING_PACKAGING_ADMIN_REQUIRED"
      );
    }
    const updated = await ProfileModel.findOneAndUpdate(
      { _id: id, archivedAt: null },
      {
        $set: {
          isActive: false,
          archivedAt: now(),
          archivedBy: new mongoose.Types.ObjectId(String(adminUserId)),
        },
      },
      { new: true, runValidators: true }
    );
    if (!updated) {
      throw createProfileError("Packaging profile was not found or is already archived.", 404);
    }
    return shapeProfile(updated);
  };

  return {
    listProfiles,
    createProfile,
    updateProfile,
    verifyProfile,
    duplicateProfile,
    archiveProfile,
  };
};

const defaultService = createShippingPackagingProfileService();

module.exports = {
  buildPackagingProfileFingerprint,
  createShippingPackagingProfileService,
  isPackagingProfileVerified,
  normalizeProfileInput,
  ...defaultService,
};
