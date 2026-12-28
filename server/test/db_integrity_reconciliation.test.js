const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const {
  resolveConnection,
  authoritativeAvailableStock,
  buildReport,
  cleanupStaleReferences,
} = require("../src/scripts/db_integrity_dry_run");

test("database target validation rejects production and non-test targets", () => {
  assert.throws(
    () => resolveConnection({ execute: false, target: "production", database: "test" }),
    /Production database/
  );
  assert.throws(
    () => resolveConnection({ execute: true, target: "development", database: "test" }),
    /isolated test target/
  );
  assert.throws(
    () => resolveConnection({ execute: false, target: "test", database: "production" }),
    /must contain 'test'/
  );
});

test("warehouse inventory never falls back to legacy or product stock", () => {
  assert.equal(authoritativeAvailableStock({
    product: { inventoryMode: "warehouse", stock: 9, legacyStock: 4 },
    inventoryRows: [],
  }), 0);
  assert.equal(authoritativeAvailableStock({
    product: { inventoryMode: "warehouse", stock: 9, legacyStock: 4 },
    inventoryRows: [{ quantity: 18, reservedQuantity: 1, isActive: true }],
  }), 17);
});

test("zero and product-level stock remain authoritative", () => {
  assert.equal(authoritativeAvailableStock({
    product: { inventoryMode: "legacy", stock: 0, legacyStock: 9 },
    inventoryRows: [],
  }), 0);
  assert.equal(authoritativeAvailableStock({
    product: { inventoryMode: "product", stock: 6, hasVariants: false },
    inventoryRows: [{ quantity: 999, reservedQuantity: 999, isActive: true }],
  }), 6);
});

test("isolated reconciliation cleanup preserves valid cart and wishlist records", {
  skip:
    !process.env.MONGO_TEST_URI ||
    !/^mongodb(\+srv)?:\/\//i.test(process.env.MONGO_TEST_URI),
}, async (t) => {
  const databaseName = `tdm_reconcile_${process.pid}_${Date.now()}`.slice(0, 38);
  let connected = false;
  try {
    await mongoose.connect(process.env.MONGO_TEST_URI, {
      dbName: databaseName,
      autoCreate: false,
      autoIndex: false,
    });
    connected = true;
    const db = mongoose.connection.db;
    const hello = await db.admin().command({ hello: 1 });
    if (!hello.setName && hello.msg !== "isdbgrid") {
      t.skip("MongoDB transactions require a replica set or mongos.");
      return;
    }
    await mongoose.connection.dropDatabase();

    await db.collection("products").insertMany([
      { _id: new mongoose.Types.ObjectId(), title: "Valid", stock: 3 },
      { _id: new mongoose.Types.ObjectId(), title: "Variant valid", variants: [] },
    ]);
    const valid = await db.collection("products").findOne({ title: "Valid" });
    const missingId = new mongoose.Types.ObjectId();
    await db.collection("carts").insertMany([
      { _id: new mongoose.Types.ObjectId(), user: new mongoose.Types.ObjectId(), product: missingId, quantity: 2 },
      { _id: new mongoose.Types.ObjectId(), user: new mongoose.Types.ObjectId(), product: valid._id, quantity: 1 },
    ]);
    await db.collection("wishlists").insertMany([
      { _id: new mongoose.Types.ObjectId(), user: new mongoose.Types.ObjectId(), product: missingId },
      { _id: new mongoose.Types.ObjectId(), user: new mongoose.Types.ObjectId(), product: valid._id },
    ]);
    await db.collection("orders").insertOne({
      _id: new mongoose.Types.ObjectId(),
      orderStatus: "pending",
      inventoryStatus: "not_deducted",
      items: [{ product: missingId, quantity: 1 }],
    });

    const report = await buildReport(db);
    assert.equal(report.staleCarts.length, 1);
    assert.equal(report.staleWishlists.length, 1);

    const first = await cleanupStaleReferences(db, report);
    assert.equal(first.cartDeletes, 1);
    assert.equal(first.wishlistDeletes, 1);
    const second = await cleanupStaleReferences(db, report);
    assert.equal(second.cartDeletes, 0);
    assert.equal(second.wishlistDeletes, 0);

    assert.equal(await db.collection("carts").countDocuments({ product: valid._id }), 1);
    assert.equal(await db.collection("wishlists").countDocuments({ product: valid._id }), 1);
    assert.equal(await db.collection("orders").countDocuments({}), 1);

    await db.collection("carts").updateOne(
      { product: valid._id },
      { $set: { quantity: 9 } }
    );
    const concurrentReport = await buildReport(db);
    const stale = {
      staleCarts: [{
        cartId: String(await db.collection("carts").findOne({ product: valid._id }).then((row) => row._id)),
        productId: String(valid._id),
        variantId: null,
        quantity: 9,
        expectedProductId: String(valid._id),
        expectedVariantId: null,
        expectedUpdatedAt: null,
        reason: "product_missing",
      }],
      staleWishlists: [],
      staleCartVariantReferences: [],
    };
    const staleResult = await cleanupStaleReferences(db, stale);
    assert.equal(staleResult.cartDeletes, 0);
  } finally {
    if (connected) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  }
});
