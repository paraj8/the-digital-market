const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const ProductArrangement = require(
  "../src/modules/products/product_arrangement_model"
);
const ProductArrangementEntry = require(
  "../src/modules/products/product_arrangement_entry_model"
);
const arrangementService = require(
  "../src/modules/products/product_arrangement_service"
);
const authMiddleware = require(
  "../src/middleware/auth_middleware"
);
const productAdminMiddleware = require(
  "../src/modules/products/admin/product_admin_middleware"
);

const objectId = () => new mongoose.Types.ObjectId();

const runMiddleware = (user) => {
  let statusCode;
  let responseBody;
  let nextCalled = false;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  productAdminMiddleware(
    { user },
    res,
    () => {
      nextCalled = true;
    }
  );

  return { statusCode, responseBody, nextCalled };
};

test("arrangement schemas enforce one scope and unique product positions", () => {
  const arrangementIndexes = ProductArrangement.schema.indexes();
  const entryIndexes = ProductArrangementEntry.schema.indexes();

  assert.ok(
    arrangementIndexes.some(
      ([keys, options]) =>
        keys.scopeType === 1 &&
        keys.scopeId === 1 &&
        options.unique === true
    )
  );
  assert.ok(
    entryIndexes.some(
      ([keys, options]) =>
        keys.scopeType === 1 &&
        keys.scopeId === 1 &&
        keys.productId === 1 &&
        options.unique === true
    )
  );
  assert.ok(
    entryIndexes.some(
      ([keys, options]) =>
        keys.scopeType === 1 &&
        keys.scopeId === 1 &&
        keys.position === 1 &&
        options.unique === true
    )
  );
});

test("global and category arrangement scopes are independently keyed", () => {
  const global = arrangementService.parseScope("global");
  const category = arrangementService.parseScope(
    "category",
    String(objectId())
  );

  assert.equal(global.scopeId, null);
  assert.equal(category.scopeType, "category");
  assert.notEqual(global.scopeType, category.scopeType);
});

test("scope and product IDs are validated", () => {
  assert.throws(
    () => arrangementService.parseScope("featured"),
    { code: "INVALID_SCOPE" }
  );
  assert.throws(
    () => arrangementService.parseScope("category", "not-an-id"),
    { code: "INVALID_ID" }
  );
  assert.throws(
    () => arrangementService.validateProductIds(["invalid"]),
    { code: "INVALID_ID" }
  );
});

test("duplicate product IDs and oversized complete saves are rejected", () => {
  const id = String(objectId());
  assert.throws(
    () => arrangementService.validateProductIds([id, id]),
    { code: "DUPLICATE_PRODUCT_IDS" }
  );

  const tooManyIds = Array.from(
    { length: arrangementService.MAX_COMPLETE_ARRANGEMENT_SIZE + 1 },
    () => String(objectId())
  );
  assert.throws(
    () => arrangementService.validateProductIds(tooManyIds),
    { code: "ARRANGEMENT_TOO_LARGE" }
  );
});

test("complete arrangements require existing products in the selected scope", () => {
  const categoryId = String(objectId());
  const firstId = String(objectId());
  const secondId = String(objectId());
  const scope = arrangementService.parseScope("category", categoryId);
  const productIds = [
    new mongoose.Types.ObjectId(firstId),
    new mongoose.Types.ObjectId(secondId),
  ];
  const products = [
    { _id: new mongoose.Types.ObjectId(firstId), category: categoryId },
    { _id: new mongoose.Types.ObjectId(secondId), category: categoryId },
  ];

  assert.doesNotThrow(() =>
    arrangementService.validateArrangementMembership(
      scope,
      productIds,
      products,
      products
    )
  );
  assert.throws(
    () =>
      arrangementService.validateArrangementMembership(
        scope,
        productIds.slice(0, 1),
        products.slice(0, 1),
        products
      ),
    { code: "INCOMPLETE_ARRANGEMENT" }
  );
  assert.throws(
    () =>
      arrangementService.validateArrangementMembership(
        scope,
        productIds,
        [{ ...products[0], category: String(objectId()) }, products[1]],
        products
      ),
    { code: "CATEGORY_MEMBERSHIP_MISMATCH" }
  );
  assert.throws(
    () =>
      arrangementService.validateArrangementMembership(
        scope,
        productIds,
        products.slice(0, 1),
        products
      ),
    { code: "PRODUCT_NOT_FOUND" }
  );
});

test("product administration allows admins and staff only", () => {
  assert.equal(runMiddleware({ role: "admin" }).nextCalled, true);
  assert.equal(runMiddleware({ role: "staff" }).nextCalled, true);

  const denied = runMiddleware({ role: "customer" });
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.responseBody.success, false);
  assert.equal(denied.nextCalled, false);

  assert.equal(runMiddleware(null).statusCode, 403);
});

test("product administration routes require authentication", async () => {
  let statusCode;
  let responseBody;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  await authMiddleware({ headers: {} }, res, () => {
    assert.fail("Unauthenticated request must not continue.");
  });

  assert.equal(statusCode, 401);
  assert.equal(responseBody.success, false);
});
