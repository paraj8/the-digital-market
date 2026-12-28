const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const express = require("express");
const http = require("node:http");
const jwt = require("jsonwebtoken");

const Product = require("../src/modules/products/products_model");
const Category = require("../src/modules/categories/categories_model");
const Warehouse = require("../src/modules/warehouses/warehouse_model");
const Inventory = require("../src/modules/inventory/inventory_model");
const InventoryAdjustment = require("../src/modules/inventory/inventory_adjustment_model");
const InventoryReservation = require("../src/modules/inventory/inventory_reservation_model");
const Order = require("../src/modules/orders/order_model");
const Shipment = require("../src/modules/shipping/shipment_model");
const Cart = require("../src/modules/carts/cart_model");
const Wishlist = require("../src/modules/wishlist/wishlist_model");
const User = require("../src/modules/users/users_model");
const adminProductRoutes = require(
  "../src/modules/products/admin/admin_product_routes"
);
const adminProductService = require("../src/modules/products/admin/admin_product_service");
const warehouseService = require("../src/modules/warehouses/warehouse_service");
const inventoryService = require("../src/modules/inventory/inventory_service");
const orderService = require("../src/modules/orders/order_service");

test(
  "product, warehouse and inventory source safety operations persist atomically",
  {
    skip:
      !process.env.MONGO_TEST_URI ||
      !/^mongodb(\+srv)?:\/\//i.test(process.env.MONGO_TEST_URI),
  },
  async (t) => {
    const databaseName =
      `tdm_safety_${process.pid}_${Date.now()}`.slice(0, 38);
    let connected = false;
    try {
      await mongoose.connect(process.env.MONGO_TEST_URI, {
        dbName: databaseName,
        autoIndex: true,
        serverSelectionTimeoutMS: 10000,
      });
      connected = true;
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      if (!hello.setName && hello.msg !== "isdbgrid") {
        t.skip("MongoDB transactions require a replica set or mongos.");
        return;
      }

      await Promise.all([
        User.init(),
        Category.init(),
        Product.init(),
        Warehouse.init(),
        Inventory.init(),
        InventoryAdjustment.init(),
        InventoryReservation.init(),
        Order.init(),
        Shipment.init(),
        Cart.init(),
        Wishlist.init(),
      ]);

      const category = await Category.create({
        name: "Safety Test",
        slug: `safety-test-${process.pid}-${Date.now()}`,
      });
      const warehouse = await Warehouse.create({
        name: "Safety Warehouse",
        code: `SAFE-${process.pid}`,
        contactPerson: "Test Contact",
        phone: "555-0100",
        addressLine1: "1 Test Street",
        city: "Test City",
        state: "Test State",
        postalCode: "361001",
        country: "Test Country",
        isActive: true,
      });

      const legacyProduct = await Product.create({
        title: "Legacy Safety Product",
        slug: `legacy-safety-${process.pid}-${Date.now()}`,
        category: category._id,
        sku: `SAFE-LEGACY-${process.pid}`,
        price: 100,
        stock: 7,
        legacyStock: 7,
        inventoryMode: "legacy",
        trackInventory: true,
        allowBackorder: false,
        isDigital: false,
        weight: 0.2,
        weightUnit: "kg",
        length: 10,
        width: 10,
        height: 10,
        packagingType: "carton",
      });
      const legacyCart = await Cart.create({
        user: new mongoose.Types.ObjectId(),
        product: legacyProduct._id,
        quantity: 1,
      });
      const legacyWishlist = await Wishlist.create({
        user: new mongoose.Types.ObjectId(),
        product: legacyProduct._id,
      });
      const unrelatedCart = await Cart.create({
        user: new mongoose.Types.ObjectId(),
        product: new mongoose.Types.ObjectId(),
        quantity: 1,
      });

      let preview = await adminProductService.getProductDeletionPreview(
        String(legacyProduct._id)
      );
      assert.equal(preview.canDelete, true);
      assert.equal(preview.product.remainingStock, 7);
      await adminProductService.deleteProduct(
        String(legacyProduct._id),
        null
      );
      assert.equal(
        await Product.exists({
          _id: legacyProduct._id,
          isDeleted: true,
          isActive: false,
        }).then(Boolean),
        true
      );
      assert.equal(
        await Cart.exists({ _id: legacyCart._id }),
        null
      );
      assert.equal(
        await Wishlist.exists({ _id: legacyWishlist._id }),
        null
      );
      assert.equal(
        await Cart.exists({ _id: unrelatedCart._id }).then(Boolean),
        true
      );

      const switchingProduct = await Product.create({
        title: "Switching Safety Product",
        slug: `switching-safety-${process.pid}-${Date.now()}`,
        category: category._id,
        sku: `SAFE-SWITCH-${process.pid}`,
        price: 150,
        stock: 5,
        legacyStock: 99,
        inventoryMode: "legacy",
        trackInventory: true,
        allowBackorder: false,
        isDigital: false,
        weight: 0.25,
        weightUnit: "kg",
        length: 10,
        width: 10,
        height: 10,
        packagingType: "carton",
      });
      const switchedToWarehouse = await adminProductService.updateProduct(
        String(switchingProduct._id),
        {
          inventoryMode: "warehouse",
          warehouseInventory: [{
            warehouseId: String(warehouse._id),
            variantId: null,
            quantity: 5,
          }],
          isDigital: "false",
          weightInGrams: "250",
          packagingType: "carton",
          hasVariants: "false",
        }
      );
      assert.equal(switchedToWarehouse.inventoryMode, "warehouse");
      assert.equal(
        await Inventory.countDocuments({ product: switchingProduct._id }),
        1
      );
      assert.equal(
        (await Inventory.findOne({ product: switchingProduct._id })).quantity,
        5
      );

      const switchedToLegacy = await adminProductService.updateProduct(
        String(switchingProduct._id),
        {
          inventoryMode: "legacy",
          isDigital: "false",
          weightInGrams: "250",
          packagingType: "carton",
          hasVariants: "false",
        }
      );
      assert.equal(switchedToLegacy.inventoryMode, "legacy");
      assert.equal(switchedToLegacy.stock, 5);
      assert.equal(
        await Inventory.countDocuments({ product: switchingProduct._id }),
        0
      );

      const historicalLegacyProduct = await Product.create({
        title: "Historical Legacy Product",
        slug: `historical-legacy-${process.pid}-${Date.now()}`,
        category: category._id,
        sku: `SAFE-HISTORICAL-${process.pid}`,
        price: 110,
        stock: 2,
        legacyStock: 2,
        inventoryMode: "legacy",
        trackInventory: true,
        allowBackorder: false,
        isDigital: false,
        weight: 0.2,
        weightUnit: "kg",
        length: 10,
        width: 10,
        height: 10,
        packagingType: "carton",
      });
      const historicalOrder = await Order.create({
        user: new mongoose.Types.ObjectId(),
        shippingAddress: new mongoose.Types.ObjectId(),
        items: [{
          product: historicalLegacyProduct._id,
          title: historicalLegacyProduct.title,
          sku: historicalLegacyProduct.sku,
          price: 110,
          quantity: 1,
          subtotal: 110,
          inventoryMode: "legacy",
          stockDeductedQuantity: 1,
        }],
        subtotal: 110,
        totalAmount: 110,
        paymentStatus: "paid",
        orderStatus: "pending",
        inventoryStatus: "deducted",
        reservationRequired: false,
      });

      await assert.rejects(
        adminProductService.updateProduct(
          String(historicalLegacyProduct._id),
          {
            inventoryMode: "warehouse",
            warehouseInventory: [{
              warehouseId: String(warehouse._id),
              variantId: null,
              quantity: 2,
            }],
            isDigital: "false",
            weightInGrams: "200",
            packagingType: "carton",
            hasVariants: "false",
          }
        ),
        (error) =>
          error.statusCode === 409 &&
          /unresolved orders/.test(error.message)
      );

      historicalLegacyProduct.inventoryMode = "warehouse";
      await historicalLegacyProduct.save();
      await assert.rejects(
        orderService.cancelOrder(historicalOrder._id),
        (error) =>
          error.statusCode === 409 &&
          error.code === "ORDER_INVENTORY_SOURCE_CHANGED"
      );
      const unchangedProduct = await Product.findById(
        historicalLegacyProduct._id
      );
      assert.equal(unchangedProduct.stock, 2);
      assert.equal(unchangedProduct.legacyStock, 2);

      const zeroStaleLegacyProduct = await Product.create({
        title: "Zero Stale Legacy Product",
        slug: `zero-stale-${process.pid}-${Date.now()}`,
        category: category._id,
        sku: `SAFE-ZERO-${process.pid}`,
        price: 120,
        stock: 0,
        legacyStock: 9,
        inventoryMode: "warehouse",
        trackInventory: true,
        allowBackorder: false,
        isDigital: false,
        weight: 0.2,
        weightUnit: "kg",
        length: 10,
        width: 10,
        height: 10,
        packagingType: "carton",
      });
      const unresolvedOrder = await Order.create({
        user: new mongoose.Types.ObjectId(),
        shippingAddress: new mongoose.Types.ObjectId(),
        items: [{
          product: zeroStaleLegacyProduct._id,
          title: zeroStaleLegacyProduct.title,
          sku: zeroStaleLegacyProduct.sku,
          price: 120,
          quantity: 1,
          subtotal: 120,
        }],
        subtotal: 120,
        totalAmount: 120,
        paymentStatus: "pending",
        orderStatus: "pending",
      });
      await assert.rejects(
        adminProductService.updateProduct(
          String(zeroStaleLegacyProduct._id),
          {
            inventoryMode: "legacy",
            isDigital: "false",
            weightInGrams: "200",
            packagingType: "carton",
            hasVariants: "false",
          }
        ),
        (error) =>
          error.statusCode === 409 &&
          /unresolved orders/.test(error.message)
      );
      await Order.deleteMany({ _id: unresolvedOrder._id });
      await inventoryService.syncProductAssignments({
        product: zeroStaleLegacyProduct,
        assignments: [{
          warehouseId: warehouse._id,
          variantId: null,
          quantity: 0,
        }],
        adminUser: null,
        session: null,
      });
      const zeroTransition = await adminProductService.updateProduct(
        String(zeroStaleLegacyProduct._id),
        {
          inventoryMode: "legacy",
          isDigital: "false",
          weightInGrams: "200",
          packagingType: "carton",
          hasVariants: "false",
        }
      );
      assert.equal(zeroTransition.inventoryMode, "legacy");
      assert.equal(zeroTransition.stock, 0);
      assert.equal(
        await Inventory.countDocuments({ product: zeroStaleLegacyProduct._id }),
        0
      );

      const variantLegacyProduct = await Product.create({
        title: "Variant Legacy Product",
        slug: `variant-legacy-${process.pid}-${Date.now()}`,
        category: category._id,
        sku: `SAFE-VARIANT-${process.pid}`,
        price: 175,
        stock: 0,
        hasVariants: true,
        variantAttributes: [{ name: "Color", values: ["Red"] }],
        variants: [{
          attributes: { Color: "Red" },
          sku: `SAFE-RED-${process.pid}`,
          price: 175,
          stock: 4,
          legacyStock: 99,
          isActive: true,
          weight: 0.2,
          weightUnit: "kg",
          length: 10,
          width: 10,
          height: 10,
        }],
        inventoryMode: "legacy",
        trackInventory: true,
        allowBackorder: false,
        isDigital: false,
        weight: 0.2,
        weightUnit: "kg",
        length: 10,
        width: 10,
        height: 10,
        packagingType: "carton",
      });
      const switchedVariantToWarehouse =
        await adminProductService.updateProduct(
          String(variantLegacyProduct._id),
          {
            inventoryMode: "warehouse",
            warehouseInventory: [{
              warehouseId: String(warehouse._id),
              variantId: String(variantLegacyProduct.variants[0]._id),
              quantity: 4,
            }],
            isDigital: "false",
            weightInGrams: "200",
            packagingType: "carton",
            hasVariants: "true",
            variantAttributes: JSON.stringify([
              { name: "Color", values: ["Red"] },
            ]),
            variants: JSON.stringify([{
              _id: String(variantLegacyProduct.variants[0]._id),
              attributes: { Color: "Red" },
              sku: variantLegacyProduct.variants[0].sku,
              costPrice: 100,
              price: 175,
              salePrice: 150,
              stock: 0,
              stock: 4,
              legacyStock: 99,
              isActive: true,
              weightInGrams: 200,
              length: 10,
              width: 10,
              height: 10,
            }]),
          }
        );
      assert.equal(switchedVariantToWarehouse.inventoryMode, "warehouse");
      assert.equal(
        (await Inventory.findOne({
          product: variantLegacyProduct._id,
          variantId: variantLegacyProduct.variants[0]._id,
        })).quantity,
        4
      );

      const disabledTrackingProduct = await Product.create({
        title: "Disabled Tracking Product",
        slug: `disabled-tracking-${process.pid}-${Date.now()}`,
        category: category._id,
        sku: `SAFE-DISABLED-${process.pid}`,
        price: 50,
        stock: 2,
        legacyStock: 2,
        inventoryMode: "legacy",
        trackInventory: false,
        allowBackorder: false,
        isDigital: false,
        weight: 0.1,
        weightUnit: "kg",
        length: 10,
        width: 10,
        height: 10,
        packagingType: "carton",
      });
      await assert.rejects(
        adminProductService.updateProduct(
          String(disabledTrackingProduct._id),
          {
            inventoryMode: "warehouse",
            warehouseInventory: [{
              warehouseId: String(warehouse._id),
              quantity: 2,
            }],
            trackInventory: "false",
            isDigital: "false",
            weightInGrams: "100",
            packagingType: "carton",
            hasVariants: "false",
          }
        ),
        (error) =>
          error.statusCode === 409 &&
          /track stock/.test(error.message)
      );

      const missingWarehouseProduct = await Product.create({
        title: "Missing Warehouse Product",
        slug: `missing-warehouse-${process.pid}-${Date.now()}`,
        category: category._id,
        sku: `SAFE-MISSING-${process.pid}`,
        price: 75,
        stock: 2,
        legacyStock: 2,
        inventoryMode: "legacy",
        trackInventory: true,
        allowBackorder: false,
        isDigital: false,
        weight: 0.1,
        weightUnit: "kg",
        length: 10,
        width: 10,
        height: 10,
        packagingType: "carton",
      });
      await assert.rejects(
        adminProductService.updateProduct(
          String(missingWarehouseProduct._id),
          {
            inventoryMode: "warehouse",
            warehouseInventory: [{
              warehouseId: String(new mongoose.Types.ObjectId()),
              quantity: 2,
            }],
            isDigital: "false",
            weightInGrams: "100",
            packagingType: "carton",
            hasVariants: "false",
          }
        ),
        (error) => error.statusCode === 404
      );
      assert.equal(
        (await Product.findById(missingWarehouseProduct._id)).inventoryMode,
        "legacy"
      );

      const warehouseProduct = await Product.create({
        title: "Warehouse Safety Product",
        slug: `warehouse-safety-${process.pid}-${Date.now()}`,
        category: category._id,
        sku: `SAFE-WAREHOUSE-${process.pid}`,
        price: 200,
        stock: 0,
        hasVariants: true,
        variantAttributes: [{ name: "Color", values: ["Black"] }],
        variants: [{
          attributes: { Color: "Black" },
          sku: `SAFE-BLACK-${process.pid}`,
          price: 200,
          stock: 0,
          legacyStock: 3,
          isActive: true,
        }],
        inventoryMode: "warehouse",
        trackInventory: true,
        allowBackorder: false,
        isDigital: false,
        weight: 0.3,
        weightUnit: "kg",
        length: 12,
        width: 12,
        height: 12,
        packagingType: "carton",
      });
      await inventoryService.syncProductAssignments({
        product: warehouseProduct,
        assignments: [{
          warehouseId: warehouse._id,
          variantId: warehouseProduct.variants[0]._id,
          quantity: 11,
        }],
        adminUser: null,
        session: null,
      });

      preview = await adminProductService.getProductDeletionPreview(
        String(warehouseProduct._id)
      );
      assert.equal(preview.product.remainingStock, 11);
      assert.equal(preview.warehouses.length, 1);
      assert.equal(preview.warehouses[0].variants[0].quantity, 11);

      await assert.rejects(
        warehouseService.deleteWarehouse(String(warehouse._id)),
        (error) =>
          error.statusCode === 409 &&
          /remaining product\/variant stock/.test(error.message)
      );

      const reservation = await InventoryReservation.create({
        order: new mongoose.Types.ObjectId(),
        customer: new mongoose.Types.ObjectId(),
        allocations: [{
          orderItemIndex: 0,
          product: warehouseProduct._id,
          variantId: warehouseProduct.variants[0]._id,
          warehouse: warehouse._id,
          quantity: 2,
          warehouseSnapshot: {
            warehouseName: warehouse.name,
            warehouseCode: warehouse.code,
            contactPerson: warehouse.contactPerson,
            phone: warehouse.phone,
            email: warehouse.email,
            addressLine1: warehouse.addressLine1,
            addressLine2: warehouse.addressLine2,
            city: warehouse.city,
            state: warehouse.state,
            postalCode: warehouse.postalCode,
            country: warehouse.country,
          },
        }],
        status: "active",
        expiresAt: new Date(Date.now() + 60000),
      });

      preview = await adminProductService.getProductDeletionPreview(
        String(warehouseProduct._id)
      );
      assert.equal(preview.canDelete, false);
      await assert.rejects(
        adminProductService.deleteProduct(String(warehouseProduct._id)),
        (error) =>
          error.statusCode === 409 &&
          /active reservations/.test(error.message)
      );
      await assert.rejects(
        adminProductService.updateProduct(
          String(warehouseProduct._id),
          {
            inventoryMode: "legacy",
            stock: "11",
            warehouseInventory: [{
              warehouseId: String(warehouse._id),
              variantId: String(warehouseProduct.variants[0]._id),
              quantity: 11,
            }],
            isDigital: "false",
            weightInGrams: "300",
            packagingType: "carton",
            hasVariants: "false",
          }
        ),
        (error) =>
          error.statusCode === 409 &&
          /active inventory reservations/.test(error.message)
      );
      assert.equal(
        (await Product.findById(warehouseProduct._id)).inventoryMode,
        "warehouse"
      );
      assert.equal(
        await Inventory.countDocuments({ product: warehouseProduct._id }),
        1
      );

      await InventoryReservation.deleteMany({ _id: reservation._id });

      const switchedWarehouseProduct = await adminProductService.updateProduct(
        String(warehouseProduct._id),
        {
          inventoryMode: "legacy",
          stock: "11",
          warehouseInventory: [{
            warehouseId: String(warehouse._id),
            variantId: String(warehouseProduct.variants[0]._id),
            quantity: 11,
          }],
          isDigital: "false",
          weightInGrams: "300",
          packagingType: "carton",
          hasVariants: "true",
          variantAttributes: JSON.stringify([
            { name: "Color", values: ["Black"] },
          ]),
          variants: JSON.stringify([{
            _id: String(warehouseProduct.variants[0]._id),
            attributes: { Color: "Black" },
            sku: warehouseProduct.variants[0].sku,
            costPrice: 100,
            price: 200,
            salePrice: 180,
            stock: 0,
            legacyStock: 3,
            isActive: true,
            weightInGrams: 300,
            length: 12,
            width: 12,
            height: 12,
          }]),
        }
      );
      assert.equal(switchedWarehouseProduct.inventoryMode, "legacy");
      const afterMode = await Product.findById(warehouseProduct._id);
      assert.equal(afterMode.inventoryMode, "legacy");
      assert.equal(afterMode.variants[0].stock, 11);
      assert.equal(afterMode.variants[0].legacyStock, null);
      assert.equal(await Inventory.countDocuments({ product: warehouseProduct._id }), 0);

      const deletionPreview = await adminProductService.getProductDeletionPreview(
        String(warehouseProduct._id)
      );
      assert.equal(deletionPreview.canDelete, true);
      await adminProductService.deleteProduct(String(warehouseProduct._id), null);
      assert.equal(
        await Product.exists({
          _id: warehouseProduct._id,
          isDeleted: true,
          isActive: false,
        }).then(Boolean),
        true
      );

      const previousJwtSecret = process.env.JWT_SECRET;
      process.env.JWT_SECRET = `inventory-http-test-${process.pid}`;
      const httpAdmin = await User.create({
        fullName: "Inventory HTTP Admin",
        email: `inventory-http-${process.pid}@example.test`,
        phone: "+15550000001",
        password: "test-password",
        role: "admin",
        isVerified: true,
      });
      const httpProduct = await Product.create({
        title: "HTTP Inventory Product",
        slug: `http-inventory-${process.pid}-${Date.now()}`,
        category: category._id,
        sku: `SAFE-HTTP-${process.pid}`,
        price: 125,
        stock: 0,
        legacyStock: 5,
        inventoryMode: "warehouse",
        trackInventory: true,
        allowBackorder: false,
        isDigital: false,
        weight: 0.25,
        weightUnit: "kg",
        length: 10,
        width: 10,
        height: 10,
        packagingType: "carton",
      });
      await inventoryService.syncProductAssignments({
        product: httpProduct,
        assignments: [{
          warehouseId: warehouse._id,
          variantId: null,
          quantity: 5,
        }],
        adminUser: httpAdmin._id,
        session: null,
      });

      const app = express();
      app.use(express.json());
      app.use("/api/v1/admin/products", adminProductRoutes);
      const server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      try {
        const token = jwt.sign(
          {
            id: String(httpAdmin._id),
            role: "admin",
            authVersion: Number(httpAdmin.authVersion ?? 0),
          },
          process.env.JWT_SECRET
        );
        const form = new FormData();
        form.append("inventoryMode", "legacy");
        form.append("warehouseInventory", JSON.stringify([{
          warehouseId: String(warehouse._id),
          variantId: null,
          quantity: 5,
        }]));
        form.append("stock", "5");
        form.append("hasVariants", "false");
        form.append("isDigital", "false");
        form.append("weightInGrams", "250");
        form.append("packagingType", "carton");
        form.append("trackInventory", "true");
        form.append("allowBackorder", "false");
        const response = await fetch(
          `http://127.0.0.1:${server.address().port}/api/v1/admin/products/${httpProduct._id}`,
          {
            method: "PUT",
            headers: { authorization: `Bearer ${token}` },
            body: form,
          }
        );
        const body = await response.json();
        assert.equal(response.status, 200, JSON.stringify(body));
        assert.equal(body.data.inventoryMode, "legacy");
        assert.equal(body.data.stock, 5);
        assert.equal(
          await Inventory.countDocuments({ product: httpProduct._id }),
          0
        );
      } finally {
        if (server.listening) {
          server.closeAllConnections?.();
          await new Promise((resolve) => server.close(resolve));
        }
        if (previousJwtSecret === undefined) {
          delete process.env.JWT_SECRET;
        } else {
          process.env.JWT_SECRET = previousJwtSecret;
        }
      }
    } finally {
      if (connected) {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
      }
    }
  }
);
