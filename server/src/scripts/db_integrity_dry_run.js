require("dotenv").config();
const mongoose = require("mongoose");

const uri = process.env.MONGO_TEST_URI;

const usage = () => {
  console.log(
    "Read-only database integrity dry run. Set MONGO_TEST_URI to an isolated MongoDB database whose name contains 'test'."
  );
};

const getDatabaseName = (uriValue) => {
  try {
    return new URL(uriValue).pathname.replace(/^\/+/, "").split("/")[0];
  } catch {
    return "";
  }
};

const main = async () => {
  usage();
  if (!uri) {
    console.log(JSON.stringify({ status: "skipped", reason: "MONGO_TEST_URI is not set" }, null, 2));
    return;
  }
  const testDatabaseName =
    process.env.MONGO_TEST_DB_NAME ||
    "the_digital_market_test";
  if (!/test/i.test(testDatabaseName)) {
    throw new Error("MONGO_TEST_DB_NAME must contain 'test'.");
  }
  await mongoose.connect(uri, { dbName: testDatabaseName });
  const db = mongoose.connection.db;
  const [
    warehouses,
    inventory,
    products,
    profiles,
  ] = await Promise.all([
    db.collection("warehouses").find({}, { projection: { _id: 1 } }).toArray(),
    db.collection("inventories").find({}, { projection: { product: 1, variantId: 1, warehouse: 1, quantity: 1, reservedQuantity: 1, isActive: 1, inventoryMode: 1 } }).toArray(),
    db.collection("products").find({}, { projection: { _id: 1, title: 1, inventoryMode: 1, stock: 1, legacyStock: 1, variants: 1 } }).toArray(),
    db.collection("shippingpackagingprofiles").find({}, { projection: { _id: 1, code: 1, warehouseIds: 1, archivedAt: 1 } }).toArray(),
  ]);

  const warehouseIds = new Set(warehouses.map((row) => String(row._id)));
  const productIds = new Set(products.map((row) => String(row._id)));
  const inventoryMissingWarehouses = inventory.filter(
    (row) => !warehouseIds.has(String(row.warehouse))
  );
  const orphanedVariantInventory = inventory.filter((row) => {
    const product = products.find((candidate) => String(candidate._id) === String(row.product));
    if (!product) return true;
    if (row.variantId && !(product.variants ?? []).some(
      (variant) => String(variant._id) === String(row.variantId)
    )) return true;
    return false;
  });
  const invalidInventoryModes = products.filter(
    (row) => row.inventoryMode !== undefined &&
      row.inventoryMode !== null &&
      !["legacy", "warehouse"].includes(row.inventoryMode)
  );
  const staleProfileReferences = profiles.flatMap((profile) =>
    (profile.warehouseIds ?? [])
      .filter((warehouseId) => !warehouseIds.has(String(warehouseId)))
      .map((warehouseId) => ({
        profileId: String(profile._id),
        code: profile.code,
        missingWarehouseId: String(warehouseId),
      }))
  );

  const report = {
    status: "dry-run",
    databaseName: testDatabaseName,
    writesPerformed: false,
    findings: {
      inventoryReferencingDeletedOrMissingWarehouses: inventoryMissingWarehouses.map((row) => ({
        inventoryId: String(row._id),
        productId: String(row.product),
        missingWarehouseId: String(row.warehouse),
        quantity: row.quantity,
      })),
      productsReferencingMissingWarehouses: [],
      invalidInventoryModes: invalidInventoryModes.map((row) => ({
        productId: String(row._id),
        title: row.title,
        inventoryMode: row.inventoryMode,
      })),
      orphanedVariantInventory: orphanedVariantInventory.map((row) => ({
        inventoryId: String(row._id),
        productId: String(row.product),
        variantId: row.variantId ? String(row.variantId) : null,
      })),
      stalePackagingProfileWarehouseReferences: staleProfileReferences,
    },
  };
  console.log(JSON.stringify(report, null, 2));
};

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
