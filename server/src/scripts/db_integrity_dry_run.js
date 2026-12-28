require("dotenv").config();
const mongoose = require("mongoose");
const {
  runMongoTransaction,
} = require("../services/mongo_transaction_service");

const parseArgs = (argv) => {
  const args = { execute: false, target: "test", database: null };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--execute") args.execute = true;
    if (value === "--target") args.target = argv[++index];
    if (value === "--database") args.database = argv[++index];
  }
  return args;
};

const resolveConnection = ({ execute, target, database }) => {
  if (execute && target !== "test") {
    throw new Error("Execution is allowed only for the isolated test target.");
  }
  if (target === "production") {
    throw new Error("Production database connections are prohibited.");
  }
  if (target === "test") {
    const uri = process.env.MONGO_TEST_URI;
    if (!uri) throw new Error("MONGO_TEST_URI is required.");
    const dbName = database || process.env.MONGO_TEST_DB_NAME || "the_digital_market_test";
    if (!/test/i.test(dbName)) {
      throw new Error("Test database names must contain 'test'.");
    }
    return { uri, dbName };
  }
  if (target === "development") {
    const uri = process.env.MONGO_URI;
    if (!uri) throw new Error("MONGO_URI is required.");
    const dbName = database || "test";
    if (dbName !== "test") {
      throw new Error("Development reconciliation is restricted to the test database.");
    }
    return { uri, dbName };
  }
  throw new Error("Target must be test or development.");
};

const authoritativeAvailableStock = ({ product, inventoryRows }) => {
  if (product.inventoryMode === "warehouse") {
    return inventoryRows
      .filter((row) => row.isActive !== false)
      .reduce(
        (sum, row) =>
          sum + Math.max(0, Number(row.quantity ?? 0) - Number(row.reservedQuantity ?? 0)),
        0
      );
  }
  if (product.inventoryMode === "legacy") {
    return Math.max(0, Number(product.stock ?? 0));
  }
  if (product.inventoryMode === "product") {
    if (product.hasVariants) {
      return (product.variants ?? []).reduce(
        (sum, variant) => sum + Math.max(0, Number(variant.stock ?? 0)),
        0
      );
    }
    return Math.max(0, Number(product.stock ?? 0));
  }
  return null;
};

const buildReport = async (db) => {
  const [
    warehouses,
    inventory,
    products,
    reservations,
    orders,
    carts,
    wishlists,
    profiles,
  ] = await Promise.all([
    db.collection("warehouses").find({}, { projection: { _id: 1, name: 1, isActive: 1 } }).toArray(),
    db.collection("inventories").find({}).toArray(),
    db.collection("products").find({}).toArray(),
    db.collection("inventoryreservations").find({}).toArray(),
    db.collection("orders").find({}, { projection: { _id: 1, orderStatus: 1, inventoryStatus: 1, paymentStatus: 1, items: 1 } }).toArray(),
    db.collection("carts").find({}).toArray(),
    db.collection("wishlists").find({}).toArray(),
    db.collection("shippingpackagingprofiles").find({}, { projection: { _id: 1, code: 1, warehouseIds: 1 } }).toArray(),
  ]);

  const warehouseIds = new Set(warehouses.map((row) => String(row._id)));
  const productById = new Map(products.map((row) => [String(row._id), row]));
  const warehouseById = new Map(warehouses.map((row) => [String(row._id), row]));

  const conflictRows = products.flatMap((product) => {
    const rows = [];
    if (
      product.legacyStock !== undefined &&
      product.legacyStock !== null &&
      Number.isFinite(Number(product.legacyStock)) &&
      Number(product.legacyStock) !== Number(product.stock ?? 0)
    ) {
      rows.push({
        productId: String(product._id),
        title: product.title,
        sku: product.sku,
        scope: "product",
        inventoryMode: product.inventoryMode ?? null,
        currentStock: product.stock ?? 0,
        legacyStock: product.legacyStock,
      });
    }
    for (const variant of product.variants ?? []) {
      if (
        variant.legacyStock !== undefined &&
        variant.legacyStock !== null &&
        Number.isFinite(Number(variant.legacyStock)) &&
        Number(variant.legacyStock) !== Number(variant.stock ?? 0)
      ) {
        rows.push({
          productId: String(product._id),
          title: product.title,
          sku: product.sku,
          scope: "variant",
          variantId: String(variant._id),
          variantSku: variant.sku,
          inventoryMode: product.inventoryMode ?? null,
          currentStock: variant.stock ?? 0,
          legacyStock: variant.legacyStock,
        });
      }
    }
    return rows;
  });

  const authorityRows = products.map((product) => {
    const inventoryRows = inventory.filter(
      (row) => String(row.product) === String(product._id)
    );
    const activeReservations = reservations
      .filter((row) => row.status === "active")
      .flatMap((row) => row.allocations ?? [])
      .filter((row) => String(row.product) === String(product._id));
    return {
      productId: String(product._id),
      title: product.title,
      sku: product.sku,
      inventoryMode: product.inventoryMode ?? null,
      stock: product.stock ?? 0,
      legacyStock: product.legacyStock ?? null,
      warehouseQuantities: inventoryRows.map((row) => ({
        inventoryId: String(row._id),
        warehouseId: String(row.warehouse),
        warehouse: warehouseById.get(String(row.warehouse))?.name ?? null,
        quantity: row.quantity,
        reservedQuantity: row.reservedQuantity ?? 0,
        isActive: row.isActive !== false,
      })),
      reservedQuantities: activeReservations.reduce(
        (sum, row) => sum + Number(row.quantity ?? 0),
        0
      ),
      authoritativeAvailableStock: authoritativeAvailableStock({
        product,
        inventoryRows,
      }),
    };
  });

  const staleCarts = carts
    .filter((row) => !productById.has(String(row.product)))
    .map((row) => ({
      cartId: String(row._id),
      userId: String(row.user),
      productId: String(row.product),
      variantId: row.variantId ? String(row.variantId) : null,
      quantity: row.quantity,
      expectedProductId: String(row.product),
      expectedVariantId: row.variantId ? String(row.variantId) : null,
      expectedQuantity: row.quantity,
      expectedUpdatedAt: row.updatedAt ?? null,
      reason: "product_missing",
    }));

  const staleWishlists = wishlists
    .filter((row) => !productById.has(String(row.product)))
    .map((row) => ({
      wishlistId: String(row._id),
      userId: String(row.user),
      productId: String(row.product),
      expectedProductId: String(row.product),
      expectedUpdatedAt: row.updatedAt ?? null,
      reason: "product_missing",
    }));

  const staleCartVariantReferences = carts.filter((row) => {
    if (!row.variantId) return false;
    const product = productById.get(String(row.product));
    return product && !(product.variants ?? []).some(
      (variant) => String(variant._id) === String(row.variantId)
    );
  }).map((row) => ({
    cartId: String(row._id),
    productId: String(row.product),
    variantId: String(row.variantId),
    reason: "variant_missing",
  }));

  const missingModes = authorityRows.filter((row) => row.inventoryMode === null);
  const imaxProduct = products.find((row) => row.sku === "PRD-G9ON6G");
  const gamingPhoneProduct = products.find((row) => row.sku === "PRD-9Q9ISM");
  const imax = imaxProduct
    ? authorityRows.find((row) => row.productId === String(imaxProduct._id))
    : null;
  const gamingPhone = gamingPhoneProduct
    ? authorityRows.find((row) => row.productId === String(gamingPhoneProduct._id))
    : null;
  const gamingPhoneRecord = gamingPhoneProduct
    ? inventory.find(
        (row) => String(row.product) === String(gamingPhoneProduct._id)
      )
    : null;
  const gamingReservationHistory = reservations
    .filter((row) => (row.allocations ?? []).some(
      (allocation) =>
        gamingPhoneProduct &&
        String(allocation.product) === String(gamingPhoneProduct._id)
    ))
    .map((row) => ({
      reservationId: String(row._id),
      status: row.status,
      allocations: (row.allocations ?? [])
        .filter((allocation) =>
          gamingPhoneProduct &&
          String(allocation.product) === String(gamingPhoneProduct._id)
        )
        .map((allocation) => ({
          quantity: allocation.quantity,
          warehouseId: String(allocation.warehouse),
        })),
    }));

  const staleProfileReferences = profiles.flatMap((profile) =>
    (profile.warehouseIds ?? [])
      .filter((warehouseId) => !warehouseIds.has(String(warehouseId)))
      .map((warehouseId) => ({
        profileId: String(profile._id),
        code: profile.code,
        missingWarehouseId: String(warehouseId),
      }))
  );

  return {
    authorityRows,
    conflictRows,
    missingModes,
    staleCarts,
    staleWishlists,
    staleCartVariantReferences,
    imax,
    gamingPhone,
    gamingPhoneRecord,
    gamingReservationHistory,
    historicalOrderRestorationDependencies: orders.flatMap((order) =>
      (order.items ?? []).filter((item) => {
        const product = productById.get(String(item.product));
        return item.inventoryMode === "legacy" && product?.inventoryMode === "warehouse";
      }).map((item) => ({
        orderId: String(order._id),
        orderStatus: order.orderStatus,
        inventoryStatus: order.inventoryStatus,
        paymentStatus: order.paymentStatus,
        productId: String(item.product),
        variantId: item.variantId ? String(item.variantId) : null,
      }))
    ),
    staleProfileReferences,
  };
};

const cleanupStaleReferences = async (db, dryRunItems, session = null) => {
  const carts = dryRunItems.staleCarts;
  const wishlists = dryRunItems.staleWishlists;
  const variants = dryRunItems.staleCartVariantReferences;

  let cartDeletes = 0;
  let wishlistDeletes = 0;
  let variantCartDeletes = 0;

  for (const item of carts) {
    if (item.reason !== "product_missing") continue;
    const productQuery = db.collection("products").findOne(
      { _id: new mongoose.Types.ObjectId(item.productId) },
      session ? { session } : {}
    );
    const product = await productQuery;
    if (product) continue;
    const filter = {
      _id: new mongoose.Types.ObjectId(item.cartId),
      product: new mongoose.Types.ObjectId(item.expectedProductId),
    };
    if (item.expectedVariantId) {
      filter.variantId = new mongoose.Types.ObjectId(item.expectedVariantId);
    }
    if (item.expectedUpdatedAt) {
      filter.updatedAt = item.expectedUpdatedAt;
    }
    cartDeletes += (
      await db.collection("carts").deleteMany(
        filter,
        session ? { session } : {}
      )
    ).deletedCount ?? 0;
  }

  for (const item of wishlists) {
    const productQuery = db.collection("products").findOne(
      { _id: new mongoose.Types.ObjectId(item.productId) },
      session ? { session } : {}
    );
    const product = await productQuery;
    if (product) continue;
    const filter = {
      _id: new mongoose.Types.ObjectId(item.wishlistId),
      product: new mongoose.Types.ObjectId(item.expectedProductId),
    };
    if (item.expectedUpdatedAt) filter.updatedAt = item.expectedUpdatedAt;
    wishlistDeletes += (
      await db.collection("wishlists").deleteMany(
        filter,
        session ? { session } : {}
      )
    ).deletedCount ?? 0;
  }

  for (const item of variants) {
    const productQuery = db.collection("products").findOne(
      { _id: new mongoose.Types.ObjectId(item.productId) },
      session ? { session } : {}
    );
    const product = await productQuery;
    if (
      product &&
      (product.variants ?? []).some((variant) => String(variant._id) === item.variantId)
    ) continue;
    const filter = {
      _id: new mongoose.Types.ObjectId(item.cartId),
      product: new mongoose.Types.ObjectId(item.productId),
      variantId: new mongoose.Types.ObjectId(item.variantId),
    };
    variantCartDeletes += (
      await db.collection("carts").deleteMany(
        filter,
        session ? { session } : {}
      )
    ).deletedCount ?? 0;
  }

  return { cartDeletes, wishlistDeletes, variantCartDeletes };
};

const main = async () => {
  const args = parseArgs(process.argv.slice(2));
  const connection = resolveConnection(args);
  console.log(
    JSON.stringify({
      status: args.execute ? "execute" : "dry-run",
      target: args.target,
      databaseName: connection.dbName,
    })
  );

  await mongoose.connect(connection.uri, {
    dbName: connection.dbName,
    autoCreate: false,
    autoIndex: false,
  });
  const db = mongoose.connection.db;
  const report = await buildReport(db);

  if (args.execute) {
    if (!mongoose.connection.db) {
      throw new Error("Database connection is required.");
    }
    const cleanupResult = await runMongoTransaction(async (session) => {
      return cleanupStaleReferences(db, report, session);
    });
    const writesPerformed =
      cleanupResult.cartDeletes +
      cleanupResult.wishlistDeletes +
      cleanupResult.variantCartDeletes >
      0;
    console.log(JSON.stringify({
      status: "executed",
      writesPerformed,
      databaseName: connection.dbName,
      cleanupResult,
      rollbackHint: {
        carts: "Restore deleted cart entries from the pre-migration backup by exact cartId.",
        wishlists: "Restore deleted wishlist entries from the pre-migration backup by exact wishlistId.",
      },
    }, null, 2));
    return;
  }

  console.log(JSON.stringify({
    status: "dry-run",
    writesPerformed: false,
    databaseName: connection.dbName,
    findings: {
      conflictingLegacyValues: report.conflictRows,
      missingInventoryModes: report.missingModes,
      inventoryAuthority: report.authorityRows,
      imax4Pro: report.imax,
      gamingPhoneReservedQuantity: {
        inventory: report.gamingPhoneRecord,
        reservationHistory: report.gamingReservationHistory,
      },
      staleCarts: report.staleCarts,
      staleWishlists: report.staleWishlists,
      staleCartVariantReferences: report.staleCartVariantReferences,
      historicalOrderRestorationDependencies: report.historicalOrderRestorationDependencies,
      stalePackagingProfileWarehouseReferences: report.staleProfileReferences,
    },
  }, null, 2));
};

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    });
}

module.exports = {
  parseArgs,
  resolveConnection,
  authoritativeAvailableStock,
  buildReport,
  cleanupStaleReferences,
};
