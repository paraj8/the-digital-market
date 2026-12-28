const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Shipment = require("../src/modules/shipping/shipment_model");
const Warehouse = require("../src/modules/warehouses/warehouse_model");
const { runMongoTransaction } = require("../src/services/mongo_transaction_service");
const { createShipmentService } = require("../src/modules/shipping/shipment_service");

const mongoTestUri = process.env.MONGO_TEST_URI;
const hasTestDatabaseName = (() => {
  if (!mongoTestUri) {
    return false;
  }
  return /^mongodb(\+srv)?:\/\//i.test(mongoTestUri);
})();

const makeMongoFixture = () => {
  const orderId = new mongoose.Types.ObjectId();
  const quoteId = new mongoose.Types.ObjectId();
  const reservationId = new mongoose.Types.ObjectId();
  const productId = new mongoose.Types.ObjectId();
  const warehouseId = new mongoose.Types.ObjectId();
  const customerId = new mongoose.Types.ObjectId();
  const destination = {
    fullName: "Disposable Test Customer",
    phone: "5550100",
    addressLine1: "1 Test Road",
    addressLine2: "",
    landmark: "",
    city: "Test City",
    state: "Test State",
    country: "India",
    postalCode: "100001",
    addressType: "home",
  };
  const warehouse = {
    warehouseId,
    warehouseName: "Disposable Test Warehouse",
    warehouseCode: "TEST-WH",
    contactPerson: "Test Contact",
    phone: "5550101",
    email: "",
    addressLine1: "10 Depot Road",
    addressLine2: "",
    city: "Origin City",
    state: "Origin State",
    postalCode: "200001",
    country: "India",
  };
  const quote = {
    _id: quoteId,
    status: "used",
    boundOrder: orderId,
    destination,
    allocations: [
      {
        orderItemIndex: 0,
        productId,
        variantId: null,
        quantity: 1,
        warehouse: { ...warehouse, quantity: 1 },
      },
    ],
    packagePlan: {
      packages: [
        {
          packageNumber: 1,
          orderItemIndex: 0,
          productId,
          variantId: null,
          warehouseId,
          quantity: 1,
          actualWeightKg: 1,
          volumetricWeightKg: 1,
          chargeableWeightKg: 1,
          lengthCm: 10,
          widthCm: 10,
          heightCm: 10,
          volumeCm3: 1000,
        },
      ],
    },
  };
  const reservation = {
    _id: reservationId,
    order: orderId,
    status: "consumed",
    consumedAt: new Date(),
    allocations: [
      {
        orderItemIndex: 0,
        product: productId,
        variantId: null,
        warehouse: warehouseId,
        quantity: 1,
        warehouseSnapshot: {
          warehouseName: warehouse.warehouseName,
          warehouseCode: warehouse.warehouseCode,
          city: warehouse.city,
          state: warehouse.state,
          postalCode: warehouse.postalCode,
          country: warehouse.country,
        },
      },
    ],
  };
  const order = {
    _id: orderId,
    user: customerId,
    orderStatus: "confirmed",
    paymentStatus: "paid",
    paymentMethod: "Razorpay",
    paymentProvider: "Razorpay",
    paymentCaptureStatus: "captured",
    paymentCapturedAt: new Date(),
    razorpayPaymentId: "pay_test_fixture",
    reservationRequired: true,
    inventoryStatus: "deducted",
    inventoryReservation: reservationId,
    shippingQuote: quoteId,
    shippingDestination: destination,
    fulfilmentStatus: "ready",
    items: [
      {
        product: productId,
        variantId: null,
        quantity: 1,
        inventoryMode: "warehouse",
      },
    ],
  };

  const repository = {
    async getOrder(id) {
      return String(id) === String(orderId) ? order : null;
    },
    async getQuote(id) {
      return String(id) === String(quoteId) ? quote : null;
    },
    async getReservation(id) {
      return String(id) === String(orderId) ? reservation : null;
    },
    async getWarehouse(id) {
      return String(id) === String(warehouseId)
        ? {
            _id: warehouseId,
            name: warehouse.warehouseName,
            code: warehouse.warehouseCode,
            city: warehouse.city,
            state: warehouse.state,
            postalCode: warehouse.postalCode,
            country: warehouse.country,
            isActive: true,
            delhiveryPickupLocationName: "Disposable Test Warehouse",
            delhiveryPickupLocationVerifiedAt: new Date(),
            delhiveryPickupLocationVerifiedBy: customerId,
            delhiveryPickupLocationReviewRequiredAt: null,
          }
        : null;
    },
    listShipments(id, session) {
      const query = Shipment.find({ order: id }).sort({ createdAt: 1 });
      return session ? query.session(session) : query;
    },
    findShipmentByKey(id, shipmentKey, session) {
      const query = Shipment.findOne({ order: id, shipmentKey });
      return session ? query.session(session) : query;
    },
    getShipment(id, session) {
      const query = Shipment.findById(id);
      return session ? query.session(session) : query;
    },
    async createShipment(document, session) {
      const [shipment] = await Shipment.create([document], { session });
      return shipment;
    },
    async saveShipment(shipment, session) {
      await shipment.save({ session });
      return shipment;
    },
    async saveOrder(savedOrder) {
      Object.assign(order, savedOrder);
      return order;
    },
  };

  return { order, quote, reservation, repository };
};

const makeProvider = () => {
  const state = { createCalls: 0 };
  return {
    state,
    provider: {
      id: "disposable_test_carrier",
      getCapabilities: () => ({
        serviceability: true,
        rateEstimation: true,
        shipmentCreation: true,
        shipmentReconciliation: true,
        cancellation: true,
        labelRetrieval: true,
        tracking: true,
      }),
      async serviceability() {
        return { serviceable: true };
      },
      async rateEstimate() {
        return {
          estimatedCost: 100,
          currency: "INR",
          estimatedDeliveryDays: 2,
          historicalPerformance: null,
        };
      },
      async createShipment() {
        state.createCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 50));
        return {
          shipmentReference: `test-provider-ref-${state.createCalls}`,
          awb: `test-awb-${state.createCalls}`,
          actualCourierCost: { amount: 100, currency: "INR" },
        };
      },
      async reconcileShipment() {
        return { status: "unknown" };
      },
      async cancelShipment() {
        return { cancelled: true };
      },
      async retrieveLabel() {
        return { url: "https://labels.example.test/test.pdf" };
      },
      async trackShipment() {
        return { status: "pre_transit", events: [] };
      },
    },
  };
};

const makeService = (fixture, provider, transactionRunner = runMongoTransaction) =>
  createShipmentService({
    providers: [provider],
    repository: fixture.repository,
    transactionRunner,
    configLoader: () => ({
      scoringWeights: { cost: 0.6, eta: 0.4, performance: 0 },
    }),
  });

test(
  "MongoDB shipment booking is uniquely indexed and concurrency-safe",
  { skip: !hasTestDatabaseName },
  async (t) => {
    const databaseName = `tdm_ship_${process.pid}_${Date.now()}`.slice(0, 38);
    let connected = false;
    let databaseReady = false;
    try {
      await mongoose.connect(mongoTestUri, {
        dbName: databaseName,
        autoIndex: false,
        serverSelectionTimeoutMS: 3000,
      });
      connected = true;
      const hello = await mongoose.connection.db.admin().command({
        hello: 1,
      });
      if (!hello.setName && hello.msg !== "isdbgrid") {
        t.skip("MONGO_TEST_URI must point to a disposable replica set or mongos.");
        return;
      }
      databaseReady = true;

      await Shipment.createIndexes();
      const indexes = await Shipment.collection.listIndexes().toArray();
      assert.ok(
        indexes.some(
          (index) =>
            index.unique === true &&
            index.key.order === 1 &&
            index.key.shipmentKey === 1
        ),
        "the database must enforce unique order/shipmentKey pairs"
      );
      assert.ok(
        indexes.some(
          (index) =>
            index.unique === true && index.key.idempotencyKey === 1
        ),
        "the database must enforce unique idempotency keys"
      );

      const concurrentFixture = makeMongoFixture();
      const concurrentProvider = makeProvider();
      const concurrentService = makeService(
        concurrentFixture,
        concurrentProvider.provider
      );
      const [first, second] = await Promise.all([
        concurrentService.generateShipments(
          concurrentFixture.order._id,
          new mongoose.Types.ObjectId()
        ),
        concurrentService.generateShipments(
          concurrentFixture.order._id,
          new mongoose.Types.ObjectId()
        ),
      ]);
      const concurrentShipments = await Shipment.find({
        order: concurrentFixture.order._id,
      }).lean();
      assert.equal(concurrentShipments.length, 1);
      assert.equal(concurrentProvider.state.createCalls, 1);
      assert.equal(first.length, 1);
      assert.equal(second.length, 1);
      assert.equal(
        String(first[0]._id),
        String(second[0]._id),
        "the losing request must return the existing shipment"
      );

      const rollbackFixture = makeMongoFixture();
      const rollbackProvider = makeProvider();
      let failAfterStaging = true;
      const failingRunner = (operation) =>
        runMongoTransaction(async (session) => {
          const result = await operation(session);
          if (failAfterStaging) {
            failAfterStaging = false;
            throw new Error("Injected staging transaction failure");
          }
          return result;
        });
      const rollbackService = makeService(
        rollbackFixture,
        rollbackProvider.provider,
        failingRunner
      );
      const adminId = new mongoose.Types.ObjectId();
      await assert.rejects(
        rollbackService.generateShipments(
          rollbackFixture.order._id,
          adminId
        ),
        /Injected staging transaction failure/
      );
      assert.equal(
        await Shipment.countDocuments({ order: rollbackFixture.order._id }),
        0
      );
      assert.equal(rollbackProvider.state.createCalls, 0);

      const retriedService = makeService(
        rollbackFixture,
        rollbackProvider.provider
      );
      await retriedService.generateShipments(
        rollbackFixture.order._id,
        adminId
      );
      await retriedService.generateShipments(
        rollbackFixture.order._id,
        new mongoose.Types.ObjectId()
      );
      assert.equal(rollbackProvider.state.createCalls, 1);
      assert.equal(
        await Shipment.countDocuments({ order: rollbackFixture.order._id }),
        1
      );
    } finally {
      if (databaseReady) {
        await mongoose.connection.dropDatabase();
      }
      if (connected) {
        await mongoose.disconnect();
      }
    }
  }
);
