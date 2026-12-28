const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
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
const {
  fingerprintAddress,
  fingerprintOrderItems,
  hasValidOrderServiceabilityEvidence,
  isPhysicalOrder,
} = require("../src/modules/shipping/serviceability_evidence");
const {
  buildVerificationFingerprint,
} = require("../src/modules/shipping/measurement_verification");
const Cart = require("../src/modules/carts/cart_model");
const ShippingQuote = require("../src/modules/shipping/shipping_quote_model");
const delhiveryRateFixtures = require("./fixtures/delhivery_rate_responses.json");
const inventoryService = require(
  "../src/modules/inventory/inventory_service"
);
const ShippingPackagingProfile = require(
  "../src/modules/shipping/shipping_packaging_profile_model"
);
const {
  buildPackagingProfileFingerprint,
  isPackagingProfileVerified,
} = require("../src/modules/shipping/shipping_packaging_profile_verification");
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
  createShippingService,
} = require("../src/modules/shipping/shipping_service");
const {
  createDelhiveryAdapter,
} = require("../src/modules/shipping/providers/delhivery/delhivery_adapter");
const {
  getRazorpayPaymentExpectation,
  providerPaymentMatchesOrder,
} = require("../src/modules/razorpay/razorpay_amount");
const {
  createRazorpayOrder,
  verifyRazorpayPayment,
} = require("../src/modules/razorpay/razorpay_service");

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
      !/^mongodb(\+srv)?:\/\//i.test(process.env.MONGO_TEST_URI),
  },
  async (t) => {
    const databaseName = `tdm_res_${process.pid}_${Date.now()}`.slice(0, 38);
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
      const ShippingServiceabilityEvidence = require(
        "../src/modules/shipping/serviceability_evidence_model"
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
        ShippingServiceabilityEvidence.init(),
        Warehouse.init(),
        ShippingPackagingProfile.init(),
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
        postalCode: "361001",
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
      const assignStock = async (product, quantity, variantId = null) =>
        runMongoTransaction((session) =>
          inventoryService.syncProductAssignments({
            product,
            assignments: [
              { warehouseId: warehouse._id, variantId, quantity },
            ],
            adminUser: null,
            session,
          })
        );
      const makeOrder = async (
        product,
        quantity,
        paymentMethod = "Razorpay",
        shippingQuote = null
      ) => {
        const addressId = objectId();
        const destination = {
          fullName: "Reservation Test Customer",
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
            product: product._id,
            title: product.title,
            sku: product.sku,
            price: 10,
            quantity,
            subtotal: quantity * 10,
            inventoryMode: "warehouse",
            shippingRequired: true,
            isDigital: false,
          },
        ];
        return Order.create({
          user: userId,
          shippingAddress: addressId,
          shippingDestination: destination,
          shippingServiceabilityEvidence: {
            providerId: "delhivery",
            customerId: userId,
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
          shippingQuote,
          items,
          subtotal: quantity * 10,
          totalAmount: quantity * 10,
          paymentMethod,
          paymentStatus: "pending",
          orderStatus: "pending",
        });
      };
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
      const reservedOrderForEvidence = await Order.findById(paidOrder._id);
      assert.equal(
        hasValidOrderServiceabilityEvidence(reservedOrderForEvidence),
        true,
        JSON.stringify({
          evidence: reservedOrderForEvidence.shippingServiceabilityEvidence?.toObject(),
          destination: reservedOrderForEvidence.shippingDestination?.toObject(),
          addressFingerprint:
            fingerprintAddress(reservedOrderForEvidence.shippingDestination),
          orderItemsFingerprint:
            fingerprintOrderItems(reservedOrderForEvidence.items),
        })
      );
      const paid = await orderService.completePaidOrder(paidOrder._id, {
        provider: "Razorpay",
        transactionId: "reservation-test-payment",
        captureStatus: "captured",
        razorpayPaymentId: "pay_reservation_test",
      });
      assert.equal(paid.paymentStatus, "paid");
      assert.equal(paid.fulfilmentStatus, "ready", paid.notes);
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
        DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "",
        DELHIVERY_EXPRESS_STAGING_TOKEN: "",
        DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED: "false",
        DELHIVERY_RATE_CONTRACT_VERIFIED: "false",
        RAZORPAY_KEY_ID: "isolated-test-key-id",
        RAZORPAY_KEY_SECRET: "isolated-test-key-secret",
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
        checkoutProduct.weight = 0.2;
        checkoutProduct.weightUnit = "kg";
        checkoutProduct.length = 10;
        checkoutProduct.width = 10;
        checkoutProduct.height = 10;
        checkoutProduct.packagingType = "carton";
        checkoutProduct.shippingMeasurementVerification = {
          status: "verified",
          source: "product",
          fingerprint: buildVerificationFingerprint({
            productId: String(checkoutProduct._id),
            variantId: null,
            source: "product",
            measurements: {
              weight: 0.2,
              length: 10,
              width: 10,
              height: 10,
            },
            weightUnit: "kg",
          }),
          verifiedAt: new Date(),
          verifiedBy: objectId(),
        };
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
          postalCode: "361001",
        });
        await Cart.create({
          user: userId,
          product: checkoutProduct._id,
          quantity: 1,
        });
        const packagingProfile = await ShippingPackagingProfile.create({
          code: `RES-PKG-${process.pid}`,
          name: "Reservation Test Carton",
          type: "carton",
          geometry: "rigid",
          internalDimensionsCm: {
            lengthCm: 40,
            widthCm: 40,
            heightCm: 40,
          },
          externalDimensionsCm: {
            lengthCm: 42,
            widthCm: 42,
            heightCm: 42,
          },
          emptyPackagingWeightKg: 0.2,
          maxPayloadWeightKg: 20,
          warehouseIds: [warehouse._id],
          compatiblePackingClasses: ["light"],
          allowSingleItemPacking: true,
          rotationPolicy: "fixed",
          stackingAllowed: false,
          isActive: true,
          isDefault: false,
          isDefaultForSize: false,
          assignmentVersion: 1,
          revision: 1,
        });
        packagingProfile.verifiedRevision = 1;
        packagingProfile.verifiedAt = new Date();
        packagingProfile.verifiedBy = objectId();
        packagingProfile.verificationFingerprint =
          buildPackagingProfileFingerprint(packagingProfile);
        await packagingProfile.save();
        assert.equal(
          isPackagingProfileVerified(
            await ShippingPackagingProfile.findById(packagingProfile._id)
          ),
          true
        );
        const request = {
          addressId: String(address._id),
          mode: "cart",
        };
        const context = await loadCheckoutContext(userId, request);
        context.userId = userId;
        const checkoutProfiles = await ShippingPackagingProfile.find({
          warehouseIds: { $in: [warehouse._id] },
          isActive: true,
          archivedAt: null,
        }).lean();
        const { allocations, packagePlan, inputFingerprint } =
          prepareShippingInput(context, getShippingConfig(), {
            profiles: checkoutProfiles,
          });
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
        const orderCountBeforeForcedReservationFailure =
          await Order.countDocuments();
        const originalCreateOrderReservation =
          reservationService.createOrderReservation;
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
        reservationService.createOrderReservation =
          originalCreateOrderReservation;
        assert.equal(
          await Order.countDocuments(),
          orderCountBeforeForcedReservationFailure
        );
        const rolledBackQuote = await ShippingQuote.findById(quote._id);
        assert.equal(rolledBackQuote.status, "quoted");
        assert.equal(rolledBackQuote.boundOrder, null);
        assert.equal(
          (await Inventory.findOne({ product: checkoutProduct._id }))
            .reservedQuantity,
          0
        );

        await Cart.deleteMany({ user: userId });
        const legacyVariantProduct = await makeProduct();
        legacyVariantProduct.hasVariants = true;
        legacyVariantProduct.shippingChargeType = "charge";
        legacyVariantProduct.weight = 0.5;
        legacyVariantProduct.length = 20;
        legacyVariantProduct.width = 10;
        legacyVariantProduct.height = 5;
        legacyVariantProduct.variants.push({
          attributes: { color: "Black" },
          sku: `RES-V-${process.pid}-${skuIndex + 1}`,
          price: 15,
          salePrice: 0,
          stock: 2,
          isActive: true,
        });
        await legacyVariantProduct.save();
        const legacyVariant = legacyVariantProduct.variants[0];
        await assignStock(
          legacyVariantProduct,
          2,
          legacyVariant._id
        );
        const legacyChargeProduct = await makeProduct();
        legacyChargeProduct.shippingChargeType = "charge";
        await legacyChargeProduct.save();
        await assignStock(legacyChargeProduct, 2);
        const legacyFreeProduct = await makeProduct();
        legacyFreeProduct.shippingChargeType = "free";
        await legacyFreeProduct.save();
        await assignStock(legacyFreeProduct, 2);

        const legacyAddress = await Address.create({
          user: userId,
          fullName: "Legacy Checkout Customer",
          phone: "555-0103",
          addressLine1: "4 Test Road",
          city: "Test City",
          state: "West Bengal",
          country: "India",
          postalCode: "700012",
        });
        await Cart.create([
          {
            user: userId,
            product: legacyVariantProduct._id,
            variantId: legacyVariant._id,
            quantity: 1,
          },
          {
            user: userId,
            product: legacyChargeProduct._id,
            quantity: 1,
          },
          {
            user: userId,
            product: legacyFreeProduct._id,
            quantity: 1,
          },
        ]);
        const legacyRequest = {
          addressId: String(legacyAddress._id),
          mode: "cart",
        };
        const legacyProvider = {
          id: "delhivery",
          getCapabilities: () => ({ serviceability: true }),
          async serviceability({ destination }) {
            return {
              provider: "delhivery",
              serviceable: true,
              pinCode: destination.postalCode,
              prepaidSupported: true,
              pickupSupported: true,
              outOfDeliveryArea: false,
            };
          },
          async rateEstimate() {
            throw new Error("Legacy checkout must not request a courier rate.");
          },
          async expectedTat() {
            throw new Error("Legacy checkout must not request transit estimates.");
          },
          async createShipment() {},
          async reconcileShipment() {},
          async cancelShipment() {},
          async retrieveLabel() {},
          async trackShipment() {},
        };
        const legacyShippingService = createShippingService({
          providers: [legacyProvider],
          configLoader: getShippingConfig,
          checkoutEnabled: () => false,
        });
        process.env.SHIPPING_CHECKOUT_ENABLED = "false";
        const legacyServiceability =
          await legacyShippingService.checkServiceability(
            userId,
            legacyRequest
          );
        assert.equal(legacyServiceability.serviceable, true);
        const legacyOrder =
          await orderCreationService.createPendingOrder(
            userId,
            {
              addressId: String(legacyAddress._id),
              paymentMethod: "Razorpay",
              mode: "cart",
              serviceabilityEvidenceId:
                legacyServiceability.serviceabilityEvidenceId,
            },
            { shippingService: legacyShippingService }
          );
        assert.equal(legacyOrder.shippingQuote, null);
        assert.equal(legacyOrder.shippingQuoteSnapshot, null);
        assert.equal(legacyOrder.shippingMethod, "included");
        assert.equal(legacyOrder.shippingCharge, 0);
        assert.equal(legacyOrder.customerShippingCharge, 0);
        assert.equal(legacyOrder.totalAmount, 35);
        assert.equal(
          legacyOrder.items.find(
            (item) =>
              String(item.product) === String(legacyVariantProduct._id)
          ).variantId.toString(),
          legacyVariant._id.toString()
        );
        assert.equal(
          legacyOrder.items.find(
            (item) =>
              String(item.product) === String(legacyVariantProduct._id)
          ).shippingChargeType,
          "charge"
        );
        assert.equal(
          legacyOrder.items.find(
            (item) =>
              String(item.product) === String(legacyChargeProduct._id)
          ).shippingChargeType,
          "charge"
        );

        let legacyRazorpayRequest;
        const legacyPaymentClient = {
          orders: {
            async create(request) {
              legacyRazorpayRequest = request;
              return {
                id: "mock-legacy-razorpay-order",
                amount: request.amount,
                currency: request.currency,
              };
            },
            async fetch(id) {
              return {
                id,
                amount: 3500,
                currency: "INR",
              };
            },
          },
          payments: {
            async fetch() {
              return {
                id: "mock-legacy-razorpay-payment",
                order_id: "mock-legacy-razorpay-order",
                status: "captured",
                amount: 3500,
                currency: "INR",
              };
            },
          },
        };
        const legacyRazorpayOrder =
          await createRazorpayOrder(
            { orderId: legacyOrder._id, userId },
            { paymentClientFactory: () => legacyPaymentClient }
          );
        assert.equal(legacyRazorpayRequest.amount, 3500);
        assert.equal(legacyRazorpayRequest.currency, "INR");
        assert.equal(legacyRazorpayOrder.amount, 3500);
        const legacyPaymentConfirmation = {
          orderId: legacyOrder._id,
          userId,
          razorpayOrderId: legacyRazorpayOrder.razorpayOrderId,
          razorpayPaymentId: "mock-legacy-razorpay-payment",
          razorpaySignature: crypto
            .createHmac(
              "sha256",
              process.env.RAZORPAY_KEY_SECRET
            )
            .update(
              `${legacyRazorpayOrder.razorpayOrderId}|mock-legacy-razorpay-payment`
            )
            .digest("hex"),
        };
        const legacyPaidOrder = await verifyRazorpayPayment(
          legacyPaymentConfirmation,
          { paymentClientFactory: () => legacyPaymentClient }
        );
        assert.equal(legacyPaidOrder.paymentStatus, "paid");
        assert.equal(legacyPaidOrder.inventoryStatus, "deducted");
        assert.equal(
          (await Inventory.findOne({
            product: legacyChargeProduct._id,
            variantId: null,
            warehouse: warehouse._id,
          })).quantity,
          1
        );
        assert.equal(
          (await Inventory.findOne({
            product: legacyVariantProduct._id,
            variantId: legacyVariant._id,
            warehouse: warehouse._id,
          })).quantity,
          1
        );
        assert.equal(
          (await Inventory.findOne({
            product: legacyFreeProduct._id,
            variantId: null,
            warehouse: warehouse._id,
          })).quantity,
          1
        );
        await verifyRazorpayPayment(
          legacyPaymentConfirmation,
          { paymentClientFactory: () => legacyPaymentClient }
        );
        assert.equal(
          (await Inventory.findOne({
            product: legacyVariantProduct._id,
            variantId: legacyVariant._id,
            warehouse: warehouse._id,
          })).quantity,
          1
        );

        await Cart.deleteMany({ user: userId });
        await Cart.create({
          user: userId,
          product: legacyVariantProduct._id,
          variantId: legacyVariant._id,
          quantity: 1,
        });
        process.env.SHIPPING_CHECKOUT_ENABLED = "true";
        const strictShippingService = createShippingService({
          providers: [legacyProvider],
          configLoader: getShippingConfig,
          checkoutEnabled: () => true,
        });
        await assert.rejects(
          strictShippingService.createQuote(userId, {
            addressId: String(legacyAddress._id),
            mode: "cart",
          }),
          { code: "MEASUREMENTS_UNVERIFIED" }
        );
        await assert.rejects(
          orderCreationService.createPendingOrder(userId, {
            addressId: String(legacyAddress._id),
            paymentMethod: "Razorpay",
            mode: "cart",
          }),
          { code: "SHIPPING_QUOTE_REQUIRED" }
        );

        await Cart.deleteMany({ user: userId });
        const chargeableProduct = await makeProduct();
        chargeableProduct.shippingRequired = true;
        chargeableProduct.shippingChargeType = "charge";
        chargeableProduct.weight = 0.5;
        chargeableProduct.weightUnit = "kg";
        chargeableProduct.length = 20;
        chargeableProduct.width = 10;
        chargeableProduct.height = 5;
        chargeableProduct.shippingMeasurementVerification = {
          status: "verified",
          source: "product",
          fingerprint: buildVerificationFingerprint({
            productId: chargeableProduct._id,
            source: "product",
            measurements: {
              weight: chargeableProduct.weight,
              length: chargeableProduct.length,
              width: chargeableProduct.width,
              height: chargeableProduct.height,
            },
            weightUnit: chargeableProduct.weightUnit,
          }),
          verifiedAt: new Date(),
          verifiedBy: objectId(),
        };
        await chargeableProduct.save();
        await assignStock(chargeableProduct, 2);
        const physicalAddress = await Address.create({
          user: userId,
          fullName: "Shipping Checkout Customer",
          phone: "555-0102",
          addressLine1: "3 Test Road",
          city: "Test City",
          state: "Test State",
          country: "India",
          postalCode: "700012",
        });
        await Cart.create({
          user: userId,
          product: chargeableProduct._id,
          quantity: 1,
        });
        const physicalRequest = {
          addressId: String(physicalAddress._id),
          mode: "cart",
        };
        let nowMs = Date.now();
        let rateCalls = 0;
        const delhiveryRateAdapter = createDelhiveryAdapter({
          env: {
            DELHIVERY_EXPRESS_API_ENV: "staging",
            DELHIVERY_EXPRESS_STAGING_BASE_URL:
              "https://staging-express.delhivery.com",
            DELHIVERY_EXPRESS_STAGING_TOKEN: "isolated-fixture-token",
            DELHIVERY_RATE_CONTRACT_VERIFIED: "true",
            DELHIVERY_RATE_CURRENCY: "INR",
          },
          now: () => nowMs,
          httpClient: async (requestOptions) => {
            assert.equal(requestOptions.params.cgm, 500);
            rateCalls += 1;
            return {
              data: delhiveryRateFixtures[1].response,
            };
          },
        });
        const mockDelhiveryProvider = {
          id: "delhivery",
          getCapabilities: delhiveryRateAdapter.getCapabilities,
          async serviceability({ destination }) {
            return {
              serviceable: true,
              pinCode: destination.postalCode,
              prepaidSupported: true,
              pickupSupported: true,
              outOfDeliveryArea: false,
              data: { active: true },
            };
          },
          async rateEstimate() {
            rateCalls += 1;
            return {
              providerId: "delhivery",
              serviceable: true,
              estimatedCost: 65.98,
              currency: "INR",
              estimatedDeliveryDays: 3,
            };
          },
          async expectedTat() {
            return { tatDays: 3 };
          },
          async createShipment() {},
          async reconcileShipment() {},
          async cancelShipment() {},
          async retrieveLabel() {},
          async trackShipment() {},
        };
        const checkoutShippingService = createShippingService({
          providers: [mockDelhiveryProvider],
          configLoader: getShippingConfig,
          checkoutEnabled: () => true,
          now: () => new Date(nowMs),
        });
        const unavailableRateService = createShippingService({
          providers: [
            {
              ...mockDelhiveryProvider,
              async rateEstimate() {
                throw new Error("mock rate service unavailable");
              },
            },
          ],
          configLoader: getShippingConfig,
          checkoutEnabled: () => true,
          now: () => new Date(nowMs),
        });
        const evidence =
          await checkoutShippingService.checkServiceability(
            userId,
            physicalRequest
          );
        assert.equal(evidence.serviceable, true);
        await assert.rejects(
          unavailableRateService.createQuote(
            userId,
            physicalRequest
          ),
          { code: "SHIPPING_PROVIDER_UNAVAILABLE" }
        );

        const expiredQuote = await checkoutShippingService.createQuote(
          userId,
          physicalRequest
        );
        const orderCountBeforeExpiry = await Order.countDocuments();
        nowMs = new Date(expiredQuote.expiresAt).getTime() + 1;
        await assert.rejects(
          orderCreationService.createPendingOrder(
            userId,
            {
              addressId: String(physicalAddress._id),
              paymentMethod: "Razorpay",
              mode: "cart",
              shippingQuoteId: expiredQuote._id,
              serviceabilityEvidenceId:
                evidence.serviceabilityEvidenceId,
            },
            { shippingService: checkoutShippingService }
          ),
          { code: "SHIPPING_QUOTE_EXPIRED" }
        );
        assert.equal(await Order.countDocuments(), orderCountBeforeExpiry);

        const refreshedEvidence =
          await checkoutShippingService.checkServiceability(
            userId,
            physicalRequest
          );
        const validQuote = await checkoutShippingService.createQuote(
          userId,
          physicalRequest
        );
        assert.equal(validQuote.customerShippingCharge, 65.98);
        assert.equal(rateCalls, 2);
        const orderCountBeforeTamperedCheckout =
          await Order.countDocuments();
        await assert.rejects(
          orderCreationService.createPendingOrder(
            userId,
            {
              addressId: String(physicalAddress._id),
              paymentMethod: "Razorpay",
              mode: "cart",
              shippingQuoteId: validQuote._id,
              serviceabilityEvidenceId:
                refreshedEvidence.serviceabilityEvidenceId,
              shippingCharge: 0,
              totalAmount: 10,
            },
            { shippingService: checkoutShippingService }
          ),
          { code: "CLIENT_TOTALS_NOT_ALLOWED" }
        );
        assert.equal(
          await Order.countDocuments(),
          orderCountBeforeTamperedCheckout
        );

        const order = await orderCreationService.createPendingOrder(
          userId,
          {
            addressId: String(physicalAddress._id),
            paymentMethod: "Razorpay",
            mode: "cart",
            shippingQuoteId: validQuote._id,
            serviceabilityEvidenceId:
              refreshedEvidence.serviceabilityEvidenceId,
          },
          { shippingService: checkoutShippingService }
        );
        assert.equal(order.shippingCharge, 65.98);
        assert.equal(order.totalAmount, 75.98);
        assert.equal(
          order.shippingQuoteSnapshot.customerShippingCharge,
          65.98
        );

        const paymentExpectation =
          getRazorpayPaymentExpectation(order);
        assert.equal(paymentExpectation.amountPaise, 7598);
        assert.equal(
          providerPaymentMatchesOrder(order, {
            amount: paymentExpectation.amountPaise,
            currency: paymentExpectation.currency,
          }),
          true
        );
        assert.equal(
          providerPaymentMatchesOrder(order, {
            amount: paymentExpectation.amountPaise - 1,
            currency: paymentExpectation.currency,
          }),
          false
        );

        let razorpayOrderRequest;
        const razorpayOrder = await createRazorpayOrder(
          { orderId: order._id, userId },
          {
            paymentClientFactory: () => ({
              orders: {
                async create(request) {
                  razorpayOrderRequest = request;
                  return {
                    id: "mock-razorpay-order",
                    amount: request.amount,
                    currency: request.currency,
                  };
                },
              },
            }),
          }
        );
        assert.equal(
          razorpayOrderRequest.amount,
          paymentExpectation.amountPaise
        );
        assert.equal(razorpayOrderRequest.currency, "INR");
        assert.equal(razorpayOrder.amount, 7598);
        assert.equal(razorpayOrder.currency, "INR");
        const paymentReadyOrder = await Order.findById(order._id);
        assert.equal(
          paymentReadyOrder.paymentAmountPaise,
          paymentExpectation.amountPaise
        );
        assert.equal(paymentReadyOrder.paymentCurrency, "INR");
        assert.equal(
          providerPaymentMatchesOrder(paymentReadyOrder, {
            amount: paymentExpectation.amountPaise,
            currency: "INR",
            orderId: "mock-razorpay-order",
          }),
          true
        );
        assert.equal(
          providerPaymentMatchesOrder(paymentReadyOrder, {
            amount: paymentExpectation.amountPaise - 1,
            currency: "INR",
            orderId: "mock-razorpay-order",
          }),
          false
        );
        const mockPayment = {
          id: "mock-razorpay-payment",
          order_id: razorpayOrder.razorpayOrderId,
          status: "captured",
          amount: paymentExpectation.amountPaise,
          currency: "INR",
        };
        const razorpaySignature = crypto
          .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
          .update(
            `${razorpayOrder.razorpayOrderId}|${mockPayment.id}`
          )
          .digest("hex");
        const paymentClientFactory = () => ({
          orders: {
            async fetch(id) {
              return {
                id,
                amount: paymentExpectation.amountPaise,
                currency: "INR",
              };
            },
          },
          payments: {
            async fetch() {
              return mockPayment;
            },
          },
        });
        const paymentConfirmation = {
          orderId: order._id,
          userId,
          razorpayOrderId: razorpayOrder.razorpayOrderId,
          razorpayPaymentId: mockPayment.id,
          razorpaySignature,
        };
        const capturedOrder = await verifyRazorpayPayment(
          paymentConfirmation,
          { paymentClientFactory }
        );
        assert.equal(capturedOrder.paymentStatus, "paid");
        assert.equal(capturedOrder.inventoryStatus, "deducted");
        assert.equal(capturedOrder.fulfilmentStatus, "ready");
        assert.equal(
          (await Inventory.findOne({
            product: chargeableProduct._id,
            warehouse: warehouse._id,
          })).quantity,
          1
        );
        assert.equal(
          (await Inventory.findOne({
            product: chargeableProduct._id,
            warehouse: warehouse._id,
          })).reservedQuantity,
          0
        );
        assert.equal(
          await InventoryAdjustment.countDocuments({
            order: order._id,
            reason: "Consumed payment-time inventory reservation",
          }),
          1
        );

        const duplicatePayment = await verifyRazorpayPayment(
          paymentConfirmation,
          { paymentClientFactory }
        );
        assert.equal(duplicatePayment.paymentStatus, "paid");
        assert.equal(
          (await Inventory.findOne({
            product: chargeableProduct._id,
            warehouse: warehouse._id,
          })).quantity,
          1
        );
        assert.equal(
          await InventoryAdjustment.countDocuments({
            order: order._id,
            reason: "Consumed payment-time inventory reservation",
          }),
          1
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
