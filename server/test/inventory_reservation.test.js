const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const Inventory = require("../src/modules/inventory/inventory_model");
const InventoryReservation = require(
  "../src/modules/inventory/inventory_reservation_model"
);
const InventoryAdjustment = require(
  "../src/modules/inventory/inventory_adjustment_model"
);
const Order = require("../src/modules/orders/order_model");
const Product = require("../src/modules/products/products_model");
const Address = require("../src/modules/address/address_model");
const Cart = require("../src/modules/carts/cart_model");
const ShippingQuote = require("../src/modules/shipping/shipping_quote_model");
const inventoryService = require(
  "../src/modules/inventory/inventory_service"
);
const reservationService = require(
  "../src/modules/inventory/inventory_reservation_service"
);
const orderService = require("../src/modules/orders/order_service");
const adminOrderService = require(
  "../src/modules/orders/admin/admin_order_service"
);
const { runMongoTransaction } = require(
  "../src/services/mongo_transaction_service"
);
const orderCreationService = require(
  "../src/modules/orders/order_services/order_creation_service"
);
const {
  getShippingConfig,
} = require("../src/modules/shipping/shipping_config");
const {
  loadCheckoutContext,
  prepareShippingInput,
} = require("../src/modules/shipping/shipping_service");

const objectId = () => new mongoose.Types.ObjectId();

test("reservation schemas preserve old inventory and order defaults", async () => {
  const inventory = new Inventory({
    product: objectId(),
    warehouse: objectId(),
    quantity: 5,
  });
  assert.equal(inventory.reservedQuantity, 0);
  await inventory.validate();
  await assert.rejects(
    new Inventory({
      product: objectId(),
      warehouse: objectId(),
      quantity: 5,
      reservedQuantity: 6,
    }).validate(),
    /cannot exceed on-hand quantity/
  );
  assert.equal(
    inventoryService.getInventoryAvailableQuantity({
      quantity: 5,
      reservedQuantity: 3,
    }),
    2
  );
  assert.equal(
    inventoryService.getInventoryAvailableQuantity({ quantity: 5 }),
    5
  );

  const order = new Order({
    user: objectId(),
    shippingAddress: objectId(),
    subtotal: 5,
    totalAmount: 5,
  });
  assert.equal(order.reservationRequired, false);
  assert.equal(order.fulfilmentStatus, "not_started");
  assert.equal(order.shippingDestination, null);
  assert.ok(
    InventoryReservation.schema.indexes().some(
      ([keys, options]) => keys.order === 1 && options.unique
    )
  );
  assert.ok(
    InventoryReservation.schema.indexes().some(
      ([keys]) => keys.status === 1 && keys.expiresAt === 1
    )
  );
});

test("reservation expiry configuration has a bounded default", () => {
  const original = process.env.INVENTORY_RESERVATION_TTL_MINUTES;
  try {
    delete process.env.INVENTORY_RESERVATION_TTL_MINUTES;
    assert.equal(reservationService.getReservationTtlMs(), 15 * 60 * 1000);
    process.env.INVENTORY_RESERVATION_TTL_MINUTES = "1";
    assert.equal(reservationService.getReservationTtlMs(), 60 * 1000);
    process.env.INVENTORY_RESERVATION_TTL_MINUTES = "1440";
    assert.equal(
      reservationService.getReservationTtlMs(),
      24 * 60 * 60 * 1000
    );
    process.env.INVENTORY_RESERVATION_TTL_MINUTES = "0";
    assert.throws(reservationService.getReservationTtlMs, /must be a whole number/);
  } finally {
    if (original === undefined) {
      delete process.env.INVENTORY_RESERVATION_TTL_MINUTES;
    } else {
      process.env.INVENTORY_RESERVATION_TTL_MINUTES = original;
    }
  }
});

test("admin fulfilment cannot advance a reservation exception without stock", async () => {
  const originalFindById = Order.findById;
  const order = {
    reservationRequired: true,
    inventoryStatus: "not_deducted",
    orderStatus: "confirmed",
  };
  try {
    Order.findById = async () => order;
    await assert.rejects(
      adminOrderService.updateOrderStatus(objectId(), "shipped"),
      { statusCode: 409, code: "ORDER_INVENTORY_NOT_READY" }
    );
    assert.equal(order.orderStatus, "confirmed");
  } finally {
    Order.findById = originalFindById;
  }
});

test(
  "reservations are atomic, idempotent, expiry-safe, and settle payment once",
  {
    skip:
      !process.env.MONGO_TEST_URI ||
      !/test/i.test(
        decodeURIComponent(
          new URL(process.env.MONGO_TEST_URI).pathname
            .replace(/^\/+/, "")
            .split("/")[0]
        )
      ),
  },
  async (t) => {
    const databaseName = `tdm_reservation_test_${process.pid}_${Date.now()}`;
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

      const Warehouse = require(
        "../src/modules/warehouses/warehouse_model"
      );
      await Promise.all([
        Inventory.init(),
        InventoryReservation.init(),
        InventoryAdjustment.init(),
        Order.init(),
        Product.init(),
        Address.init(),
        Cart.init(),
        ShippingQuote.init(),
        Warehouse.init(),
      ]);

      const userId = objectId();
      const warehouse = await Warehouse.create({
        name: "Reservation Test Warehouse",
        code: `RES-${process.pid}`,
        contactPerson: "Test Contact",
        phone: "555-0100",
        email: "test@example.test",
        addressLine1: "1 Test Street",
        city: "Test City",
        state: "Test State",
        postalCode: "10000",
        country: "Test Country",
        isActive: true,
      });
      let skuIndex = 0;
      const makeProduct = async (inventoryMode = "warehouse", stock = 0) =>
        Product.create({
          title: `Reservation Product ${++skuIndex}`,
          slug: `reservation-product-${process.pid}-${skuIndex}`,
          category: objectId(),
          sku: `RES-P-${process.pid}-${skuIndex}`,
          price: 10,
          stock,
          inventoryMode,
          trackInventory: true,
          allowBackorder: false,
        });
      const assignStock = async (product, quantity) =>
        runMongoTransaction((session) =>
          inventoryService.syncProductAssignments({
            product,
            assignments: [{ warehouseId: warehouse._id, quantity }],
            adminUser: null,
            session,
          })
        );
      const makeOrder = async (
        product,
        quantity,
        paymentMethod = "Razorpay",
        shippingQuote = null
      ) =>
        Order.create({
          user: userId,
          shippingAddress: objectId(),
          shippingQuote,
          items: [
            {
              product: product._id,
              title: product.title,
              sku: product.sku,
              price: 10,
              quantity,
              subtotal: quantity * 10,
            },
          ],
          subtotal: quantity * 10,
          totalAmount: quantity * 10,
          paymentMethod,
          paymentStatus: "pending",
          orderStatus: "pending",
        });
      const reserve = async (order) =>
        runMongoTransaction(async (session) => {
          const currentOrder = await Order.findById(order._id).session(session);
          return reservationService.createOrderReservation({
            order: currentOrder,
            customerId: userId,
            session,
          });
        });
      const getInventory = (product) =>
        Inventory.findOne({
          product: product._id,
          warehouse: warehouse._id,
        });

      const contestedProduct = await makeProduct();
      await assignStock(contestedProduct, 5);
      const [firstOrder, secondOrder] = await Promise.all([
        makeOrder(contestedProduct, 4),
        makeOrder(contestedProduct, 4),
      ]);
      const contention = await Promise.allSettled([
        reserve(firstOrder),
        reserve(secondOrder),
      ]);
      assert.equal(
        contention.filter((result) => result.status === "fulfilled").length,
        1
      );
      const winner =
        contention[0].status === "fulfilled" ? firstOrder : secondOrder;
      const winnerReservation = await InventoryReservation.findOne({
        order: winner._id,
      });
      assert.equal(winnerReservation.allocations[0].quantity, 4);
      assert.equal(
        winnerReservation.allocations[0].warehouseSnapshot.warehouseName,
        warehouse.name
      );
      assert.equal(
        await inventoryService.getAvailableStock(contestedProduct._id),
        1
      );
      assert.equal((await getInventory(contestedProduct)).reservedQuantity, 4);

      await runMongoTransaction((session) =>
        reservationService.releaseOrderReservation({
          orderId: winner._id,
          session,
        })
      );
      await runMongoTransaction((session) =>
        reservationService.releaseOrderReservation({
          orderId: winner._id,
          session,
        })
      );
      assert.equal((await getInventory(contestedProduct)).reservedQuantity, 0);

      const rollbackOrder = await makeOrder(contestedProduct, 2);
      await assert.rejects(
        runMongoTransaction(async (session) => {
          const currentOrder = await Order.findById(rollbackOrder._id).session(
            session
          );
          await reservationService.createOrderReservation({
            order: currentOrder,
            customerId: userId,
            session,
          });
          throw new Error("force rollback");
        }),
        /force rollback/
      );
      assert.equal((await getInventory(contestedProduct)).reservedQuantity, 0);
      assert.equal(
        await InventoryReservation.exists({ order: rollbackOrder._id }),
        null
      );

      const paidOrder = await makeOrder(contestedProduct, 3);
      await reserve(paidOrder);
      const paid = await orderService.completePaidOrder(paidOrder._id, {
        provider: "Razorpay",
        transactionId: "reservation-test-payment",
      });
      assert.equal(paid.paymentStatus, "paid");
      assert.equal(paid.fulfilmentStatus, "ready");
      assert.equal((await getInventory(contestedProduct)).quantity, 2);
      assert.equal((await getInventory(contestedProduct)).reservedQuantity, 0);
      const consumedAdjustments = await InventoryAdjustment.countDocuments({
        order: paidOrder._id,
        reason: "Consumed payment-time inventory reservation",
      });
      assert.equal(consumedAdjustments, 1);
      const duplicateConsume = await runMongoTransaction(async (session) => {
        const currentOrder = await Order.findById(paidOrder._id).session(
          session
        );
        return reservationService.consumeOrderReservation({
          order: currentOrder,
          session,
        });
      });
      assert.equal(duplicateConsume.duplicate, true);
      await orderService.completePaidOrder(paidOrder._id, {
        provider: "Razorpay",
        transactionId: "duplicate-reservation-test-payment",
      });
      assert.equal((await getInventory(contestedProduct)).quantity, 2);

      const cancelledOrder = await makeOrder(contestedProduct, 1);
      await reserve(cancelledOrder);
      await orderService.cancelOrder(cancelledOrder._id);
      await orderService.cancelOrder(cancelledOrder._id);
      assert.equal((await getInventory(contestedProduct)).reservedQuantity, 0);

      const expiringOrder = await makeOrder(contestedProduct, 1);
      await reserve(expiringOrder);
      const reservation = await InventoryReservation.findOne({
        order: expiringOrder._id,
      });
      const expiry = new Date(reservation.expiresAt.getTime() + 1000);
      const expiryResult = await reservationService.expireInventoryReservations({
        now: expiry,
      });
      assert.equal(expiryResult.released, 1);
      assert.equal((await getInventory(contestedProduct)).reservedQuantity, 0);

      const ambiguousOrder = await makeOrder(contestedProduct, 1);
      await reserve(ambiguousOrder);
      await orderService.beginPaymentAttempt(
        ambiguousOrder._id,
        "Razorpay",
        userId
      );
      const ambiguousReservation = await InventoryReservation.findOne({
        order: ambiguousOrder._id,
      });
      await reservationService.expireInventoryReservations({
        now: new Date(ambiguousReservation.expiresAt.getTime() + 1000),
      });
      assert.equal((await getInventory(contestedProduct)).reservedQuantity, 1);
      assert.equal(
        (await Order.findById(ambiguousOrder._id)).fulfilmentStatus,
        "reconciliation_required"
      );
      const latePayment = await orderService.completePaidOrder(
        ambiguousOrder._id,
        {
          provider: "Razorpay",
          transactionId: "late-reservation-test-payment",
          captureStatus: "captured",
        }
      );
      assert.equal(latePayment.paymentStatus, "paid");
      assert.equal(latePayment.fulfilmentStatus, "ready");
      assert.equal((await getInventory(contestedProduct)).quantity, 1);
      assert.equal((await getInventory(contestedProduct)).reservedQuantity, 0);

      const lateCaptureOrder = await makeOrder(
        contestedProduct,
        1,
        "Razorpay",
        objectId()
      );
      await reserve(lateCaptureOrder);
      const releasedReservation = await InventoryReservation.findOne({
        order: lateCaptureOrder._id,
      });
      await reservationService.expireInventoryReservations({
        now: new Date(releasedReservation.expiresAt.getTime() + 1000),
      });
      const competingOrder = await makeOrder(contestedProduct, 1);
      await reserve(competingOrder);
      const unreacquirableCapture = await orderService.completePaidOrder(
        lateCaptureOrder._id,
        {
          provider: "Razorpay",
          transactionId: "unreacquirable-reservation-payment",
          captureStatus: "captured",
        }
      );
      assert.equal(unreacquirableCapture.paymentStatus, "paid");
      assert.equal(
        unreacquirableCapture.fulfilmentStatus,
        "reconciliation_required"
      );
      assert.equal((await getInventory(contestedProduct)).quantity, 1);
      assert.equal((await getInventory(contestedProduct)).reservedQuantity, 1);

      const captureOnlyProduct = await makeProduct();
      await assignStock(captureOnlyProduct, 1);
      const captureOnlyOrder = await makeOrder(
        captureOnlyProduct,
        1,
        "Razorpay",
        objectId()
      );
      await reserve(captureOnlyOrder);
      await assert.rejects(
        orderService.completePaidOrder(captureOnlyOrder._id, {
          provider: "Razorpay",
          transactionId: "authorized-only-payment",
          captureStatus: "authorized",
        }),
        { code: "RAZORPAY_PAYMENT_NOT_CAPTURED" }
      );
      assert.equal(
        (await Order.findById(captureOnlyOrder._id)).paymentStatus,
        "pending"
      );
      assert.equal((await getInventory(captureOnlyProduct)).reservedQuantity, 1);
      const capturedOrder = await orderService.completePaidOrder(
        captureOnlyOrder._id,
        {
          provider: "Razorpay",
          transactionId: "captured-payment",
          captureStatus: "captured",
        }
      );
      assert.equal(capturedOrder.fulfilmentStatus, "ready");
      await orderService.completePaidOrder(captureOnlyOrder._id, {
        provider: "Razorpay",
        transactionId: "captured-payment",
        captureStatus: "captured",
      });
      assert.equal((await getInventory(captureOnlyProduct)).quantity, 0);

      const cancellationProduct = await makeProduct();
      await assignStock(cancellationProduct, 2);
      const ambiguousCancellation = await makeOrder(cancellationProduct, 1);
      await reserve(ambiguousCancellation);
      await orderService.beginPaymentAttempt(
        ambiguousCancellation._id,
        "Razorpay",
        userId
      );
      await orderService.cancelOrder(ambiguousCancellation._id);
      const cancelledWithAttempt = await Order.findById(
        ambiguousCancellation._id
      );
      assert.equal(cancelledWithAttempt.paymentProcessing, true);
      assert.equal(
        (await Inventory.findOne({ product: cancellationProduct._id }))
          .reservedQuantity,
        1
      );
      const capturedAfterCancellation =
        await orderService.completePaidOrder(ambiguousCancellation._id, {
          provider: "Razorpay",
          transactionId: "captured-after-cancellation",
        });
      assert.equal(capturedAfterCancellation.paymentStatus, "paid");
      assert.equal(capturedAfterCancellation.orderStatus, "cancelled");
      assert.equal(
        capturedAfterCancellation.fulfilmentStatus,
        "reconciliation_required"
      );
      assert.equal(
        (await Inventory.findOne({ product: cancellationProduct._id }))
          .quantity,
        2
      );

      const legacyProduct = await makeProduct("legacy", 5);
      const legacyOrder = await makeOrder(legacyProduct, 2);
      const legacyPaidOrder = await orderService.completePaidOrder(
        legacyOrder._id
      );
      assert.equal(legacyPaidOrder.items[0].inventoryMode, "legacy");
      assert.equal((await Product.findById(legacyProduct._id)).stock, 3);
      assert.equal(legacyPaidOrder.reservationRequired, false);

      const shippingEnvironment = {
        SHIPPING_CHECKOUT_ENABLED: "true",
        SHIPPING_WEIGHT_UNIT: "kg",
        SHIPPING_DIMENSION_UNIT: "cm",
        SHIPPING_MAX_PACKAGE_WEIGHT_KG: "20",
        SHIPPING_MAX_PACKAGE_LENGTH_CM: "100",
        SHIPPING_MAX_PACKAGE_WIDTH_CM: "100",
        SHIPPING_MAX_PACKAGE_HEIGHT_CM: "100",
        SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG: "5000",
        SHIPPING_PACKAGING_WEIGHT_OVERHEAD_KG: "0",
        SHIPPING_DIMENSION_OVERHEAD_CM: "0",
        SHIPPING_MAX_PACKAGES_PER_SHIPMENT: "10",
      };
      const previousShippingEnvironment = Object.fromEntries(
        Object.keys(shippingEnvironment).map((key) => [
          key,
          process.env[key],
        ])
      );
      const originalCreateOrderReservation =
        reservationService.createOrderReservation;
      try {
        Object.assign(process.env, shippingEnvironment);
        const checkoutProduct = await makeProduct();
        checkoutProduct.shippingRequired = false;
        await checkoutProduct.save();
        await assignStock(checkoutProduct, 1);
        const address = await Address.create({
          user: userId,
          fullName: "Reservation Checkout Customer",
          phone: "555-0101",
          addressLine1: "2 Test Road",
          city: "Test City",
          state: "Test State",
          country: "Test Country",
          postalCode: "10000",
        });
        await Cart.create({
          user: userId,
          product: checkoutProduct._id,
          quantity: 1,
        });
        const request = {
          addressId: String(address._id),
          mode: "cart",
        };
        const context = await loadCheckoutContext(userId, request);
        context.userId = userId;
        const { allocations, packagePlan, inputFingerprint } =
          prepareShippingInput(context, getShippingConfig());
        const quote = await ShippingQuote.create({
          user: userId,
          request,
          destination: context.destination,
          allocations: allocations.map((allocation) => ({
            orderItemIndex: allocation.orderItemIndex,
            productId: allocation.productId,
            variantId: allocation.variantId,
            quantity: allocation.quantity,
            warehouse: allocation.warehouseSnapshot,
          })),
          packagePlan,
          customerShippingCharge: 0,
          quotedCourierCost: { amount: 0, currency: "INR" },
          inputFingerprint,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        });
        const previousOrderCount = await Order.countDocuments();
        reservationService.createOrderReservation = async () => {
          throw new Error("forced reservation failure");
        };
        await assert.rejects(
          orderCreationService.createPendingOrder(userId, {
            addressId: String(address._id),
            paymentMethod: "Razorpay",
            mode: "cart",
            shippingQuoteId: String(quote._id),
          }),
          /forced reservation failure/
        );
        assert.equal(await Order.countDocuments(), previousOrderCount);
        const rolledBackQuote = await ShippingQuote.findById(quote._id);
        assert.equal(rolledBackQuote.status, "quoted");
        assert.equal(rolledBackQuote.boundOrder, null);
        assert.equal(
          (await Inventory.findOne({ product: checkoutProduct._id }))
            .reservedQuantity,
          0
        );
      } finally {
        reservationService.createOrderReservation =
          originalCreateOrderReservation;
        for (const [key, value] of Object.entries(
          previousShippingEnvironment
        )) {
          if (value === undefined) {
            delete process.env[key];
          } else {
            process.env[key] = value;
          }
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
