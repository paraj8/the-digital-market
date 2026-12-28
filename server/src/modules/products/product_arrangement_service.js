const mongoose = require("mongoose");
const Product = require("./products_model");
const Category = require("../categories/categories_model");
const ProductArrangement = require("./product_arrangement_model");
const ProductArrangementEntry = require("./product_arrangement_entry_model");

const MAX_COMPLETE_ARRANGEMENT_SIZE = 2500;
const MAX_PAGE_SIZE = 100;

class ArrangementError extends Error {
  constructor(message, statusCode, code) {
    super(message);
    this.name = "ArrangementError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const createError = (message, statusCode, code) =>
  new ArrangementError(message, statusCode, code);

const parseObjectId = (value, label) => {
  if (
    typeof value !== "string" ||
    !mongoose.Types.ObjectId.isValid(value)
  ) {
    throw createError(`Invalid ${label}.`, 400, "INVALID_ID");
  }

  return new mongoose.Types.ObjectId(value);
};

const parseScope = (scopeType, categoryId) => {
  if (scopeType !== "global" && scopeType !== "category") {
    throw createError(
      "Scope must be global or category.",
      400,
      "INVALID_SCOPE"
    );
  }

  if (scopeType === "global") {
    if (categoryId !== undefined && categoryId !== null && categoryId !== "") {
      throw createError(
        "categoryId must not be provided for global scope.",
        400,
        "INVALID_SCOPE"
      );
    }

    return {
      scopeType: "global",
      scopeId: null,
    };
  }

  return {
    scopeType: "category",
    scopeId: parseObjectId(categoryId, "categoryId"),
  };
};

const scopeFilter = (scope) => ({
  scopeType: scope.scopeType,
  scopeId: scope.scopeId,
});

const productFilterForScope = (scope) =>
  scope.scopeType === "global"
    ? {}
    : { category: scope.scopeId };

const isTransactionUnavailable = (error) =>
  error?.code === 20 ||
  error?.codeName === "IllegalOperation" &&
    /transaction/i.test(error.message || "") ||
  /transactions are not supported|transaction numbers are only allowed/i.test(
    error?.message || ""
  );

const isArrangementDuplicateKey = (error) =>
  error?.code === 11000 &&
  Boolean(error.keyPattern?.scopeType && error.keyPattern?.scopeId);

const runInTransaction = async (operation) => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let session;

    try {
      await Promise.all([
        ProductArrangement.init(),
        ProductArrangementEntry.init(),
      ]);
      session = await mongoose.startSession();
      let result;
      await session.withTransaction(async () => {
        result = await operation(session);
      });
      return result;
    } catch (error) {
      if (error instanceof ArrangementError) {
        throw error;
      }

      if (isTransactionUnavailable(error)) {
        throw createError(
          "Product arrangement updates require MongoDB transactions. Configure MongoDB as a replica set or mongos and retry.",
          503,
          "TRANSACTIONS_UNAVAILABLE"
        );
      }

      if (isArrangementDuplicateKey(error) && attempt < 2) {
        continue;
      }

      if (error.name === "ValidationError" || error.name === "CastError") {
        throw createError(
          "Product data is invalid.",
          400,
          "INVALID_PRODUCT_DATA"
        );
      }

      if (error.code === 11000) {
        throw createError(
          "A product with conflicting unique information already exists.",
          400,
          "PRODUCT_CONFLICT"
        );
      }

      if (
        Number.isInteger(error.statusCode) &&
        error.statusCode >= 400 &&
        error.statusCode < 500
      ) {
        throw error;
      }

      console.error("Product arrangement operation failed:", error);
      throw createError(
        "Unable to complete the product arrangement operation.",
        500,
        "ARRANGEMENT_OPERATION_FAILED"
      );
    } finally {
      if (session) {
        await session.endSession();
      }
    }
  }

  throw createError(
    "Unable to initialize the product arrangement. Please retry.",
    503,
    "ARRANGEMENT_INITIALIZATION_RETRY"
  );
};

const assertCategoryExists = async (categoryId, session) => {
  let categoryQuery = Category.findById(categoryId)
    .select("_id name slug");
  if (session) {
    categoryQuery = categoryQuery.session(session);
  }
  const category = await categoryQuery.lean();

  if (!category) {
    throw createError("Category not found.", 404, "CATEGORY_NOT_FOUND");
  }

  return category;
};

const ensureArrangementInitialized = async (scope, session) => {
  if (scope.scopeType === "category") {
    await assertCategoryExists(scope.scopeId, session);
  }

  const arrangement = await ProductArrangement.findOneAndUpdate(
    scopeFilter(scope),
    {
      $setOnInsert: {
        ...scopeFilter(scope),
        revision: 0,
        initialized: false,
      },
    },
    {
      returnDocument: "after",
      upsert: true,
      setDefaultsOnInsert: true,
      session,
    }
  );

  if (arrangement.initialized) {
    return arrangement;
  }

  const products = await Product.find(productFilterForScope(scope))
    .select("_id")
    .sort({ createdAt: -1, _id: -1 })
    .session(session)
    .lean();

  if (products.length > 0) {
    await ProductArrangementEntry.insertMany(
      products.map((product, position) => ({
        ...scopeFilter(scope),
        productId: product._id,
        position,
      })),
      {
        session,
        ordered: true,
      }
    );
  }

  arrangement.initialized = true;
  await arrangement.save({ session });

  return arrangement;
};

const reindexEntries = async (scope, entries, session) => {
  if (entries.length === 0) {
    return;
  }

  const maxPosition = entries.reduce(
    (max, entry) => Math.max(max, entry.position),
    -1
  );
  const temporaryOffset = maxPosition + entries.length + 1;

  await ProductArrangementEntry.bulkWrite(
    entries.map((entry, index) => ({
      updateOne: {
        filter: {
          _id: entry._id,
          ...scopeFilter(scope),
        },
        update: {
          $set: {
            position: temporaryOffset + index,
          },
        },
      },
    })),
    {
      session,
      ordered: true,
    }
  );

  await ProductArrangementEntry.bulkWrite(
    entries.map((entry, position) => ({
      updateOne: {
        filter: {
          _id: entry._id,
          ...scopeFilter(scope),
        },
        update: {
          $set: { position },
        },
      },
    })),
    {
      session,
      ordered: true,
    }
  );
};

const rewritePositions = async (scope, productIds, session) => {
  const entries = await ProductArrangementEntry.find(scopeFilter(scope))
    .sort({ position: 1, _id: 1 })
    .session(session)
    .lean();

  if (entries.length !== productIds.length) {
    throw createError(
      "The arrangement changed while it was being saved. Reload and try again.",
      409,
      "ARRANGEMENT_CONFLICT"
    );
  }

  const entriesByProduct = new Map(
    entries.map((entry) => [String(entry.productId), entry])
  );
  const orderedEntries = productIds.map((productId) =>
    entriesByProduct.get(String(productId))
  );

  if (orderedEntries.some((entry) => !entry)) {
    throw createError(
      "The arrangement is incomplete. Reload the products and try again.",
      409,
      "INCOMPLETE_ARRANGEMENT"
    );
  }

  await reindexEntries(scope, orderedEntries, session);
};

const appendProductToScope = async (scope, productId, session) => {
  const existingEntry = await ProductArrangementEntry.exists({
    ...scopeFilter(scope),
    productId,
  }).session(session);

  if (existingEntry) {
    return;
  }

  const arrangement = await ProductArrangement.findOneAndUpdate(
    scopeFilter(scope),
    { $inc: { revision: 1 } },
    { returnDocument: "after", session }
  );

  if (!arrangement?.initialized) {
    throw createError(
      "Product arrangement was not initialized.",
      500,
      "ARRANGEMENT_NOT_INITIALIZED"
    );
  }

  const lastEntry = await ProductArrangementEntry.findOne(scopeFilter(scope))
    .sort({ position: -1 })
    .select("position")
    .session(session)
    .lean();

  await ProductArrangementEntry.create(
    [
      {
        ...scopeFilter(scope),
        productId,
        position: lastEntry ? lastEntry.position + 1 : 0,
      },
    ],
    { session }
  );
};

const removeProductFromScope = async (
  scope,
  productId,
  session,
  { required = false } = {}
) => {
  const entry = await ProductArrangementEntry.findOne({
    ...scopeFilter(scope),
    productId,
  })
    .session(session)
    .lean();

  if (!entry) {
    if (required) {
      throw createError(
        "Product arrangement membership is inconsistent. Retry after reloading.",
        409,
        "ARRANGEMENT_MEMBERSHIP_CONFLICT"
      );
    }
    return false;
  }

  await ProductArrangementEntry.deleteOne({
    _id: entry._id,
    ...scopeFilter(scope),
  }).session(session);

  const remainingEntries = await ProductArrangementEntry.find(scopeFilter(scope))
    .sort({ position: 1, _id: 1 })
    .session(session)
    .lean();

  await reindexEntries(scope, remainingEntries, session);
  await ProductArrangement.updateOne(
    scopeFilter(scope),
    { $inc: { revision: 1 } },
    { session }
  );

  return true;
};

const appendProduct = async (productId, categoryId, session) => {
  const globalScope = parseScope("global");
  const categoryScope = parseScope("category", String(categoryId));

  await ensureArrangementInitialized(globalScope, session);
  await ensureArrangementInitialized(categoryScope, session);
  await appendProductToScope(globalScope, productId, session);
  await appendProductToScope(categoryScope, productId, session);
};

const initializeProductScopes = async (categoryId, session) => {
  await ensureArrangementInitialized(parseScope("global"), session);
  await ensureArrangementInitialized(
    parseScope("category", String(categoryId)),
    session
  );
};

const initializeCategoryScopes = async (
  oldCategoryId,
  newCategoryId,
  session
) => {
  await ensureArrangementInitialized(
    parseScope("category", String(oldCategoryId)),
    session
  );
  await ensureArrangementInitialized(
    parseScope("category", String(newCategoryId)),
    session
  );
};

const moveProductCategory = async (
  productId,
  oldCategoryId,
  newCategoryId,
  session
) => {
  const oldScope = parseScope("category", String(oldCategoryId));
  const newScope = parseScope("category", String(newCategoryId));

  await ensureArrangementInitialized(oldScope, session);
  await ensureArrangementInitialized(newScope, session);
  await removeProductFromScope(oldScope, productId, session, {
    required: true,
  });
  await appendProductToScope(newScope, productId, session);
};

const removeProduct = async (product, session) => {
  const globalScope = parseScope("global");
  const categoryScope = parseScope("category", String(product.category));

  await ensureArrangementInitialized(globalScope, session);
  await ensureArrangementInitialized(categoryScope, session);

  const entries = await ProductArrangementEntry.find({
    productId: product._id,
  })
    .select("scopeType scopeId")
    .session(session)
    .lean();

  const scopes = new Map();
  scopes.set("global", globalScope);
  scopes.set(
    `category:${String(product.category)}`,
    categoryScope
  );

  for (const entry of entries) {
    const scope = {
      scopeType: entry.scopeType,
      scopeId: entry.scopeId ?? null,
    };
    const key =
      scope.scopeType === "global"
        ? "global"
        : `${scope.scopeType}:${scope.scopeId}`;
    scopes.set(key, scope);
  }

  for (const scope of scopes.values()) {
    await removeProductFromScope(scope, product._id, session);
  }
};

const parsePositiveInteger = (value, fallback, label, max) => {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || (max && parsed > max)) {
    throw createError(`Invalid ${label}.`, 400, "INVALID_PAGINATION");
  }
  return parsed;
};

const validateProductIds = (productIds) => {
  if (!Array.isArray(productIds)) {
    throw createError(
      "productIds must be an array containing the complete arrangement.",
      400,
      "INVALID_PRODUCT_IDS"
    );
  }

  const ids = productIds.map((id) => parseObjectId(id, "product ID"));
  const idStrings = ids.map(String);

  if (new Set(idStrings).size !== idStrings.length) {
    throw createError(
      "Duplicate product IDs are not allowed.",
      400,
      "DUPLICATE_PRODUCT_IDS"
    );
  }

  if (ids.length > MAX_COMPLETE_ARRANGEMENT_SIZE) {
    throw createError(
      `Complete arrangement saves support up to ${MAX_COMPLETE_ARRANGEMENT_SIZE} products. Larger catalogues require a paginated or anchored-move API.`,
      413,
      "ARRANGEMENT_TOO_LARGE"
    );
  }

  return ids;
};

const validateArrangementMembership = (
  scope,
  productIds,
  foundProducts,
  productsInScope
) => {
  if (foundProducts.length !== productIds.length) {
    throw createError(
      "One or more submitted products do not exist.",
      400,
      "PRODUCT_NOT_FOUND"
    );
  }

  if (
    scope.scopeType === "category" &&
    foundProducts.some(
      (product) => String(product.category) !== String(scope.scopeId)
    )
  ) {
    throw createError(
      "One or more products do not belong to the selected category.",
      400,
      "CATEGORY_MEMBERSHIP_MISMATCH"
    );
  }

  const submittedIds = new Set(productIds.map(String));
  const scopedIds = new Set(
    productsInScope.map((product) => String(product._id))
  );
  if (productIds.some((productId) => !scopedIds.has(String(productId)))) {
    throw createError(
      "The submitted arrangement contains products outside the selected scope.",
      400,
      "SCOPE_MEMBERSHIP_MISMATCH"
    );
  }

  if (
    productIds.length !== productsInScope.length ||
    productsInScope.some((product) => !submittedIds.has(String(product._id)))
  ) {
    throw createError(
      "The submitted arrangement is incomplete. Include every product in the selected scope.",
      400,
      "INCOMPLETE_ARRANGEMENT"
    );
  }
};

const getArrangement = async (query) => {
  const scope = parseScope(query.scope, query.categoryId);
  const page = parsePositiveInteger(query.page, 1, "page");
  const limit = parsePositiveInteger(
    query.limit,
    50,
    "limit",
    MAX_PAGE_SIZE
  );

  const currentArrangement = await ProductArrangement.findOne(
    scopeFilter(scope)
  ).lean();

  if (!currentArrangement?.initialized) {
    await runInTransaction((session) =>
      ensureArrangementInitialized(scope, session)
    );
  } else if (scope.scopeType === "category") {
    await assertCategoryExists(scope.scopeId);
  }

  const arrangement = await ProductArrangement.findOne(scopeFilter(scope))
    .lean();

  if (!arrangement?.initialized) {
    throw createError(
      "Unable to initialize the product arrangement.",
      500,
      "ARRANGEMENT_NOT_INITIALIZED"
    );
  }

  const total = await ProductArrangementEntry.countDocuments(
    scopeFilter(scope)
  );
  const entries = await ProductArrangementEntry.find(scopeFilter(scope))
    .sort({ position: 1, _id: 1 })
    .skip((page - 1) * limit)
    .limit(limit)
    .lean();
  const productIds = entries.map((entry) => entry.productId);
  const products = await Product.find({ _id: { $in: productIds } })
    .populate("category")
    .lean();
  const productsById = new Map(
    products.map((product) => [String(product._id), product])
  );
  const orderedProducts = entries.map((entry) => {
    const product = productsById.get(String(entry.productId));
    if (!product) {
      throw createError(
        "Product arrangement contains a missing product.",
        500,
        "ARRANGEMENT_DATA_INCONSISTENT"
      );
    }

    return {
      ...product,
      position: entry.position,
    };
  });

  const category =
    scope.scopeType === "category"
      ? await Category.findById(scope.scopeId)
          .select("_id name slug")
          .lean()
      : null;

  return {
    data: {
      scope: {
        type: scope.scopeType,
        ...(scope.scopeType === "category"
          ? { categoryId: String(scope.scopeId) }
          : {}),
      },
      category,
      revision: arrangement.revision,
      products: orderedProducts,
      total,
    },
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

const saveArrangement = async (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw createError(
      "A JSON arrangement request body is required.",
      400,
      "INVALID_REQUEST_BODY"
    );
  }

  const scope = parseScope(body.scope, body.categoryId);
  const expectedRevision = body.expectedRevision;

  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) {
    throw createError(
      "expectedRevision must be a non-negative integer.",
      400,
      "INVALID_REVISION"
    );
  }

  const productIds = validateProductIds(body.productIds);

  return runInTransaction(async (session) => {
    await ensureArrangementInitialized(scope, session);

    const arrangement = await ProductArrangement.findOne(scopeFilter(scope))
      .session(session);
    if (!arrangement) {
      throw createError(
        "Product arrangement was not initialized.",
        500,
        "ARRANGEMENT_NOT_INITIALIZED"
      );
    }

    if (arrangement.revision !== expectedRevision) {
      throw createError(
        "This arrangement was changed by another administrator. Reload it before saving.",
        409,
        "REVISION_CONFLICT"
      );
    }

    const productsInScope = await Product.find(productFilterForScope(scope))
      .select("_id")
      .session(session)
      .lean();

    if (productsInScope.length > MAX_COMPLETE_ARRANGEMENT_SIZE) {
      throw createError(
        `This arrangement contains more than ${MAX_COMPLETE_ARRANGEMENT_SIZE} products. A paginated or anchored-move save API is required.`,
        413,
        "ARRANGEMENT_TOO_LARGE"
      );
    }

    const foundProducts = await Product.find({
      _id: { $in: productIds },
    })
      .select("_id category")
      .session(session)
      .lean();

    validateArrangementMembership(
      scope,
      productIds,
      foundProducts,
      productsInScope
    );

    const revisionUpdate = await ProductArrangement.updateOne(
      {
        _id: arrangement._id,
        revision: expectedRevision,
      },
      {
        $inc: { revision: 1 },
      },
      { session }
    );

    if (revisionUpdate.matchedCount !== 1) {
      throw createError(
        "This arrangement was changed by another administrator. Reload it before saving.",
        409,
        "REVISION_CONFLICT"
      );
    }

    await rewritePositions(scope, productIds, session);

    return {
      scope: {
        type: scope.scopeType,
        ...(scope.scopeType === "category"
          ? { categoryId: String(scope.scopeId) }
          : {}),
      },
      revision: expectedRevision + 1,
      total: productIds.length,
    };
  });
};

module.exports = {
  ArrangementError,
  MAX_COMPLETE_ARRANGEMENT_SIZE,
  parseScope,
  validateProductIds,
  validateArrangementMembership,
  runInTransaction,
  ensureArrangementInitialized,
  initializeProductScopes,
  initializeCategoryScopes,
  appendProduct,
  moveProductCategory,
  removeProduct,
  getArrangement,
  saveArrangement,
};
