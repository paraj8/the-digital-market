const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  fingerprintAddress,
  fingerprintOrderItems,
} = require("../src/modules/shipping/serviceability_evidence");

const Product = require("../src/modules/products/products_model");
const Warehouse = require("../src/modules/warehouses/warehouse_model");
const Inventory = require("../src/modules/inventory/inventory_model");
const InventoryAdjustment = require(
  "../src/modules/inventory/inventory_adjustment_model"
);
const Order = require("../src/modules/orders/order_model");
const productAdminMiddleware = require(
  "../src/modules/products/admin/product_admin_middleware"
);
const inventoryService = require(
  "../src/modules/inventory/inventory_service"
);
const warehouseService = require(
  "../src/modules/warehouses/warehouse_service"
);
const orderService = require("../src/modules/orders/order_service");
const { runMongoTransaction } = require(
  "../src/services/mongo_transaction_service"
);

const objectId = () => new mongoose.Types.ObjectId();

test("warehouse and inventory schemas enforce unique stock assignments", () => {
  const warehouseIndexes = Warehouse.schema.indexes();
  const inventoryIndexes = Inventory.schema.indexes();

  assert.ok(
    warehouseIndexes.some(
      ([keys, options]) => keys.code === 1 && options.unique === true
    )
  );
  assert.ok(
    inventoryIndexes.some(
      ([keys, options]) =>
        keys.product === 1 &&
        keys.variantId === 1 &&
        keys.warehouse === 1 &&
        options.unique === true
    )
  );
  assert.equal(Product.schema.path("inventoryMode").defaultValue, "legacy");
  assert.equal(Product.schema.path("legacyStock").defaultValue, null);
  const legacyProduct = Product.hydrate({
    _id: objectId(),
    stock: 37,
  });
  assert.equal(legacyProduct.inventoryMode, "legacy");
  assert.equal(legacyProduct.stock, 37);
});

test("warehouse inventory parsing validates quantities and isolates variants", () => {
  const warehouseId = objectId();
  const firstVariantId = objectId();
  const secondVariantId = objectId();
  const assignments = inventoryService.parseAssignments([
    { warehouseId, variantId: firstVariantId, quantity: 5 },
    { warehouseId, variantId: secondVariantId, quantity: "3" },
  ]);

  assert.equal(assignments.length, 2);
  assert.equal(assignments[0].quantity, 5);
  assert.equal(assignments[1].quantity, 3);
  assert.throws(
    () =>
      inventoryService.parseAssignments([
        { warehouseId, quantity: 4 },
        { warehouseId, quantity: 2 },
      ]),
    { statusCode: 400 }
  );
  assert.throws(
    () =>
      inventoryService.parseAssignments([
        { warehouseId, quantity: -1 },
      ]),
    { statusCode: 400 }
  );
  assert.throws(
    () =>
      inventoryService.parseAssignments([
        { warehouseId, quantity: 1.5 },
      ]),
    { statusCode: 400 }
  );
});

test("warehouse allocation prefers one location and splits only when required", () => {
  const warehouseStocks = [
    {
      quantity: 8,
      warehouse: { _id: "a", code: "A", isActive: true },
    },
    {
      quantity: 5,
      warehouse: { _id: "b", code: "B", isActive: true },
    },
    {
      quantity: 10,
      warehouse: { _id: "c", code: "C", isActive: true },
    },
    {
      quantity: 100,
      warehouse: { _id: "inactive", code: "Z", isActive: false },
    },
  ];

  assert.deepEqual(
    inventoryService
      .planWarehouseAllocations(warehouseStocks, 6)
      .map(({ warehouse, quantity }) => [warehouse.code, quantity]),
    [["A", 6]]
  );
  assert.deepEqual(
    inventoryService
      .planWarehouseAllocations(warehouseStocks, 19)
      .map(({ warehouse, quantity }) => [warehouse.code, quantity]),
    [
      ["C", 10],
      ["A", 8],
      ["B", 1],
    ]
  );
  assert.throws(
    () => inventoryService.planWarehouseAllocations(warehouseStocks, 24),
    { statusCode: 409 }
  );
});

test("warehouse administration is limited to admin and staff roles", () => {
  const runMiddleware = (role) => {
    let statusCode = null;
    let nextCalled = false;
    productAdminMiddleware(
      { user: { role } },
      {
        status(code) {
          statusCode = code;
          return this;
        },
        json() {
          return this;
        },
      },
      () => {
        nextCalled = true;
      }
    );
    return { statusCode, nextCalled };
  };

  assert.deepEqual(runMiddleware("admin"), {
    statusCode: null,
    nextCalled: true,
  });
  assert.deepEqual(runMiddleware("staff"), {
    statusCode: null,
    nextCalled: true,
  });
  assert.deepEqual(runMiddleware("customer"), {
    statusCode: 403,
    nextCalled: false,
  });
});

test(
  "warehouse assignment, payment settlement, concurrency and cancellation preserve stock history",
  {
    skip:
      !process.env.MONGO_TEST_URI ||
      !/^mongodb(\+srv)?:\/\//i.test(process.env.MONGO_TEST_URI),
  },
  async (t) => {
    const databaseName = `tdm_inv_${process.pid}_${Date.now()}`.slice(0, 38);
    let connected = false;
    try {
      await mongoose.connect(process.env.MONGO_TEST_URI, {
        dbName: databaseName,
        autoIndex: true,
      });
      connected = true;
      const hello = await mongoose.connection.db.admin().command({
        hello: 1,
      });
      if (!hello.setName && hello.msg !== "isdbgrid") {
        t.skip("MongoDB transactions require a replica set or mongos.");
        return;
      }

      const User = require("../src/modules/users/users_model");
      const Category = require(
        "../src/modules/categories/categories_model"
      );
      await Promise.all([
        User.init(),
        Category.init(),
        Product.init(),
        Warehouse.init(),
        Inventory.init(),
        InventoryAdjustment.init(),
        Order.init(),
      ]);

      const [admin] = await User.create([
        {
          fullName: "Inventory Admin",
          email: `inventory-admin-${process.pid}@example.test`,
          password: "test-password",
          role: "admin",
          isVerified: true,
        },
      ]);
      const category = await Category.create({
        name: `Inventory Test ${process.pid}`,
        slug: `inventory-test-${process.pid}`,
      });
      const warehouseInput = (code, name) => ({
        name,
        code,
        contactPerson: "Warehouse Contact",
        phone: "+1 555 555 0100",
        email: "",
        addressLine1: "100 Market Street",
        addressLine2: "",
        city: "Test City",
        state: "Test State",
        postalCode: "361001",
        country: "Test Country",
        isActive: true,
      });

      const firstWarehouse = await warehouseService.createWarehouse(
        warehouseInput("TDM-A", "Test Warehouse A")
      );
      const secondWarehouse = await warehouseService.createWarehouse(
        warehouseInput("TDM-B", "Test Warehouse B")
      );
      await assert.rejects(
        warehouseService.createWarehouse(
          warehouseInput("TDM-A", "Duplicate Warehouse")
        ),
        { statusCode: 409 }
      );

      const product = await Product.create({
        title: "Test Warehouse Product",
        slug: `test-warehouse-product-${process.pid}`,
        category: category._id,
        sku: `TDM-TEST-${process.pid}`,
        price: 10,
        stock: 0,
        inventoryMode: "warehouse",
        trackInventory: true,
        allowBackorder: false,
      });
      await runMongoTransaction((session) =>
        inventoryService.syncProductAssignments({
          product,
          assignments: [
            {
              warehouseId: firstWarehouse._id,
              quantity: 5,
            },
            {
              warehouseId: secondWarehouse._id,
              quantity: 4,
            },
          ],
          adminUser: admin._id,
          session,
        })
      );
      assert.equal(
        await inventoryService.getAvailableStock(product._id),
        9
      );
      await runMongoTransaction((session) =>
        inventoryService.adjustInventory({
          productId: product._id,
          variantId: null,
          warehouseId: firstWarehouse._id,
          delta: 1,
          reason: "Receiving test stock",
          adminUser: admin._id,
          session,
        })
      );
      assert.equal(
        await inventoryService.getAvailableStock(product._id),
        10
      );
      const manualAdjustment = await InventoryAdjustment.findOne({
        product: product._id,
        adjustmentType: "manual_adjustment",
      }).lean();
      assert.equal(manualAdjustment.previousQuantity, 5);
      assert.equal(manualAdjustment.newQuantity, 6);
      assert.equal(String(manualAdjustment.adminUser), String(admin._id));

      const variantProduct = await Product.create({
        title: "Test Variant Warehouse Product",
        slug: `test-variant-warehouse-product-${process.pid}`,
        category: category._id,
        sku: `TDM-VARIANT-${process.pid}`,
        price: 10,
        stock: 0,
        inventoryMode: "warehouse",
        trackInventory: true,
        allowBackorder: false,
        hasVariants: true,
        variants: [
          {
            attributes: { Color: "Blue" },
            sku: `TDM-BLUE-${process.pid}`,
            price: 10,
            stock: 0,
          },
          {
            attributes: { Color: "Red" },
            sku: `TDM-RED-${process.pid}`,
            price: 10,
            stock: 0,
          },
        ],
      });
      await runMongoTransaction((session) =>
        inventoryService.syncProductAssignments({
          product: variantProduct,
          assignments: [
            {
              warehouseId: firstWarehouse._id,
              variantId: variantProduct.variants[0]._id,
              quantity: 2,
            },
            {
              warehouseId: firstWarehouse._id,
              variantId: variantProduct.variants[1]._id,
              quantity: 6,
            },
          ],
          adminUser: admin._id,
          session,
        })
      );
      assert.equal(
        await inventoryService.getAvailableStock(
          variantProduct._id,
          variantProduct.variants[0]._id
        ),
        2
      );
      assert.equal(
        await inventoryService.getAvailableStock(
          variantProduct._id,
          variantProduct.variants[1]._id
        ),
        6
      );

      await assert.rejects(
        runMongoTransaction(async (session) =>
          inventoryService.syncProductAssignments({
            product: await Product.findById(variantProduct._id).session(session),
            assignments: [
              {
                warehouseId: firstWarehouse._id,
                variantId: variantProduct.variants[0]._id,
                variantAttributes: { Color: "Blue" },
                quantity: 2,
              },
              {
                warehouseId: firstWarehouse._id,
                variantAttributes: { Color: "Blue" },
                quantity: 1,
              },
            ],
            adminUser: admin._id,
            session,
          })
        ),
        { statusCode: 400 }
      );

      const makeOrder = async (targetProduct, quantity) =>
        (async () => {
          const addressId = objectId();
          const destination = {
            fullName: "Warehouse Test Customer",
            phone: "555-0100",
            addressLine1: "1 Test Street",
            addressLine2: "",
            landmark: "",
            city: "Test City",
            state: "Test State",
            country: "India",
            postalCode: "361001",
            addressType: "home",
          };
          const items = [
            {
              product: targetProduct._id,
              title: targetProduct.title,
              sku: targetProduct.sku,
              price: 10,
              quantity,
              subtotal: quantity * 10,
              inventoryMode: "warehouse",
              shippingRequired: true,
              isDigital: false,
            },
          ];
          return Order.create({
          user: admin._id,
          shippingAddress: addressId,
          shippingDestination: destination,
          shippingServiceabilityEvidence: {
            providerId: "delhivery",
            customerId: admin._id,
            addressId,
            pinCode: "361001",
            serviceable: true,
            prepaidSupported: true,
            pickupSupported: true,
            outOfDeliveryArea: false,
            addressFingerprint: fingerprintAddress(destination),
            orderItemsFingerprint: fingerprintOrderItems(items),
            verifiedAt: new Date(),
            expiresAt: new Date(Date.now() + 3600000),
            boundAt: new Date(),
          },
          items,
          subtotal: quantity * 10,
          totalAmount: quantity * 10,
          paymentStatus: "pending",
          orderStatus: "pending",
        });
        })();

      const order = await makeOrder(product, 7);
      const paidOrder = await orderService.completePaidOrder(order._id, {
        provider: "CashFree",
        transactionId: "test-payment-id",
      });
      assert.equal(paidOrder.paymentStatus, "paid");
      assert.equal(paidOrder.inventoryStatus, "deducted");
      assert.equal(
        paidOrder.items[0].allocations.reduce(
          (sum, allocation) => sum + allocation.quantity,
          0
        ),
        7
      );
      const originalAllocationName =
        paidOrder.items[0].allocations[0].warehouseName;
      await warehouseService.updateWarehouse(firstWarehouse._id, {
        name: "Renamed Warehouse A",
        addressLine1: "200 New Market Street",
      });

      const duplicateSettlement = await orderService.completePaidOrder(
        order._id,
        {
          provider: "Razorpay",
          transactionId: "duplicate-webhook-payment",
        }
      );
      assert.equal(duplicateSettlement.paymentStatus, "paid");
      assert.equal(
        await inventoryService.getAvailableStock(product._id),
        3
      );
      assert.equal(
        duplicateSettlement.items[0].allocations[0].warehouseName,
        originalAllocationName
      );

      const cancelledOrder = await orderService.cancelOrder(order._id);
      assert.equal(cancelledOrder.inventoryStatus, "restored");
      assert.equal(
        await inventoryService.getAvailableStock(product._id),
        10
      );
      assert.equal(
        cancelledOrder.items[0].allocations[0].warehouseName,
        originalAllocationName
      );

      await warehouseService.updateWarehouse(secondWarehouse._id, {
        isActive: false,
      });
      assert.equal(
        await inventoryService.getAvailableStock(product._id),
        6
      );
      await assert.rejects(
        runMongoTransaction(async (session) =>
          inventoryService.syncProductAssignments({
            product: await Product.findById(product._id).session(session),
            assignments: [
              {
                warehouseId: firstWarehouse._id,
                quantity: 6,
              },
              {
                warehouseId: secondWarehouse._id,
                quantity: 5,
              },
            ],
            adminUser: admin._id,
            session,
          })
        ),
        { statusCode: 400 }
      );
      await warehouseService.updateWarehouse(secondWarehouse._id, {
        isActive: true,
      });
      assert.equal(
        await inventoryService.getAvailableStock(product._id),
        10
      );

      const concurrentProduct = await Product.create({
        title: "Concurrent Stock Test",
        slug: `concurrent-stock-test-${process.pid}`,
        category: category._id,
        sku: `TDM-CONCURRENT-${process.pid}`,
        price: 10,
        stock: 0,
        inventoryMode: "warehouse",
        trackInventory: true,
        allowBackorder: false,
      });
      await runMongoTransaction((session) =>
        inventoryService.syncProductAssignments({
          product: concurrentProduct,
          assignments: [
            { warehouseId: firstWarehouse._id, quantity: 5 },
          ],
          adminUser: admin._id,
          session,
        })
      );
      const [firstOrder, secondOrder] = await Promise.all([
        makeOrder(concurrentProduct, 4),
        makeOrder(concurrentProduct, 4),
      ]);
      const concurrentResults = await Promise.allSettled([
        orderService.completePaidOrder(firstOrder._id),
        orderService.completePaidOrder(secondOrder._id),
      ]);
      assert.equal(
        concurrentResults.filter((result) => result.status === "fulfilled")
          .length,
        1
      );
      assert.equal(
        await inventoryService.getAvailableStock(concurrentProduct._id),
        1
      );
      const insufficientOrder = await makeOrder(concurrentProduct, 2);
      await assert.rejects(
        orderService.completePaidOrder(insufficientOrder._id),
        { statusCode: 409 }
      );
      const failedPaymentOrder = await makeOrder(concurrentProduct, 1);
      await orderService.failOrder(
        failedPaymentOrder._id,
        "Simulated failed payment"
      );
      assert.equal(
        await inventoryService.getAvailableStock(concurrentProduct._id),
        1
      );
      const cancelledPendingOrder = await makeOrder(product, 1);
      await orderService.cancelOrder(cancelledPendingOrder._id);
      const lateFailure = await orderService.failOrder(
        cancelledPendingOrder._id,
        "Late failure notification"
      );
      assert.equal(lateFailure.orderStatus, "cancelled");
      const remainingOrders = await Order.find({
        _id: { $in: [firstOrder._id, secondOrder._id] },
      }).lean();
      assert.equal(
        remainingOrders.filter((entry) => entry.paymentStatus === "paid")
          .length,
        1
      );
    } finally {
      if (connected) {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
      }
    }
  }
);
