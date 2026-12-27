const mongoose = require("mongoose");
const ShippingPackagingProfile = require(
  "./shipping_packaging_profile_model"
);
const Product = require("../products/products_model");
const ShippingQuote = require("./shipping_quote_model");
const Warehouse = require("../warehouses/warehouse_model");
const { runMongoTransaction } = require(
  "../../services/mongo_transaction_service"
);
const { getEffectivePackingPolicy } = require(
  "./shipping_packing_policy"
);
const { isPackagingTypeCompatible } = require(
  "./effective_packaging_configuration"
);
const {
  buildPackagingProfileFingerprint,
  isPackagingProfileComplete,
  isPackagingProfileVerified,
} = require("./shipping_packaging_profile_verification");
const {
  normalizeCompatibilityClass,
  normalizeShippingClass,
} = require(
  "./shipping_packing_policy"
);
const { getPolybagPreset, listPolybagPresets } = require(
  "./shipping_polybag_presets"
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

const parseOptionalPositive = (value, label, allowIncomplete) => {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "string" && !value.trim())
  ) {
    if (allowIncomplete) return null;
    throw createProfileError(`${label} must be a positive number.`);
  }
  return parsePositive(value, label);
};

const parseOptionalNonNegative = (value, label, allowIncomplete) => {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "string" && !value.trim())
  ) {
    if (allowIncomplete) return null;
    throw createProfileError(`${label} must be a non-negative number.`);
  }
  return parseNonNegative(value, label);
};

const parseNonNegative = (value, label) => {
  if (
    value === null ||
    value === undefined ||
    typeof value === "boolean" ||
    (typeof value === "string" && !value.trim())
  ) {
    throw createProfileError(`${label} must be a non-negative number.`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw createProfileError(`${label} must be a non-negative number.`);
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

const normalizeDimensions = (value, label, allowIncomplete = false) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    if (allowIncomplete) return null;
    throw createProfileError(`${label} are required.`);
  }
  const dimensions = {
    lengthCm: parseOptionalPositive(
      value.lengthCm,
      `${label} length`,
      allowIncomplete
    ),
    widthCm: parseOptionalPositive(
      value.widthCm,
      `${label} width`,
      allowIncomplete
    ),
    heightCm: parseOptionalPositive(
      value.heightCm,
      `${label} height`,
      allowIncomplete
    ),
  };
  if (
    Object.values(dimensions).some(
      (dimension) => dimension !== null && dimension > 10000
    )
  ) {
    throw createProfileError(`${label} must not exceed 10000 cm.`);
  }
  return dimensions;
};

const normalizeObjectIds = (value, label, allowEmpty = false) => {
  if (
    !Array.isArray(value) ||
    (!allowEmpty && value.length === 0) ||
    value.length > 100
  ) {
    throw createProfileError(
      `${label} must contain ${allowEmpty ? "0 to" : "1 to"} 100 entries.`
    );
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
  if (
    input.isActive !== undefined &&
    typeof input.isActive !== "boolean"
  ) {
    throw createProfileError("Profile active status must be a boolean.");
  }
  const isActive = input.isActive === true;
  const allowIncomplete = !isActive;
  const emptyPackagingWeightKg =
    input.emptyPackagingWeightGrams !== undefined &&
    input.emptyPackagingWeightGrams !== null &&
    input.emptyPackagingWeightGrams !== ""
      ? gramsToKg(normalizeWeightGrams(
          input.emptyPackagingWeightGrams,
          "Empty packaging weight"
        ))
      : parseOptionalPositive(
          input.emptyPackagingWeightKg,
          "Empty packaging weight",
          allowIncomplete
        );
  const maxPayloadWeightKg =
    input.maxPayloadWeightGrams !== undefined &&
    input.maxPayloadWeightGrams !== null &&
    input.maxPayloadWeightGrams !== ""
      ? gramsToKg(normalizeWeightGrams(
          input.maxPayloadWeightGrams,
          "Maximum payload weight"
        ))
      : parseOptionalPositive(
          input.maxPayloadWeightKg,
          "Maximum payload weight",
          allowIncomplete
        );
  if (
    (emptyPackagingWeightKg !== null && emptyPackagingWeightKg > 1000) ||
    (maxPayloadWeightKg !== null && maxPayloadWeightKg > 100000)
  ) {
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
  const geometry = input.geometry ?? "rigid";
  if (!["rigid", "flexible_bag"].includes(geometry)) {
    throw createProfileError("Packaging geometry is invalid.");
  }
  const presetKey = input.nominalSizePresetKey ?? null;
  const preset = presetKey ? getPolybagPreset(presetKey) : null;
  if (presetKey && !preset) {
    throw createProfileError("The nominal polybag size preset is invalid.");
  }
  if (
    presetKey &&
    (type !== "courier_bag" || geometry !== "flexible_bag")
  ) {
    throw createProfileError(
      "A nominal polybag size can only be used with flexible envelope packaging."
    );
  }
  let nominalDimensionsCm = preset?.nominalDimensionsCm ?? null;
  if (!preset && input.nominalDimensionsCm != null) {
    if (type !== "courier_bag" || geometry !== "flexible_bag") {
      throw createProfileError(
        "Nominal dimensions are only valid for flexible envelope packaging."
      );
    }
    const nominal = input.nominalDimensionsCm;
    if (!nominal || typeof nominal !== "object" || Array.isArray(nominal)) {
      throw createProfileError("Nominal polybag dimensions are invalid.");
    }
    nominalDimensionsCm = {
      lengthCm: parseOptionalPositive(
        nominal.lengthCm,
        "Nominal bag length",
        allowIncomplete
      ),
      widthCm: parseOptionalPositive(
        nominal.widthCm,
        "Nominal bag width",
        allowIncomplete
      ),
    };
    if (Object.values(nominalDimensionsCm).some((dimension) => dimension > 10000)) {
      throw createProfileError("Nominal polybag dimensions exceed supported limits.");
    }
  }
  let flexibleBagConstraints = null;
  let internalDimensionsCm;
  let externalDimensionsCm;
  if (geometry === "flexible_bag") {
    if (type !== "courier_bag") {
      throw createProfileError(
        "Flexible-bag geometry is only valid for courier bags."
      );
    }
    const raw = input.flexibleBagConstraints;
    if (
      raw != null &&
      (typeof raw !== "object" || Array.isArray(raw))
    ) {
      throw createProfileError(
        "Flexible-bag constraints are invalid."
      );
    }
    const allowance = raw?.externalDimensionAllowanceCm;
    if (
      allowance != null &&
      (typeof allowance !== "object" || Array.isArray(allowance))
    ) {
      throw createProfileError("External-dimension allowances are invalid.");
    }
    if (raw) {
      flexibleBagConstraints = {
        usableOpeningWidthCm: parseOptionalPositive(
          raw.usableOpeningWidthCm,
          "Usable bag opening width",
          allowIncomplete
        ),
        usableBagLengthCm: parseOptionalPositive(
          raw.usableBagLengthCm,
          "Usable bag length",
          allowIncomplete
        ),
        sealingAllowanceCm: parseOptionalNonNegative(
          raw.sealingAllowanceCm,
          "Bag sealing allowance",
          allowIncomplete
        ),
        maximumFillThicknessCm: parseOptionalPositive(
          raw.maximumFillThicknessCm,
          "Maximum bag fill thickness",
          allowIncomplete
        ),
        maximumGirthCm: parseOptionalPositive(
          raw.maximumGirthCm,
          "Maximum bag girth",
          allowIncomplete
        ),
        externalDimensionAllowanceCm: allowance
          ? {
              lengthCm: parseOptionalNonNegative(
                allowance.lengthCm,
                "External length allowance",
                allowIncomplete
              ),
              widthCm: parseOptionalNonNegative(
                allowance.widthCm,
                "External width allowance",
                allowIncomplete
              ),
              heightCm: parseOptionalNonNegative(
                allowance.heightCm,
                "External height allowance",
                allowIncomplete
              ),
            }
          : allowIncomplete
            ? null
            : (() => {
                throw createProfileError(
                  "Measured external-dimension allowances are required."
                );
              })(),
      };
    }
    const sumIfKnown = (left, right) =>
      Number.isFinite(left) && Number.isFinite(right) ? left + right : null;
    internalDimensionsCm = {
      lengthCm: flexibleBagConstraints?.usableBagLengthCm ?? null,
      widthCm: flexibleBagConstraints?.usableOpeningWidthCm ?? null,
      heightCm: flexibleBagConstraints?.maximumFillThicknessCm ?? null,
    };
    externalDimensionsCm = {
      lengthCm: sumIfKnown(
        flexibleBagConstraints?.usableBagLengthCm,
        flexibleBagConstraints?.externalDimensionAllowanceCm?.lengthCm
      ),
      widthCm: sumIfKnown(
        flexibleBagConstraints?.usableOpeningWidthCm,
        flexibleBagConstraints?.externalDimensionAllowanceCm?.widthCm
      ),
      heightCm: sumIfKnown(
        flexibleBagConstraints?.maximumFillThicknessCm,
        flexibleBagConstraints?.externalDimensionAllowanceCm?.heightCm
      ),
    };
    if (
      Object.values(externalDimensionsCm).some(
        (dimension) => dimension !== null && dimension > 10000
      )
    ) {
      throw createProfileError(
        "Measured flexible-bag dimensions exceed supported limits."
      );
    }
  } else {
    internalDimensionsCm = normalizeDimensions(
      input.internalDimensionsCm,
      "Internal dimensions",
      allowIncomplete
    );
    externalDimensionsCm = normalizeDimensions(
      input.externalDimensionsCm,
      "External dimensions",
      allowIncomplete
    );
    if (
      internalDimensionsCm &&
      externalDimensionsCm &&
      ["lengthCm", "widthCm", "heightCm"].some(
        (key) =>
          internalDimensionsCm[key] !== null &&
          externalDimensionsCm[key] !== null &&
          internalDimensionsCm[key] > externalDimensionsCm[key]
      )
    ) {
      throw createProfileError(
        "Internal usable dimensions cannot exceed the external shipping dimensions."
      );
    }
  }
  return {
    code,
    name,
    type,
    geometry,
    flexibleBagConstraints,
    nominalSizePresetKey: preset?.key ?? null,
    nominalDimensionsCm,
    internalDimensionsCm,
    externalDimensionsCm,
    emptyPackagingWeightKg,
    maxPayloadWeightKg,
    warehouseIds: normalizeObjectIds(
      input.warehouseIds,
      "Warehouse availability",
      allowIncomplete
    ),
    compatiblePackingClasses: normalizeClasses(
      input.compatiblePackingClasses ?? []
    ),
    allowSingleItemPacking,
    rotationPolicy: input.rotationPolicy,
    stackingAllowed,
    isActive,
    isDefaultForSize: input.isDefaultForSize === true,
  };
};

const shapeProfile = (profile) => {
  const value = profile?.toObject ? profile.toObject() : profile;
  const verified = isPackagingProfileVerified(value);
  return {
    ...value,
    isDefaultForSize: value.isDefaultForSize === true,
    isVerified: verified,
    status: value.archivedAt
      ? "archived"
      : verified
        ? value.isActive
          ? "active"
          : "verified_inactive"
        : "unverified",
    verificationStatus: verified
      ? "verified"
      : "unverified",
  };
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const buildAssignedProductsPipeline = ({
  profileId,
  isDefault,
  search,
  page,
  limit,
}) => {
  const expression = search ? new RegExp(escapeRegex(search), "i") : null;
  const conditions = [];
  if (!isDefault) {
    conditions.push({
      $or: [
          { packagingProfileId: profileId },
          {
            variants: {
              $elemMatch: {
                packagingProfileOverride: true,
                packagingProfileId: profileId,
              },
            },
          },
        ],
    });
  }
  if (expression) {
    conditions.push({
      $or: [
        { title: expression },
        { sku: expression },
        { "variants.sku": expression },
      ],
    });
  }
  const variantRows = {
    $map: {
      input: {
        $filter: {
          input: { $ifNull: ["$variants", []] },
          as: "variant",
          cond: {
            $and: [
              { $eq: ["$$variant.packagingProfileOverride", true] },
              { $eq: ["$$variant.packagingProfileId", profileId] },
            ],
          },
        },
      },
      as: "variant",
      in: {
        variantId: "$$variant._id",
        variantAttributes: "$$variant.attributes",
        sku: "$$variant.sku",
        compatibilityClass: {
          $ifNull: [
            "$$variant.packingPolicy.compatibilityClass",
            "$packingPolicy.compatibilityClass",
          ],
        },
        assignmentType: "variant_override",
      },
    },
  };
  const rows = [
    {
      $match: conditions.length ? { $and: conditions } : {},
    },
    {
      $addFields: {
        _assignmentRows: {
          $concatArrays: [
            {
              $cond: [
                { $eq: ["$packagingProfileId", profileId] },
                [
                  {
                    variantId: null,
                    variantAttributes: null,
                    sku: "$sku",
                    compatibilityClass:
                      "$packingPolicy.compatibilityClass",
                    assignmentType: "direct",
                  },
                ],
                [],
              ],
            },
            {
              $cond: [
                {
                  $and: [
                    { $eq: [isDefault, true] },
                    { $eq: [{ $ifNull: ["$packagingProfileId", null] }, null] },
                    { $eq: [{ $ifNull: ["$packagingType", null] }, null] },
                  ],
                },
                [
                  {
                    variantId: null,
                    variantAttributes: null,
                    sku: "$sku",
                    compatibilityClass:
                      "$packingPolicy.compatibilityClass",
                    assignmentType: "inherited",
                  },
                ],
                [],
              ],
            },
            variantRows,
          ],
        },
      },
    },
    { $unwind: "$_assignmentRows" },
    {
      $project: {
        _id: 0,
        productId: { $toString: "$_id" },
        title: "$title",
        sku: "$_assignmentRows.sku",
        imageUrl: { $ifNull: [{ $arrayElemAt: ["$images.url", 0] }, ""] },
        productStatus: {
          $cond: [{ $eq: ["$isActive", true] }, "active", "inactive"],
        },
        variantId: {
          $cond: [
            { $eq: ["$_assignmentRows.variantId", null] },
            null,
            { $toString: "$_assignmentRows.variantId" },
          ],
        },
        variantAttributes: "$_assignmentRows.variantAttributes",
        compatibilityClass: "$_assignmentRows.compatibilityClass",
        assignmentType: "$_assignmentRows.assignmentType",
      },
    },
    { $sort: { title: 1, sku: 1, productId: 1, variantId: 1 } },
    {
      $facet: {
        records: [{ $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: "count" }],
        countsByType: [
          { $group: { _id: "$assignmentType", count: { $sum: 1 } } },
        ],
      },
    },
  ];
  return rows;
};

const createShippingPackagingProfileService = (options = {}) => {
  const ProfileModel = options.ProfileModel || ShippingPackagingProfile;
  const ProductModel =
    options.ProductModel || (options.ProfileModel ? null : Product);
  const QuoteModel =
    options.QuoteModel || (options.ProfileModel ? null : ShippingQuote);
  const WarehouseModel = options.WarehouseModel || Warehouse;
  const transactionRunner =
    options.transactionRunner ||
    (options.ProfileModel
      ? async (operation) => operation(null)
      : runMongoTransaction);
  const now = options.now || (() => new Date());
  const withSession = (query, session) =>
    session ? query.session(session) : query;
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

  const invalidateUnconsumedQuotes = async (
    { warehouseIds = [], profileIds = [], productIds = [] },
    session
  ) => {
    const alternatives = [];
    if (warehouseIds.length > 0) {
      alternatives.push({
        "allocations.warehouse.warehouseId": {
          $in: warehouseIds.map((value) =>
            new mongoose.Types.ObjectId(String(value))
          ),
        },
      });
    }
    if (profileIds.length > 0) {
      alternatives.push({
        "packagePlan.packages.packagingProfileSnapshot.profileId": {
          $in: profileIds.map((value) =>
            new mongoose.Types.ObjectId(String(value))
          ),
        },
      });
    }
    if (productIds.length > 0) {
      const ids = productIds.map((value) =>
        new mongoose.Types.ObjectId(String(value))
      );
      alternatives.push(
        { "allocations.productId": { $in: ids } },
        { "request.productId": { $in: ids } }
      );
    }
    if (alternatives.length === 0) return;
    if (!QuoteModel) return;
    await QuoteModel.updateMany(
      {
        status: "quoted",
        boundOrder: null,
        $or: alternatives,
      },
      { $set: { status: "expired" } },
      { session }
    );
  };

  const assertGlobalDefaultCoverage = async (profile, session) => {
    const activeWarehouses = await withSession(WarehouseModel.find({
      isActive: true,
    }), session)
      .select("_id")
      .lean();
    const availableIds = new Set((profile.warehouseIds || []).map(String));
    if (
      activeWarehouses.some(
        (warehouse) => !availableIds.has(String(warehouse._id))
      )
    ) {
      throw createProfileError(
        "The global default profile must be available in every active warehouse.",
        409,
        "SHIPPING_DEFAULT_PROFILE_WAREHOUSE_COVERAGE"
      );
    }
  };

  const setDefaultInSession = async (id, session) => {
    const profile = await withSession(ProfileModel.findOne({
      _id: id,
      isActive: true,
      archivedAt: null,
    }), session)
      .lean();
    if (!profile || !isPackagingProfileVerified(profile)) {
      throw createProfileError(
        "Only an active, verified packaging profile can be the global default.",
        409,
        "SHIPPING_DEFAULT_PROFILE_INVALID"
      );
    }
    await assertGlobalDefaultCoverage(profile, session);
    const currentDefault = await withSession(ProfileModel.findOne({
      isDefault: true,
    }), session)
      .select("_id warehouseIds")
      .lean();
    if (String(currentDefault?._id) === String(profile._id)) {
      return shapeProfile(profile);
    }
    await ProfileModel.updateMany(
      { isDefault: true },
      { $set: { isDefault: false } },
      { session }
    );
    const updated = await ProfileModel.findOneAndUpdate(
      { _id: profile._id, isActive: true, revision: profile.revision },
      { $set: { isDefault: true } },
      { new: true, runValidators: true, ...(session ? { session } : {}) }
    );
    if (!updated) {
      throw createProfileError(
        "The profile changed while setting the global default. Reload and retry.",
        409,
        "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
      );
    }
    await invalidateUnconsumedQuotes(
      {
        warehouseIds: [
          ...(currentDefault?.warehouseIds || []),
          ...(profile.warehouseIds || []),
        ],
        profileIds: [currentDefault?._id, profile._id].filter(Boolean),
      },
      session
    );
    return shapeProfile(updated);
  };

  const listAssignedProducts = async (id, query = {}, session = null) => {
    if (!mongoose.isValidObjectId(String(id))) {
      throw createProfileError("Packaging profile ID is invalid.");
    }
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
    if (!ProductModel) {
      return {
        records: [],
        counts: { direct: 0, variantOverride: 0, inherited: 0 },
        pagination: {
          page,
          limit,
          total: 0,
          totalPages: 0,
        },
      };
    }
    const profile = await withSession(ProfileModel.findById(id)
      .select("_id isDefault")
    , session)
      .lean();
    if (!profile) {
      throw createProfileError("Packaging profile was not found.", 404);
    }
    const aggregate = ProductModel.aggregate(
      buildAssignedProductsPipeline({
        profileId: new mongoose.Types.ObjectId(String(id)),
        isDefault: profile.isDefault === true,
        search: String(query.search ?? "").trim(),
        page,
        limit,
      })
    );
    if (session) aggregate.session(session);
    const [result = {}] = await aggregate;
    const counts = Object.fromEntries(
      (result.countsByType || []).map((entry) => [entry._id, entry.count])
    );
    const total = result.total?.[0]?.count || 0;
    return {
      records: result.records || [],
      counts: {
        direct: counts.direct || 0,
        variantOverride: counts.variant_override || 0,
        inherited: counts.inherited || 0,
      },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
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
    const recordsWithAssignments = await Promise.all(
      records.map(async (record) => {
        const assigned = await listAssignedProducts(record._id, {
          page: 1,
          limit: 1,
        });
        return {
          ...shapeProfile(record),
          assignedProductCount: assigned.pagination.total,
          directAssignedProductCount: assigned.counts.direct,
          variantOverrideCount: assigned.counts.variantOverride,
          inheritedProductCount: assigned.counts.inherited,
        };
      })
    );
    return {
      records: recordsWithAssignments,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  };

  const listVerifiedSpecifications = async () => {
    const profiles = await ProfileModel.find({ archivedAt: null })
      .sort({ type: 1, name: 1, _id: 1 })
      .lean();
    return profiles
      .filter((profile) => isPackagingProfileVerified(profile))
      .map((profile) => shapeProfile(profile));
  };

  const listReusablePolybagPresetMeasurements = async () => {
    const presetKeys = listPolybagPresets().map((preset) => preset.key);
    const profiles = await ProfileModel.find({
      type: "courier_bag",
      geometry: "flexible_bag",
      isDefaultForSize: true,
      nominalSizePresetKey: { $in: presetKeys },
      archivedAt: null,
    })
      .sort({ nominalSizePresetKey: 1 })
      .lean();
    const reusableByPreset = new Map();
    for (const profile of profiles) {
      if (
        !profile.nominalSizePresetKey ||
        reusableByPreset.has(profile.nominalSizePresetKey) ||
        !isPackagingProfileVerified(profile)
      ) {
        continue;
      }
      reusableByPreset.set(profile.nominalSizePresetKey, {
        profileId: String(profile._id),
        flexibleBagConstraints: profile.flexibleBagConstraints,
        emptyPackagingWeightKg: profile.emptyPackagingWeightKg,
        maxPayloadWeightKg: profile.maxPayloadWeightKg,
        compatiblePackingClasses: profile.compatiblePackingClasses || [],
        allowSingleItemPacking: profile.allowSingleItemPacking,
        rotationPolicy: profile.rotationPolicy,
        stackingAllowed: profile.stackingAllowed,
      });
    }
    return listPolybagPresets().map((preset) => ({
      ...preset,
      reusableMeasurements: reusableByPreset.get(preset.key) || null,
    }));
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
    if (profile.isDefaultForSize) {
      throw createProfileError(
        "Save and verify the profile before designating it as the default specification for its size.",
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
    const updated = await transactionRunner(async (session) => {
      const current = await withSession(ProfileModel.findOne({
        _id: id,
        revision: expectedRevision,
      }), session)
        .lean();
      if (!current) {
        throw createProfileError(
          "The profile changed after it was loaded. Reload before saving.",
          409,
          "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
        );
      }
      if (current.isDefault && !next.isActive) {
        throw createProfileError(
          "Choose another active, verified global default before deactivating this profile.",
          409,
          "SHIPPING_DEFAULT_PROFILE_REPLACEMENT_REQUIRED"
        );
      }
      if (current.isDefault) {
        await assertGlobalDefaultCoverage(
          { ...next, _id: current._id },
          session
        );
      }
      const preserveVerification =
        isPackagingProfileComplete(current) &&
        isPackagingProfileComplete(next) &&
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
      if (next.isDefaultForSize) {
        if (
          next.type !== "courier_bag" ||
          next.geometry !== "flexible_bag" ||
          !next.nominalSizePresetKey
        ) {
          throw createProfileError(
            "Only a standard-size polybag profile can be its size’s default specification."
          );
        }
        if (!preserveVerification || !isPackagingProfileVerified(current)) {
          throw createProfileError(
            "Physically verify this unchanged profile before designating it as the default specification.",
            409,
            "SHIPPING_PACKAGING_PROFILE_UNVERIFIED"
          );
        }
        const existingPresetDefault = await withSession(
          ProfileModel.findOne({
            isDefaultForSize: true,
            nominalSizePresetKey: next.nominalSizePresetKey,
            archivedAt: null,
          }),
          session
        )
          .lean();
        if (
          existingPresetDefault &&
          String(existingPresetDefault._id) !== String(current._id)
        ) {
          const wasVerified = isPackagingProfileVerified(existingPresetDefault);
          const replacementRevision = Number(existingPresetDefault.revision) + 1;
          const unsetDefault = await ProfileModel.findOneAndUpdate(
            {
              _id: existingPresetDefault._id,
              revision: existingPresetDefault.revision,
              isDefaultForSize: true,
            },
            {
              $set: {
                isDefaultForSize: false,
                revision: replacementRevision,
                verifiedRevision: wasVerified ? replacementRevision : null,
              },
            },
            {
              new: true,
              runValidators: true,
              ...(session ? { session } : {}),
            }
          );
          if (!unsetDefault) {
            throw createProfileError(
              "The size’s default specification changed while saving. Reload and retry.",
              409,
              "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
            );
          }
        }
      }
      const nextRevision = expectedRevision + 1;
      const updatedProfile = await ProfileModel.findOneAndUpdate(
        { _id: id, revision: expectedRevision },
        {
          $set: {
            ...next,
            revision: nextRevision,
            ...(preserveVerification
              ? {
                  verificationFingerprint: current.verificationFingerprint,
                  verifiedRevision:
                    current.verifiedRevision === expectedRevision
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
        },
        { new: true, runValidators: true, session }
      );
      if (!updatedProfile) {
        throw createProfileError(
          "The profile changed while it was being saved. Reload before saving.",
          409,
          "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
        );
      }
      const configChanged =
        !preserveVerification ||
        current.isActive !== next.isActive ||
        current.warehouseIds.map(String).sort().join(",") !==
          next.warehouseIds.map(String).sort().join(",");
      if (configChanged) {
        await invalidateUnconsumedQuotes(
          {
            warehouseIds: [
              ...(current.warehouseIds || []),
              ...(next.warehouseIds || []),
            ],
            profileIds: [id],
          },
          session
        );
      }
      return updatedProfile;
    });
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
    if (!isPackagingProfileComplete(current)) {
      throw createProfileError(
        "Complete the package measurements, weight limits and warehouse availability before verification.",
        409,
        "SHIPPING_PACKAGING_PROFILE_INCOMPLETE"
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

  const setDefaultProfile = async (id) => {
    if (!mongoose.isValidObjectId(String(id))) {
      throw createProfileError("Packaging profile ID is invalid.");
    }
    return transactionRunner((session) => setDefaultInSession(id, session));
  };

  const assertProductCompatible = (profile, product, variant = null) => {
    if (product.isDigital === true || product.shippingRequired === false) {
      throw createProfileError(
        "Packaging profiles can only be assigned to shippable physical products.",
        409,
        "SHIPPING_PACKAGING_ASSIGNMENT_INCOMPATIBLE"
      );
    }
    const policy = getEffectivePackingPolicy(product, variant);
    if (!isPackagingTypeCompatible(profile, product.packagingType)) {
      throw createProfileError(
        `Profile ${profile.code} does not match the product packaging type.`,
        409,
        "SHIPPING_PACKAGING_ASSIGNMENT_INCOMPATIBLE"
      );
    }
    const compatibleShippingClasses = (
      profile.compatiblePackingClasses || []
    )
      .map(normalizeShippingClass)
      .filter(Boolean);
    const productShippingClass = normalizeShippingClass(
      product.shippingClass
    );
    if (
      compatibleShippingClasses.length > 0 &&
      productShippingClass &&
      !compatibleShippingClasses.includes(productShippingClass)
    ) {
      throw createProfileError(
        `Profile ${profile.code} is not compatible with shipping class ${productShippingClass}.`,
        409,
        "SHIPPING_PACKAGING_ASSIGNMENT_INCOMPATIBLE"
      );
    }
    if (
      policy?.compatibilityClass &&
      !profile.compatiblePackingClasses?.includes(
        String(policy.compatibilityClass).trim().toLowerCase()
      )
    ) {
      throw createProfileError(
        `Profile ${profile.code} is not compatible with packing class ${policy.compatibilityClass}.`,
        409,
        "SHIPPING_PACKAGING_ASSIGNMENT_INCOMPATIBLE"
      );
    }
  };

  const reassignProduct = async (sourceId, input) => {
    if (!mongoose.isValidObjectId(String(sourceId))) {
      throw createProfileError("Packaging profile ID is invalid.");
    }
    const productId = String(input?.productId ?? "");
    const variantId = input?.variantId ? String(input.variantId) : null;
    const targetId = input?.targetProfileId
      ? String(input.targetProfileId)
      : null;
    const assignmentType = input?.assignmentType;
    if (
      !mongoose.isValidObjectId(productId) ||
      (variantId && !mongoose.isValidObjectId(variantId)) ||
      (targetId && !mongoose.isValidObjectId(targetId)) ||
      !["direct", "variant_override", "inherited"].includes(assignmentType)
    ) {
      throw createProfileError("Packaging reassignment input is invalid.");
    }

    return transactionRunner(async (session) => {
      const source = await ProfileModel.findById(sourceId)
        .session(session)
        .lean();
      if (!source) {
        throw createProfileError("Packaging profile was not found.", 404);
      }
      const target = targetId
        ? await ProfileModel.findOne({
            _id: targetId,
            isActive: true,
            archivedAt: null,
          })
            .session(session)
            .lean()
        : await ProfileModel.findOne({
            isDefault: true,
            isActive: true,
            archivedAt: null,
          })
            .session(session)
            .lean();
      if (!target || !isPackagingProfileVerified(target)) {
        throw createProfileError(
          "Choose an active, verified replacement profile or configure an active, verified global default.",
          409,
          "SHIPPING_REASSIGNMENT_TARGET_INVALID"
        );
      }
      const sourceLock = await ProfileModel.updateOne(
        { _id: source._id },
        { $inc: { assignmentVersion: 1 } },
        { session }
      );
      if (sourceLock.matchedCount !== 1) {
        throw createProfileError(
          "The source profile changed during reassignment. Reload and retry.",
          409,
          "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
        );
      }
      if (String(target._id) !== String(source._id)) {
        await ProfileModel.updateOne(
          { _id: target._id },
          { $inc: { assignmentVersion: 1 } },
          { session }
        );
      }

      const product = await ProductModel.findById(productId).session(session);
      if (!product) {
        throw createProfileError("Assigned product was not found.", 404);
      }
      if (variantId) {
        const variant = product.variants?.id(variantId);
        if (!variant) {
          throw createProfileError("Assigned product variant was not found.", 404);
        }
        const currentlyAssigned =
          variant.packagingProfileOverride === true &&
          String(variant.packagingProfileId || "") === String(source._id);
        const inheritsSourceDefault =
          source.isDefault === true &&
          variant.packagingProfileOverride !== true &&
          !product.packagingProfileId;
        if (
          assignmentType === "variant_override"
            ? !currentlyAssigned
            : assignmentType === "inherited"
              ? !inheritsSourceDefault
              : true
        ) {
          throw createProfileError(
            "The product variant assignment changed. Reload the assigned-products list.",
            409,
            "SHIPPING_PACKAGING_ASSIGNMENT_CONFLICT"
          );
        }
        assertProductCompatible(target, product, variant);
        variant.packagingProfileOverride = true;
        variant.packagingProfileId = targetId;
      } else {
        const isCurrentlyDirect =
          String(product.packagingProfileId || "") === String(source._id);
        const inheritsSourceDefault =
          source.isDefault === true && !product.packagingProfileId;
        if (
          assignmentType === "direct"
            ? !isCurrentlyDirect
            : assignmentType === "inherited"
              ? !inheritsSourceDefault
              : true
        ) {
          throw createProfileError(
            "The product assignment changed. Reload the assigned-products list.",
            409,
            "SHIPPING_PACKAGING_ASSIGNMENT_CONFLICT"
          );
        }
        assertProductCompatible(target, product);
        for (const variant of product.variants || []) {
          if (variant.packagingProfileOverride !== true) {
            assertProductCompatible(target, product, variant);
          }
        }
        product.packagingProfileId = targetId;
      }
      await product.save({ session });
      await invalidateUnconsumedQuotes({ productIds: [product._id] }, session);
      return {
        productId: String(product._id),
        variantId,
        targetProfileId: targetId,
        assignmentType,
      };
    });
  };

  const deleteProfile = async (id, input = {}) => {
    if (!mongoose.isValidObjectId(String(id))) {
      throw createProfileError("Packaging profile ID is invalid.");
    }
    if (input.confirmation !== true) {
      throw createProfileError(
        "Explicit confirmation is required to delete a packaging profile."
      );
    }
    const replacementDefaultId = input.replacementDefaultProfileId
      ? String(input.replacementDefaultProfileId)
      : null;
    if (
      replacementDefaultId &&
      !mongoose.isValidObjectId(replacementDefaultId)
    ) {
      throw createProfileError("Replacement default profile ID is invalid.");
    }
    return transactionRunner(async (session) => {
      const source = await ProfileModel.findById(id)
        .session(session)
        .lean();
      if (!source) {
        throw createProfileError("Packaging profile was not found.", 404);
      }
      if (source.isDefault) {
        if (!replacementDefaultId || replacementDefaultId === String(id)) {
          const error = createProfileError(
            "Select another active, verified default profile before deleting this profile.",
            409,
            "SHIPPING_DEFAULT_PROFILE_REPLACEMENT_REQUIRED"
          );
          error.details = {
            inheritedProductCount: (
              await listAssignedProducts(id, { page: 1, limit: 1 }, session)
            ).counts.inherited,
          };
          throw error;
        }
        await setDefaultInSession(replacementDefaultId, session);
      }
      const sourceLock = await ProfileModel.updateOne(
        { _id: source._id },
        { $inc: { assignmentVersion: 1 } },
        { session }
      );
      if (sourceLock.matchedCount !== 1) {
        throw createProfileError(
          "The profile changed during deletion. Reload and retry.",
          409,
          "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
        );
      }
      const directDependencies = await ProductModel.exists({
        $or: [
          { packagingProfileId: source._id },
          {
            variants: {
              $elemMatch: {
                packagingProfileOverride: true,
                packagingProfileId: source._id,
              },
            },
          },
        ],
      }).session(session);
      if (directDependencies) {
        const assigned = await listAssignedProducts(
          id,
          { page: 1, limit: 100 },
          session
        );
        const error = createProfileError(
          "Reassign every directly assigned product and variant before deleting this profile.",
          409,
          "SHIPPING_PACKAGING_PROFILE_IN_USE"
        );
        error.details = assigned;
        throw error;
      }
      await ProfileModel.deleteOne({ _id: source._id }, { session });
      await invalidateUnconsumedQuotes(
        {
          warehouseIds: source.warehouseIds || [],
          profileIds: [source._id],
        },
        session
      );
      return { id: String(source._id), deleted: true };
    });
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
      geometry: current.geometry || "rigid",
      flexibleBagConstraints: current.flexibleBagConstraints || null,
      geometry: current.geometry || "rigid",
      flexibleBagConstraints: current.flexibleBagConstraints || null,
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

  const unarchiveProfile = async (id, adminUserId) => {
    if (!mongoose.isValidObjectId(String(id))) {
      throw createProfileError("Packaging profile ID is invalid.");
    }
    if (!mongoose.isValidObjectId(String(adminUserId))) {
      throw createProfileError(
        "An authenticated administrator is required to unarchive a profile.",
        401,
        "SHIPPING_PACKAGING_ADMIN_REQUIRED"
      );
    }
    const updated = await ProfileModel.findOneAndUpdate(
      { _id: id, archivedAt: { $ne: null } },
      {
        $set: {
          isActive: false,
          archivedAt: null,
          archivedBy: null,
        },
      },
      { new: true, runValidators: true }
    );
    if (!updated) {
      throw createProfileError(
        "Packaging profile was not found or is not archived.",
        404
      );
    }
    return shapeProfile(updated);
  };

  return {
    listProfiles,
    listVerifiedSpecifications,
    listReusablePolybagPresetMeasurements,
    listAssignedProducts,
    createProfile,
    updateProfile,
    verifyProfile,
    setDefaultProfile,
    reassignProduct,
    deleteProfile,
    duplicateProfile,
    archiveProfile,
    unarchiveProfile,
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
