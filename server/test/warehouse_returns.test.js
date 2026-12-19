const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const {
  ReturnOperationError,
  buildCaseListFilter,
  createReturnCaseService,
  isReturnCaseComplete,
} = require("../src/modules/returns/return_case_service");
const {
  createReturnInventoryRestorer,
} = require("../src/modules/inventory/inventory_service");
const {
  isReturnInventoryRestorationEnabled,
} = require("../src/modules/returns/return_inventory_feature_flag");
const WarehouseReturnCase = require(
  "../src/modules/returns/warehouse_return_case_model"
);
const InventoryAdjustment = require(
  "../src/modules/inventory/inventory_adjustment_model"
);
const {
  classifyDeclaredIndex,
  getTopologyReport,
  inspectCollectionCounts,
  inspectUniqueIndexDuplicates,
} = require("../src/scripts/provision_return_collections");

const ids = {
  order: new mongoose.Types.ObjectId(),
  shipment: new mongoose.Types.ObjectId(),
  product: new mongoose.Types.ObjectId(),
  warehouse: new mongoose.Types.ObjectId(),
  admin: new mongoose.Types.ObjectId(),
};

const makeReturnCase = () => ({
  _id: new mongoose.Types.ObjectId(),
  order: ids.order,
  sourceShipment: ids.shipment,
  sourceAwb: "TEST-AWB-001",
  providerId: "delhivery",
  status: "rto_initiated",
  originalDispatchWarehouse: {
    warehouseId: ids.warehouse,
    warehouseName: "Dispatch",
    warehouseCode: "WH-D",
  },
  receivingWarehouse: null,
  receivingWarehouseSnapshot: null,
  externalVerification: {
    sourceDescription: "Externally verified return",
    verifiedBy: ids.admin,
    verifiedAt: new Date(),
    evidenceReferences: [{ reference: "evidence-1", description: "" }],
  },
  lines: [
    {
      _id: new mongoose.Types.ObjectId(),
      sourcePackageNumber: 1,
      sourceOrderItemIndex: 0,
      product: ids.product,
      variantId: null,
      productTitle: "Poly bags pack",
      productSku: "PB-01",
      variantSku: "",
      shippedQuantity: 5,
      authorizedReturnQuantity: 4,
      receivedQuantity: 0,
      sellableQuantity: 0,
      damagedQuantity: 0,
      missingQuantity: 0,
      mismatchedQuantity: 0,
      inventoryAdjustment: null,
      inventoryRestorationKey: null,
    },
  ],
  receipts: [],
  receiptClosedAt: null,
  receiptClosedBy: null,
  inspections: [],
  rtoExpenseEvidence: [],
  forwardExpenseEvidence: null,
  nonSellableDisposition: {
    status: "pending",
    reason: "",
    recordedBy: null,
    recordedAt: null,
  },
  inventoryAdjustments: [],
  refundReview: {
    outcome: "not_reviewed",
    reason: "",
    refunds: [],
    reviewedBy: null,
    reviewedAt: null,
  },
  auditHistory: [],
});

test("additional return quantities are evidenced, idempotent, and capped by shipment and order quantities", async () => {
  const fixture = makeFixture();
  const caseId = String(fixture.returnCase._id);
  const input = {
    requestKey: "auth-add-0001",
    reason: "Customer verified additional packs are returning.",
    evidenceReferences: [{ reference: "customer-confirmation-01" }],
    lines: [
      {
        sourcePackageNumber: 1,
        sourceOrderItemIndex: 0,
        quantity: 1,
      },
    ],
  };
  const authorized = await fixture.service.authorizeAdditionalQuantities(
    caseId,
    input,
    adminId
  );
  const replay = await fixture.service.authorizeAdditionalQuantities(
    caseId,
    input,
    adminId
  );
  assert.equal(authorized.lines[0].authorizedReturnQuantity, 5);
  assert.equal(replay.authorizationRequests.length, 1);
  assert.equal(authorized.lines[0].authorizationHistory[0].addedQuantity, 1);
  assert.equal(
    authorized.auditHistory.filter(
      (entry) => entry.action === "quantity_authorized"
    ).length,
    1
  );
  await assert.rejects(
    fixture.service.authorizeAdditionalQuantities(
      caseId,
      {
        ...input,
        requestKey: "auth-add-0002",
      },
      adminId
    ),
    (error) => error.code === "RETURN_QUANTITY_EXCEEDED"
  );

  const orderLimitFixture = makeFixture();
  orderLimitFixture.cases.push({
    ...makeReturnCase(),
    _id: new mongoose.Types.ObjectId(),
    sourceShipment: new mongoose.Types.ObjectId(),
    lines: [
      {
        ...makeReturnCase().lines[0],
        authorizedReturnQuantity: 1,
      },
    ],
  });
  await assert.rejects(
    orderLimitFixture.service.authorizeAdditionalQuantities(
      String(orderLimitFixture.returnCase._id),
      input,
      adminId
    ),
    (error) => error.code === "RETURN_ORDER_QUANTITY_EXCEEDED"
  );
});

test("additional return authorization is blocked once physical receipt starts", async () => {
  const fixture = makeFixture();
  fixture.returnCase.receipts.push({ requestKey: "receipt-0001" });
  await assert.rejects(
    fixture.service.authorizeAdditionalQuantities(
      String(fixture.returnCase._id),
      {
        requestKey: "auth-after-receipt",
        reason: "Late request",
        evidenceReferences: evidence,
        lines: [
          {
            sourcePackageNumber: 1,
            sourceOrderItemIndex: 0,
            quantity: 1,
          },
        ],
      },
      adminId
    ),
    (error) => error.code === "RETURN_AUTHORIZATION_NOT_ALLOWED"
  );
});

const makeFixture = ({
  returnCase = makeReturnCase(),
  refundRecords = [],
  inventoryMutationEnabled = () => false,
  inventoryService = {},
  transactionRunner = (operation) => operation({ transaction: true }),
} = {}) => {
  const order = {
    _id: ids.order,
    orderStatus: "shipped",
    inventoryStatus: "deducted",
    items: [
      {
        product: ids.product,
        variantId: null,
        title: "Poly bags pack",
        sku: "PB-01",
        quantity: 5,
      },
    ],
  };
  const shipment = {
    _id: ids.shipment,
    order: ids.order,
    providerId: "delhivery",
    awb: "TEST-AWB-001",
    bookingState: "booked",
    tracking: { handedOverAt: new Date() },
    warehouse: {
      warehouseId: ids.warehouse,
      warehouseName: "Dispatch",
      warehouseCode: "WH-D",
    },
    packages: [
      {
        packageNumber: 1,
        contents: [
          {
            orderItemIndex: 0,
            productId: ids.product,
            variantId: null,
            quantity: 5,
            sku: "PB-01",
          },
        ],
      },
    ],
  };
  const cases = returnCase ? [returnCase] : [];
  let orderAuthorizationLocks = 0;
  const warehouse = {
    _id: ids.warehouse,
    name: "Receiving",
    code: "WH-R",
    isActive: true,
  };
  const repository = {
    async getOrder() {
      return order;
    },
    async getShipment() {
      return shipment;
    },
    async getWarehouse() {
      return warehouse;
    },
    async getProduct() {
      return { _id: ids.product };
    },
    async findCaseByShipment(shipmentId) {
      return cases.find(
        (entry) => String(entry.sourceShipment) === String(shipmentId)
      );
    },
    async listCasesByOrder() {
      return cases;
    },
    async createCase(document) {
      const created = {
        ...document,
        authorizationRequests: [],
        receipts: [],
        inspections: [],
        rtoExpenseEvidence: [],
        inventoryAdjustments: [],
        refundReview: { outcome: "not_reviewed", refunds: [] },
        nonSellableDisposition: { status: "pending" },
        lines: document.lines.map((line) => ({
          authorizationHistory: [],
          receivedQuantity: 0,
          sellableQuantity: 0,
          damagedQuantity: 0,
          missingQuantity: 0,
          mismatchedQuantity: 0,
          inventoryAdjustment: null,
          inventoryRestorationKey: null,
          ...line,
        })),
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      cases.push(created);
      return created;
    },
    async getCase(caseId) {
      return cases.find((entry) => String(entry._id) === String(caseId));
    },
    async saveCase(document) {
      document.updatedAt = new Date();
      return document;
    },
    async findAdjustment() {
      return null;
    },
    async findRefunds(orderId, refundIds) {
      return refundRecords.filter(
        (refund) =>
          String(refund.order) === String(orderId) &&
          refundIds.some((id) => String(id) === String(refund._id))
      );
    },
    async findCaseByRefundId(refundId, excludedCaseId) {
      return cases.find(
        (entry) =>
          String(entry._id) !== String(excludedCaseId) &&
          entry.refundReview?.refunds?.some(
            (id) => String(id) === String(refundId)
          )
      );
    },
    async serializeOrderReturnAuthorization() {
      orderAuthorizationLocks += 1;
    },
  };
  const service = createReturnCaseService({
    repository,
    transactionRunner,
    inventoryService: {
      restoreReturnInventory: async (input) => ({
        _id: new mongoose.Types.ObjectId(),
        previousQuantity: 10,
        newQuantity: 10 + input.quantity,
        input,
      }),
      ...inventoryService,
    },
    inventoryMutationEnabled,
    now: () => new Date("2026-06-01T10:00:00.000Z"),
  });
  return {
    cases,
    order,
    orderAuthorizationLocks: () => orderAuthorizationLocks,
    repository,
    returnCase,
    service,
    shipment,
  };
};

const createSerializedTransactionRunner = () => {
  let tail = Promise.resolve();
  return async (operation) => {
    const previous = tail;
    let release;
    tail = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation({ transaction: true });
    } finally {
      release();
    }
  };
};

const adminId = String(ids.admin);
const evidence = [{ reference: "warehouse-receipt.jpg" }];

test("return collection and adjustment idempotency indexes are declared and conflict-safe", () => {
  assert.equal(WarehouseReturnCase.schema.options.autoCreate, false);
  assert.equal(WarehouseReturnCase.schema.options.autoIndex, false);
  assert.equal(InventoryAdjustment.schema.options.autoCreate, false);
  assert.equal(InventoryAdjustment.schema.options.autoIndex, false);
  assert.equal(WarehouseReturnCase.schema.indexes().length, 5);
  const [keys, options] = InventoryAdjustment.schema
    .indexes()
    .find(([, indexOptions]) =>
      indexOptions?.name === "unique_inventory_adjustment_per_return_line"
    );
  assert.equal(
    classifyDeclaredIndex(
      [keys, options],
      [{ key: keys, ...options }]
    ),
    "present"
  );
  assert.equal(
    classifyDeclaredIndex([keys, options], [{ key: keys, unique: true }]),
    "conflict"
  );
  const [returnIndexKeys, returnIndexOptions] = WarehouseReturnCase.schema
    .indexes()
    .find(([, indexOptions]) =>
      indexOptions?.name === "unique_return_case_per_source_shipment"
    );
  assert.equal(
    classifyDeclaredIndex(
      [returnIndexKeys, returnIndexOptions],
      [
        {
          key: returnIndexKeys,
          unique: true,
          collation: { locale: "en" },
        },
      ]
    ),
    "conflict"
  );
});

test("return provisioning inspection is read-only and counts duplicate groups without exposing record keys", async () => {
  const database = {
    listCollections() {
      return { hasNext: async () => true };
    },
    collection(collectionName) {
      return {
        countDocuments: async () => collectionName.length,
        aggregate: (pipeline) => ({
          toArray: async () =>
            pipeline.length === 2
              ? [{ _id: "private-source-id", count: 2 }]
              : [{ _id: "private-composite-id", count: 3 }],
        }),
      };
    },
  };
  const counts = await inspectCollectionCounts(database);
  assert.equal(counts.length, 5);
  assert.ok(counts.every((entry) => entry.exists && entry.count > 0));
  const duplicateChecks = await inspectUniqueIndexDuplicates(
    [
      {
        model: WarehouseReturnCase,
        collectionName: WarehouseReturnCase.collection.collectionName,
        collectionExists: true,
      },
      {
        model: InventoryAdjustment,
        collectionName: InventoryAdjustment.collection.collectionName,
        collectionExists: true,
      },
    ],
    database
  );
  assert.deepEqual(
    duplicateChecks.map(({ duplicateGroups, duplicateDocuments }) => ({
      duplicateGroups,
      duplicateDocuments,
    })),
    [
      { duplicateGroups: 1, duplicateDocuments: 2 },
      { duplicateGroups: 1, duplicateDocuments: 3 },
    ]
  );
  assert.equal(
    getTopologyReport({ setName: "replica", logicalSessionTimeoutMinutes: 30 })
      .transactionsSupportedByTopology,
    true
  );
  assert.equal(
    getTopologyReport({ logicalSessionTimeoutMinutes: 30 })
      .transactionsSupportedByTopology,
    false
  );
});

test("return filter rejects invalid dates and the inventory flag defaults off for unset or invalid values", () => {
  const originalFlag = process.env.RETURN_INVENTORY_RESTORATION_ENABLED;
  try {
    delete process.env.RETURN_INVENTORY_RESTORATION_ENABLED;
    assert.equal(isReturnInventoryRestorationEnabled(), false);
    for (const invalidValue of ["invalid", "TRUE", "1", ""]) {
      process.env.RETURN_INVENTORY_RESTORATION_ENABLED = invalidValue;
      assert.equal(isReturnInventoryRestorationEnabled(), false);
    }
  } finally {
    if (originalFlag === undefined) {
      delete process.env.RETURN_INVENTORY_RESTORATION_ENABLED;
    } else {
      process.env.RETURN_INVENTORY_RESTORATION_ENABLED = originalFlag;
    }
  }
  assert.throws(
    () => buildCaseListFilter({ dateFrom: "2026-02-31" }),
    (error) => error.code === "RETURN_FILTER_INVALID"
  );
  assert.deepEqual(buildCaseListFilter({ dateFrom: "2026-02-28" }).createdAt, {
    $gte: new Date("2026-02-28T00:00:00.000Z"),
  });
});

test("return authorization uses source package snapshots and rejects quantities beyond them", async () => {
  const invalidFixture = makeFixture({ returnCase: null });
  await assert.rejects(
    invalidFixture.service.createCase(
      {
        orderId: String(ids.order),
        shipmentId: String(ids.shipment),
        externalVerification: {
          sourceDescription: "Verified manually",
          evidenceReferences: evidence,
        },
        lines: [
          {
            packageNumber: 1,
            orderItemIndex: 0,
            productId: String(ids.product),
            quantity: 6,
          },
        ],
      },
      adminId
    ),
    (error) => error.code === "RETURN_QUANTITY_EXCEEDED"
  );
  const fixture = makeFixture({ returnCase: null });
  const originalShipmentSnapshot = JSON.stringify(fixture.shipment);
  const originalOrderItems = JSON.stringify(fixture.order.items);
  const created = await fixture.service.createCase(
    {
      orderId: String(ids.order),
      shipmentId: String(ids.shipment),
      externalVerification: {
        sourceDescription: "Verified manually",
        evidenceReferences: evidence,
      },
      lines: [
        {
          packageNumber: 1,
          orderItemIndex: 0,
          productId: String(ids.product),
          quantity: 3,
        },
      ],
    },
    adminId
  );
  assert.equal(created.lines[0].authorizedReturnQuantity, 3);
  assert.equal(JSON.stringify(fixture.shipment), originalShipmentSnapshot);
  assert.equal(JSON.stringify(fixture.order.items), originalOrderItems);
  assert.equal(fixture.orderAuthorizationLocks(), 1);
  await assert.rejects(
    fixture.service.createCase(
      {
        orderId: String(ids.order),
        shipmentId: String(ids.shipment),
        externalVerification: {
          sourceDescription: "Verified manually",
          evidenceReferences: evidence,
        },
        lines: [
          {
            packageNumber: 1,
            orderItemIndex: 0,
            productId: String(ids.product),
            quantity: 1,
          },
        ],
      },
      adminId
    ),
    (error) => error.code === "RETURN_CASE_ALREADY_EXISTS"
  );
});

test("return cases reconcile authorized quantities across multiple original packages", async () => {
  const fixture = makeFixture({ returnCase: null });
  fixture.shipment.packages = [
    {
      packageNumber: 1,
      contents: [
        {
          orderItemIndex: 0,
          productId: ids.product,
          variantId: null,
          quantity: 3,
          sku: "PB-01",
        },
      ],
    },
    {
      packageNumber: 2,
      contents: [
        {
          orderItemIndex: 0,
          productId: ids.product,
          variantId: null,
          quantity: 2,
          sku: "PB-01",
        },
      ],
    },
  ];
  const created = await fixture.service.createCase(
    {
      orderId: String(ids.order),
      shipmentId: String(ids.shipment),
      externalVerification: {
        sourceDescription: "Verified multi-package return.",
        evidenceReferences: evidence,
      },
      lines: [
        {
          packageNumber: 1,
          orderItemIndex: 0,
          productId: String(ids.product),
          quantity: 2,
        },
        {
          packageNumber: 2,
          orderItemIndex: 0,
          productId: String(ids.product),
          quantity: 1,
        },
      ],
    },
    adminId
  );
  assert.equal(created.lines.length, 2);
  const caseId = String(created._id);
  await fixture.service.recordReceipt(
    caseId,
    {
      requestKey: "multi-receipt-01",
      receivingWarehouseId: String(ids.warehouse),
      physicalReceiptConfirmed: true,
      receiptClosed: false,
      lines: [
        { sourcePackageNumber: 2, sourceOrderItemIndex: 0, quantity: 1 },
      ],
    },
    adminId
  );
  const closed = await fixture.service.recordReceipt(
    caseId,
    {
      requestKey: "multi-receipt-02",
      receivingWarehouseId: String(ids.warehouse),
      physicalReceiptConfirmed: true,
      receiptClosed: true,
      lines: [
        { sourcePackageNumber: 1, sourceOrderItemIndex: 0, quantity: 1 },
      ],
    },
    adminId
  );
  assert.deepEqual(
    closed.lines.map((line) => line.missingQuantity),
    [1, 0]
  );
  const inspected = await fixture.service.recordInspection(
    caseId,
    {
      requestKey: "multi-inspection-01",
      physicalInspectionConfirmed: true,
      notes: "Both package snapshots physically inspected.",
      lines: [
        {
          sourcePackageNumber: 1,
          sourceOrderItemIndex: 0,
          inspectedQuantity: 1,
          sellableQuantity: 1,
          damagedQuantity: 0,
          mismatchedQuantity: 0,
        },
        {
          sourcePackageNumber: 2,
          sourceOrderItemIndex: 0,
          inspectedQuantity: 1,
          sellableQuantity: 0,
          damagedQuantity: 1,
          mismatchedQuantity: 0,
        },
      ],
    },
    adminId
  );
  assert.equal(inspected.status, "inspection_completed");
});

test("order-wide authorization counts earlier base-product returns across shipments", async () => {
  const fixture = makeFixture({ returnCase: null });
  const earlierCase = makeReturnCase();
  earlierCase._id = new mongoose.Types.ObjectId();
  earlierCase.sourceShipment = new mongoose.Types.ObjectId();
  earlierCase.lines[0].authorizedReturnQuantity = 4;
  fixture.cases.push(earlierCase);

  await assert.rejects(
    fixture.service.createCase(
      {
        orderId: String(ids.order),
        shipmentId: String(ids.shipment),
        externalVerification: {
          sourceDescription: "Verified additional shipment return.",
          evidenceReferences: evidence,
        },
        lines: [
          {
            packageNumber: 1,
            orderItemIndex: 0,
            productId: String(ids.product),
            quantity: 2,
          },
        ],
      },
      adminId
    ),
    (error) => error.code === "RETURN_ORDER_QUANTITY_EXCEEDED"
  );
});

test("provider-facing lifecycle shortcuts cannot confirm warehouse receipt", async () => {
  const fixture = makeFixture();
  await assert.rejects(
    fixture.service.transitionCase(
      String(fixture.returnCase._id),
      {
        targetStatus: "received",
        reason: "Courier says delivered.",
      },
      adminId
    ),
    (error) => error.code === "RETURN_TRANSITION_INVALID"
  );
});

test("partial receipts and inspections reconcile across multiple package events", async () => {
  const fixture = makeFixture();
  const caseId = String(fixture.returnCase._id);
  const firstReceipt = {
    requestKey: "receipt-0001",
    receivingWarehouseId: String(ids.warehouse),
    physicalReceiptConfirmed: true,
    receiptClosed: false,
    evidenceReferences: evidence,
    lines: [
      { sourcePackageNumber: 1, sourceOrderItemIndex: 0, quantity: 2 },
    ],
  };
  const recordedOnce = await fixture.service.recordReceipt(
    caseId,
    firstReceipt,
    adminId
  );
  const idempotentReplay = await fixture.service.recordReceipt(
    caseId,
    firstReceipt,
    adminId
  );
  assert.equal(recordedOnce.lines[0].receivedQuantity, 2);
  assert.equal(idempotentReplay.receipts.length, 1);
  await assert.rejects(
    fixture.service.recordReceipt(
      caseId,
      {
        requestKey: "receipt-0002",
        receivingWarehouseId: String(ids.warehouse),
        physicalReceiptConfirmed: true,
        receiptClosed: false,
        lines: [
          { sourcePackageNumber: 1, sourceOrderItemIndex: 0, quantity: 3 },
        ],
      },
      adminId
    ),
    (error) => error.code === "RETURN_QUANTITY_EXCEEDED"
  );
  await fixture.service.recordInspection(
    caseId,
    {
      requestKey: "inspect-0001",
      physicalInspectionConfirmed: true,
      notes: "Two units physically checked.",
      lines: [
        {
          sourcePackageNumber: 1,
          sourceOrderItemIndex: 0,
          inspectedQuantity: 2,
          sellableQuantity: 1,
          damagedQuantity: 1,
          mismatchedQuantity: 0,
        },
      ],
    },
    adminId
  );
  await fixture.service.recordReceipt(
    caseId,
    {
      requestKey: "receipt-0002",
      receivingWarehouseId: String(ids.warehouse),
      physicalReceiptConfirmed: true,
      receiptClosed: true,
      evidenceReferences: evidence,
      lines: [
        { sourcePackageNumber: 1, sourceOrderItemIndex: 0, quantity: 2 },
      ],
    },
    adminId
  );
  const inspected = await fixture.service.recordInspection(
    caseId,
    {
      requestKey: "inspect-0002",
      physicalInspectionConfirmed: true,
      notes: "Remaining returned units checked.",
      lines: [
        {
          sourcePackageNumber: 1,
          sourceOrderItemIndex: 0,
          inspectedQuantity: 2,
          sellableQuantity: 2,
          damagedQuantity: 0,
          mismatchedQuantity: 0,
        },
      ],
    },
    adminId
  );
  assert.equal(inspected.lines[0].receivedQuantity, 4);
  assert.equal(inspected.lines[0].sellableQuantity, 3);
  assert.equal(inspected.lines[0].damagedQuantity, 1);
  assert.equal(inspected.lines[0].missingQuantity, 0);
  assert.equal(inspected.status, "inspection_completed");
});

test("concurrent receipt and inspection claims cannot exceed unprocessed quantities", async () => {
  const fixture = makeFixture({
    transactionRunner: createSerializedTransactionRunner(),
  });
  const caseId = String(fixture.returnCase._id);
  const receiptRequest = (requestKey) =>
    fixture.service.recordReceipt(
      caseId,
      {
        requestKey,
        receivingWarehouseId: String(ids.warehouse),
        physicalReceiptConfirmed: true,
        receiptClosed: false,
        lines: [
          { sourcePackageNumber: 1, sourceOrderItemIndex: 0, quantity: 3 },
        ],
      },
      adminId
    );
  const receiptResults = await Promise.allSettled([
    receiptRequest("receipt-race-01"),
    receiptRequest("receipt-race-02"),
  ]);
  assert.equal(receiptResults.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(fixture.returnCase.lines[0].receivedQuantity, 3);

  await fixture.service.recordReceipt(
    caseId,
    {
      requestKey: "receipt-close-01",
      receivingWarehouseId: String(ids.warehouse),
      physicalReceiptConfirmed: true,
      receiptClosed: true,
      lines: [],
    },
    adminId
  );
  const inspectionRequest = (requestKey) =>
    fixture.service.recordInspection(
      caseId,
      {
        requestKey,
        physicalInspectionConfirmed: true,
        notes: "Concurrent physical inspection.",
        lines: [
          {
            sourcePackageNumber: 1,
            sourceOrderItemIndex: 0,
            inspectedQuantity: 2,
            sellableQuantity: 2,
            damagedQuantity: 0,
            mismatchedQuantity: 0,
          },
        ],
      },
      adminId
    );
  const inspectionResults = await Promise.allSettled([
    inspectionRequest("inspect-race-01"),
    inspectionRequest("inspect-race-02"),
  ]);
  assert.equal(
    inspectionResults.filter((result) => result.status === "fulfilled").length,
    1
  );
  assert.equal(fixture.returnCase.lines[0].sellableQuantity, 2);
  assert.equal(fixture.returnCase.status, "inspection_pending");
});

test("return inventory restore remains independently disabled and only sellable units are eligible", async () => {
  const disabledFixture = makeFixture({
    inventoryMutationEnabled: () => false,
  });
  await assert.rejects(
    disabledFixture.service.restoreSellableInventory(
      String(disabledFixture.returnCase._id),
      { confirmInventoryRestoration: true, approvalReason: "Approved" },
      adminId
    ),
    (error) => error.code === "RETURN_INVENTORY_RESTORATION_DISABLED"
  );

  const restorationCalls = [];
  const fixture = makeFixture({
    returnCase: {
      ...makeReturnCase(),
      status: "inventory_adjustment_pending",
      receiptClosedAt: new Date(),
      receivingWarehouse: ids.warehouse,
      lines: [
        {
          ...makeReturnCase().lines[0],
          receivedQuantity: 3,
          sellableQuantity: 2,
          damagedQuantity: 1,
          missingQuantity: 1,
        },
      ],
      inspections: [{ inspectedAt: new Date() }],
    },
    inventoryMutationEnabled: () => true,
    inventoryService: {
      restoreReturnInventory: async (input) => {
        restorationCalls.push(input);
        return {
          _id: new mongoose.Types.ObjectId(),
          previousQuantity: 10,
          newQuantity: 12,
        };
      },
    },
  });
  const caseId = String(fixture.returnCase._id);
  const result = await fixture.service.restoreSellableInventory(
    caseId,
    {
      confirmInventoryRestoration: true,
      approvalReason: "Verified sellable stock",
    },
    adminId
  );
  assert.equal(restorationCalls.length, 1);
  assert.equal(restorationCalls[0].quantity, 2);
  assert.equal(result.restoredQuantity, 2);
  assert.equal(result.returnCase.status, "inventory_adjustment_pending");
  assert.equal(result.returnCase.lines[0].damagedQuantity, 1);
});

test("return completion requires explicit inspection, disposition, and refund review", () => {
  const incomplete = makeReturnCase();
  incomplete.receiptClosedAt = new Date();
  incomplete.lines[0].receivedQuantity = 1;
  incomplete.lines[0].missingQuantity = 3;
  assert.equal(isReturnCaseComplete(incomplete), false);
  incomplete.inspections.push({ inspectedAt: new Date() });
  incomplete.lines[0].sellableQuantity = 1;
  incomplete.lines[0].inventoryAdjustment = new mongoose.Types.ObjectId();
  incomplete.refundReview.outcome = "no_refund";
  assert.equal(isReturnCaseComplete(incomplete), true);
});

test("a processed refund can resolve only one return case and no-refund reasons are audited", async () => {
  const refundId = new mongoose.Types.ObjectId();
  const refundRecord = {
    _id: refundId,
    order: ids.order,
    status: "processed",
  };
  const firstCase = makeReturnCase();
  firstCase.status = "refund_review";
  const fixture = makeFixture({
    returnCase: firstCase,
    refundRecords: [refundRecord],
  });
  const secondCase = makeReturnCase();
  secondCase._id = new mongoose.Types.ObjectId();
  secondCase.sourceShipment = new mongoose.Types.ObjectId();
  secondCase.status = "refund_review";
  secondCase.refundReview.refunds = [refundId];
  fixture.cases.push(secondCase);
  await assert.rejects(
    fixture.service.resolveRefundReview(
      String(firstCase._id),
      {
        outcome: "refunds_processed",
        refundIds: [String(refundId)],
        reason: "Refund already belongs to another return case.",
      },
      adminId
    ),
    (error) => error.code === "RETURN_REFUND_ALREADY_ASSOCIATED"
  );
  assert.equal(firstCase.refundReview.outcome, "not_reviewed");

  const noRefundCase = makeReturnCase();
  noRefundCase.status = "refund_review";
  const noRefundFixture = makeFixture({ returnCase: noRefundCase });
  const resolved = await noRefundFixture.service.resolveRefundReview(
    String(noRefundCase._id),
    {
      outcome: "no_refund",
      reason: "The administrator approved no refund after review.",
    },
    adminId
  );
  assert.equal(resolved.refundReview.outcome, "no_refund");
  assert.equal(resolved.refundReview.reason, "The administrator approved no refund after review.");
  assert.equal(resolved.auditHistory[0].action, "refund_reviewed");
});

test("inventory restoration rejects disabled and non-transactional direct calls before database access", async () => {
  let databaseCalls = 0;
  const model = {
    findById() {
      databaseCalls += 1;
      throw new Error("Database access should not occur.");
    },
  };
  const disabledRestorer = createReturnInventoryRestorer({
    featureEnabled: () => false,
    orderModel: model,
  });
  await assert.rejects(
    disabledRestorer({}),
    (error) =>
      error.code === "RETURN_INVENTORY_RESTORATION_DISABLED"
  );
  const enabledRestorer = createReturnInventoryRestorer({
    featureEnabled: () => true,
    orderModel: model,
  });
  await assert.rejects(enabledRestorer({}), /requires a MongoDB transaction/);
  assert.equal(databaseCalls, 0);
});

test("return inventory ledger restores sellable stock once and serializes against order cancellation", async () => {
  const returnCaseId = new mongoose.Types.ObjectId();
  const lineKey = `1:0:${String(ids.product)}:`;
  const inventory = {
    _id: new mongoose.Types.ObjectId(),
    quantity: 7,
    reservedQuantity: 2,
  };
  const returnCase = {
    _id: returnCaseId,
    order: ids.order,
    status: "inventory_adjustment_pending",
    receiptClosedAt: new Date(),
    receivingWarehouse: ids.warehouse,
    inspections: [{ inspectedAt: new Date() }],
    lines: [
      {
        sourcePackageNumber: 1,
        sourceOrderItemIndex: 0,
        product: ids.product,
        variantId: null,
        authorizedReturnQuantity: 4,
        receivedQuantity: 3,
        sellableQuantity: 2,
        damagedQuantity: 1,
        missingQuantity: 1,
        mismatchedQuantity: 0,
        inventoryAdjustment: null,
      },
    ],
  };
  const order = {
    _id: ids.order,
    orderStatus: "shipped",
    inventoryStatus: "deducted",
  };
  const query = (value) => ({
    session() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    },
  });
  let ledgerEntry = null;
  let stockUpdates = 0;
  let orderLocks = 0;
  const restorer = createReturnInventoryRestorer({
    featureEnabled: () => true,
    orderModel: {
      findById: () => query(order),
      async updateOne() {
        orderLocks += 1;
        return { matchedCount: 1 };
      },
    },
    returnCaseModel: {
      findById: () => query(returnCase),
    },
    productModel: {
      findById: () =>
        query({
          _id: ids.product,
          title: "Poly bags pack",
          sku: "PB-01",
          isActive: true,
          inventoryMode: "warehouse",
          trackInventory: true,
          allowBackorder: false,
          hasVariants: false,
        }),
    },
    warehouseModel: {
      findById: () =>
        query({
          _id: ids.warehouse,
          name: "Receiving",
          code: "WH-R",
          isActive: true,
        }),
    },
    inventoryModel: {
      findOne: () => query(inventory),
      async findOneAndUpdate(_filter, update) {
        stockUpdates += 1;
        inventory.quantity += update.$inc.quantity;
        return inventory;
      },
    },
    adjustmentModel: {
      findOne: () => query(ledgerEntry),
      async create([document]) {
        ledgerEntry = { _id: new mongoose.Types.ObjectId(), ...document };
        return [ledgerEntry];
      },
    },
    refreshProductSummary: async () => {},
  });
  const input = {
    productId: String(ids.product),
    variantId: null,
    warehouseId: String(ids.warehouse),
    quantity: 2,
    returnCaseId: String(returnCaseId),
    returnLineKey: lineKey,
    orderId: String(ids.order),
    adminUser: ids.admin,
    reason: "Approved sellable units",
    session: {},
  };
  const first = await restorer(input);
  const replay = await restorer(input);
  assert.equal(first.adjustmentType, "warehouse_return_restoration");
  assert.equal(String(first.sourceReturnCase), String(returnCaseId));
  assert.equal(first.sourceReturnLineKey, lineKey);
  assert.equal(String(replay._id), String(first._id));
  assert.equal(inventory.quantity, 9);
  assert.equal(stockUpdates, 1);
  assert.equal(orderLocks, 2);
});

test("return inventory restoration stops when cancellation changes the order inventory state", async () => {
  const query = (value) => ({
    session() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    },
  });
  let stockAccessed = false;
  const restorer = createReturnInventoryRestorer({
    featureEnabled: () => true,
    orderModel: {
      findById: () =>
        query({
          _id: ids.order,
          orderStatus: "shipped",
          inventoryStatus: "deducted",
        }),
      async updateOne() {
        return { matchedCount: 0 };
      },
    },
    inventoryModel: {
      findOne() {
        stockAccessed = true;
      },
    },
  });
  await assert.rejects(
    restorer({
      productId: String(ids.product),
      warehouseId: String(ids.warehouse),
      quantity: 1,
      returnCaseId: new mongoose.Types.ObjectId(),
      returnLineKey: "1:0:product:",
      orderId: String(ids.order),
      adminUser: ids.admin,
      reason: "Approved",
      session: {},
    }),
    /Order inventory state changed/
  );
  assert.equal(stockAccessed, false);
});

test("return inventory restoration validates its receiving warehouse and variant before stock access", async () => {
  const returnCaseId = new mongoose.Types.ObjectId();
  const otherWarehouseId = new mongoose.Types.ObjectId();
  const otherVariantId = new mongoose.Types.ObjectId();
  const lineKey = `1:0:${String(ids.product)}:`;
  const returnCase = {
    _id: returnCaseId,
    order: ids.order,
    status: "inventory_adjustment_pending",
    receiptClosedAt: new Date(),
    receivingWarehouse: ids.warehouse,
    inspections: [{ inspectedAt: new Date() }],
    lines: [
      {
        sourcePackageNumber: 1,
        sourceOrderItemIndex: 0,
        product: ids.product,
        variantId: null,
        authorizedReturnQuantity: 1,
        receivedQuantity: 1,
        sellableQuantity: 1,
        damagedQuantity: 0,
        missingQuantity: 0,
        mismatchedQuantity: 0,
        inventoryAdjustment: null,
      },
    ],
  };
  const query = (value) => ({
    session() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    },
  });
  let stockAccessed = false;
  const restorer = createReturnInventoryRestorer({
    featureEnabled: () => true,
    orderModel: {
      findById: () =>
        query({
          _id: ids.order,
          orderStatus: "shipped",
          inventoryStatus: "deducted",
        }),
      async updateOne() {
        return { matchedCount: 1 };
      },
    },
    returnCaseModel: {
      findById: () => query(returnCase),
    },
    inventoryModel: {
      findOne() {
        stockAccessed = true;
      },
    },
  });
  const baseInput = {
    productId: String(ids.product),
    warehouseId: String(ids.warehouse),
    quantity: 1,
    returnCaseId,
    returnLineKey: lineKey,
    orderId: String(ids.order),
    adminUser: ids.admin,
    reason: "Approved",
    session: {},
  };
  await assert.rejects(
    restorer({ ...baseInput, warehouseId: String(otherWarehouseId) }),
    /not approved for inventory restoration/
  );
  await assert.rejects(
    restorer({ ...baseInput, variantId: String(otherVariantId) }),
    /does not match the approved return line/
  );
  assert.equal(stockAccessed, false);
});

test("return stock, adjustment ledger, and case save share one transaction boundary", async () => {
  const persisted = {
    stockQuantity: 10,
    adjustment: null,
    returnCaseSaved: false,
  };
  const session = { staged: {} };
  const fixture = makeFixture({
    returnCase: {
      ...makeReturnCase(),
      status: "inventory_adjustment_pending",
      receiptClosedAt: new Date(),
      receivingWarehouse: ids.warehouse,
      inspections: [{ inspectedAt: new Date() }],
      lines: [
        {
          ...makeReturnCase().lines[0],
          receivedQuantity: 2,
          authorizedReturnQuantity: 4,
          sellableQuantity: 2,
          missingQuantity: 2,
        },
      ],
    },
    inventoryMutationEnabled: () => true,
    transactionRunner: async (operation) => {
      try {
        const result = await operation(session);
        Object.assign(persisted, session.staged);
        return result;
      } catch (error) {
        session.staged = {};
        throw error;
      }
    },
    inventoryService: {
      restoreReturnInventory: async (input) => {
        assert.equal(input.session, session);
        session.staged.stockQuantity = persisted.stockQuantity + input.quantity;
        session.staged.adjustment = { quantity: input.quantity };
        return {
          _id: new mongoose.Types.ObjectId(),
          previousQuantity: persisted.stockQuantity,
          newQuantity: persisted.stockQuantity + input.quantity,
        };
      },
    },
  });
  fixture.repository.saveCase = async (_returnCase, saveSession) => {
    assert.equal(saveSession, session);
    session.staged.returnCaseSaved = true;
    throw new Error("Simulated case persistence failure");
  };

  await assert.rejects(
    fixture.service.restoreSellableInventory(
      String(fixture.returnCase._id),
      {
        confirmInventoryRestoration: true,
        approvalReason: "Approved sellable units",
      },
      adminId
    ),
    /Simulated case persistence failure/
  );
  assert.deepEqual(persisted, {
    stockQuantity: 10,
    adjustment: null,
    returnCaseSaved: false,
  });
});
