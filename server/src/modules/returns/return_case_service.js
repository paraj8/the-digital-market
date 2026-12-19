const crypto = require("crypto");
const mongoose = require("mongoose");

const Order = require("../orders/order_model");
const Shipment = require("../shipping/shipment_model");
const Warehouse = require("../warehouses/warehouse_model");
const Product = require("../products/products_model");
const InventoryAdjustment = require("../inventory/inventory_adjustment_model");
const inventoryService = require("../inventory/inventory_service");
const PaymentRefund = require("../razorpay/refund_model");
const WarehouseReturnCase = require("./warehouse_return_case_model");
const {
  RETURN_INVENTORY_DISABLED_REASON,
  createReturnInventoryDisabledError,
  isReturnInventoryRestorationEnabled,
} = require("./return_inventory_feature_flag");
const {
  ReturnValidationError,
  validateRequestedReturnLines,
  validateReturnInspectionQuantities,
} = require("../shipping/return_validation");
const { runMongoTransaction } = require("../../services/mongo_transaction_service");

const RETURN_STATUSES = [
  "rto_initiated",
  "return_in_transit",
  "received",
  "inspection_pending",
  "inspection_completed",
  "inventory_adjustment_pending",
  "refund_review",
  "completed",
  "reconciliation_required",
];
const PAGE_LIMIT_MAX = 100;

class ReturnOperationError extends Error {
  constructor(message, code, statusCode = 400) {
    super(message);
    this.name = "ReturnOperationError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

const idString = (value) => (value == null ? null : String(value));

const parseUtcDate = (value, label) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ReturnOperationError(
      `${label} must use YYYY-MM-DD.`,
      "RETURN_FILTER_INVALID"
    );
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ReturnOperationError(`${label} is invalid.`, "RETURN_FILTER_INVALID");
  }
  return date;
};

const parseObjectId = (value, label) => {
  if (!mongoose.Types.ObjectId.isValid(String(value))) {
    throw new ReturnOperationError(`Invalid ${label}.`, "RETURN_ID_INVALID");
  }
  return new mongoose.Types.ObjectId(String(value));
};

const withSession = (query, session) =>
  session && typeof query.session === "function"
    ? query.session(session)
    : query;

const stableStringify = (value) => {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
};

const requestFingerprint = (value) =>
  crypto.createHash("sha256").update(stableStringify(value)).digest("hex");

const validateRequestKey = (value) => {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9._:-]{8,128}$/.test(value)
  ) {
    throw new ReturnOperationError(
      "A valid idempotency request key is required.",
      "RETURN_REQUEST_KEY_INVALID"
    );
  }
  return value;
};

const validateText = (value, label, maxLength = 1000) => {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.trim().length > maxLength
  ) {
    throw new ReturnOperationError(
      `${label} is required and must be ${maxLength} characters or fewer.`,
      "RETURN_TEXT_INVALID"
    );
  }
  return value.trim();
};

const normalizeEvidenceReferences = (references, { required = false } = {}) => {
  if (references === undefined) return [];
  if (
    !Array.isArray(references) ||
    references.length > 10 ||
    (required && references.length === 0)
  ) {
    throw new ReturnOperationError(
      "Provide between one and ten evidence references.",
      "RETURN_EVIDENCE_INVALID"
    );
  }
  return references.map((entry) => {
    if (
      !entry ||
      typeof entry.reference !== "string" ||
      !entry.reference.trim() ||
      entry.reference.trim().length > 500 ||
      (entry.description !== undefined &&
        (typeof entry.description !== "string" ||
          entry.description.length > 300))
    ) {
      throw new ReturnOperationError(
        "Each evidence reference must have a valid reference and optional short description.",
        "RETURN_EVIDENCE_INVALID"
      );
    }
    return {
      reference: entry.reference.trim(),
      description: entry.description?.trim() || "",
    };
  });
};

const sourcePackageLines = (order, shipment) => {
  const lines = [];
  for (const packageSnapshot of shipment.packages || []) {
    const contents =
      Array.isArray(packageSnapshot.contents) &&
      packageSnapshot.contents.length > 0
        ? packageSnapshot.contents
        : [
            {
              orderItemIndex: packageSnapshot.orderItemIndex,
              productId: packageSnapshot.productId,
              variantId: packageSnapshot.variantId ?? null,
              quantity: packageSnapshot.quantity,
            },
          ];
    for (const content of contents) {
      const item = order.items?.[content.orderItemIndex];
      if (
        !item ||
        idString(item.product) !== idString(content.productId) ||
        idString(item.variantId) !== idString(content.variantId) ||
        !Number.isSafeInteger(content.quantity) ||
        content.quantity < 1 ||
        !Number.isSafeInteger(packageSnapshot.packageNumber) ||
        packageSnapshot.packageNumber < 1
      ) {
        throw new ReturnOperationError(
          "A saved package item does not match the immutable order snapshot.",
          "RETURN_SOURCE_SNAPSHOT_CONFLICT",
          409
        );
      }
      lines.push({
        packageNumber: packageSnapshot.packageNumber,
        orderItemIndex: content.orderItemIndex,
        productId: idString(content.productId),
        variantId: idString(content.variantId),
        quantity: content.quantity,
        productTitle: item.title,
        productSku: item.sku || "",
        variantSku: content.sku || "",
      });
    }
  }
  if (!lines.length) {
    throw new ReturnOperationError(
      "The shipment has no verifiable package item snapshots.",
      "RETURN_SOURCE_SNAPSHOT_MISSING",
      409
    );
  }
  return lines;
};

const caseLineKey = (line) =>
  [
    line.sourcePackageNumber,
    line.sourceOrderItemIndex,
    idString(line.product) ?? "",
    idString(line.variantId) ?? "",
  ].join(":");

const toPublicCase = (returnCase) =>
  typeof returnCase?.toObject === "function"
    ? returnCase.toObject()
    : returnCase;

const createDefaultRepository = ({
  orderModel = Order,
  shipmentModel = Shipment,
  warehouseModel = Warehouse,
  productModel = Product,
  returnCaseModel = WarehouseReturnCase,
  adjustmentModel = InventoryAdjustment,
  refundModel = PaymentRefund,
} = {}) => ({
  getOrder(orderId, session) {
    return withSession(orderModel.findById(orderId), session);
  },
  async serializeOrderReturnAuthorization(orderId, session) {
    const result = await orderModel.updateOne(
      { _id: orderId },
      { $inc: { __v: 1 } },
      { session, timestamps: false }
    );
    if (!result.matchedCount) {
      throw new ReturnOperationError(
        "The order no longer exists.",
        "RETURN_ORDER_NOT_FOUND",
        404
      );
    }
  },
  getShipment(shipmentId, session) {
    return withSession(shipmentModel.findById(shipmentId), session);
  },
  listShipments(orderId, session) {
    return withSession(shipmentModel.find({ order: orderId }), session);
  },
  getWarehouse(warehouseId, session) {
    return withSession(warehouseModel.findById(warehouseId), session);
  },
  getProduct(productId, session) {
    return withSession(productModel.findById(productId), session);
  },
  findCaseByShipment(shipmentId, session) {
    return withSession(
      returnCaseModel.findOne({ sourceShipment: shipmentId }),
      session
    );
  },
  getCase(caseId, session) {
    return withSession(returnCaseModel.findById(caseId), session);
  },
  listCasesByOrder(orderId, session) {
    return withSession(returnCaseModel.find({ order: orderId }), session);
  },
  createCase(document, session) {
    return returnCaseModel.create([document], { session }).then(
      ([created]) => created
    );
  },
  saveCase(returnCase, session) {
    return returnCase.save({ session }).then(() => returnCase);
  },
  findAdjustment(returnCaseId, lineKey, session) {
    return withSession(
      adjustmentModel.findOne({
        sourceReturnCase: returnCaseId,
        sourceReturnLineKey: lineKey,
      }),
      session
    );
  },
  findRefunds(orderId, refundIds, session) {
    return withSession(
      refundModel.find({
        _id: { $in: refundIds },
        order: orderId,
      }),
      session
    );
  },
  findCaseByRefundId(refundId, excludedCaseId, session) {
    return withSession(
      returnCaseModel.findOne({
        "refundReview.refunds": refundId,
        _id: { $ne: excludedCaseId },
      }),
      session
    );
  },
  async listCases({ filter, page, limit }) {
    const [cases, total] = await Promise.all([
      returnCaseModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      returnCaseModel.countDocuments(filter),
    ]);
    const counts = await returnCaseModel.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]);
    return {
      cases,
      total,
      counts: Object.fromEntries(counts.map(({ _id, count }) => [_id, count])),
    };
  },
});

const makeAuditEntry = ({
  action,
  fromStatus = null,
  toStatus = null,
  reason,
  evidenceReferences = [],
  actor,
  occurredAt,
}) => ({
  action,
  fromStatus,
  toStatus,
  reason,
  evidenceReferences,
  actor,
  occurredAt,
});

const calculateLineDisposition = (lines) => ({
  sellable: lines.reduce((sum, line) => sum + line.sellableQuantity, 0),
  nonSellable: lines.reduce(
    (sum, line) => sum + line.damagedQuantity + line.mismatchedQuantity,
    0
  ),
  inspectionComplete: lines.every(
    (line) =>
      line.receivedQuantity ===
      line.sellableQuantity +
        line.damagedQuantity +
        line.mismatchedQuantity
  ),
});

const isReturnCaseComplete = (returnCase) => {
  if (
    !returnCase.receiptClosedAt ||
    !returnCase.inspections?.length ||
    returnCase.refundReview?.outcome === "not_reviewed"
  ) {
    return false;
  }
  const disposition = calculateLineDisposition(returnCase.lines);
  if (
    returnCase.lines.some(
      (line) =>
        line.receivedQuantity > line.authorizedReturnQuantity ||
        line.missingQuantity !==
          line.authorizedReturnQuantity - line.receivedQuantity
    ) ||
    !disposition.inspectionComplete ||
    returnCase.lines.some(
      (line) =>
        line.sellableQuantity > 0 &&
        !line.inventoryAdjustment
    )
  ) {
    return false;
  }
  return (
    disposition.nonSellable === 0 ||
    ["quarantined", "disposed"].includes(
      returnCase.nonSellableDisposition?.status
    )
  );
};

const buildCaseListFilter = ({
  search = "",
  status = "",
  warehouseId = "",
  dateFrom = "",
  dateTo = "",
}) => {
  const filter = {};
  if (
    typeof search !== "string" ||
    search.length > 200 ||
    typeof status !== "string" ||
    typeof warehouseId !== "string"
  ) {
    throw new ReturnOperationError(
      "Search, status, and warehouse filters must be valid strings.",
      "RETURN_FILTER_INVALID"
    );
  }
  if (status) {
    if (!RETURN_STATUSES.includes(status)) {
      throw new ReturnOperationError(
        "Invalid return status filter.",
        "RETURN_FILTER_INVALID"
      );
    }
    filter.status = status;
  }
  if (warehouseId) {
    filter.receivingWarehouse = parseObjectId(
      warehouseId,
      "receiving warehouse ID"
    );
  }
  const createdAt = {};
  if (dateFrom) {
    createdAt.$gte = parseUtcDate(dateFrom, "Start date");
  }
  if (dateTo) {
    const end = parseUtcDate(dateTo, "End date");
    end.setUTCDate(end.getUTCDate() + 1);
    createdAt.$lt = end;
  }
  if (createdAt.$gte && createdAt.$lt && createdAt.$gte >= createdAt.$lt) {
    throw new ReturnOperationError(
      "Start date must not be after end date.",
      "RETURN_FILTER_INVALID"
    );
  }
  if (Object.keys(createdAt).length) filter.createdAt = createdAt;
  if (search.trim()) {
    const value = search.trim();
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const clauses = [{ sourceAwb: new RegExp(escaped, "i") }];
    if (mongoose.Types.ObjectId.isValid(value)) {
      clauses.push({ order: new mongoose.Types.ObjectId(value) });
    }
    filter.$or = clauses;
  }
  return filter;
};

const createReturnCaseService = ({
  repository = createDefaultRepository(),
  transactionRunner = runMongoTransaction,
  inventoryService: inventoryOperations = inventoryService,
  inventoryMutationEnabled = isReturnInventoryRestorationEnabled,
  now = () => new Date(),
} = {}) => {
  const getCaseOrThrow = async (caseId, session) => {
    const returnCase = await repository.getCase(
      parseObjectId(caseId, "return case ID"),
      session
    );
    if (!returnCase) {
      throw new ReturnOperationError(
        "Return case was not found.",
        "RETURN_CASE_NOT_FOUND",
        404
      );
    }
    return returnCase;
  };

  const createCase = async (input, adminId) =>
    transactionRunner(async (session) => {
      const actor = parseObjectId(adminId, "administrator ID");
      const orderId = parseObjectId(input.orderId, "order ID");
      const shipmentId = parseObjectId(input.shipmentId, "shipment ID");
      const order = await repository.getOrder(orderId, session);
      const shipment = await repository.getShipment(shipmentId, session);
      if (!order || !shipment || idString(shipment.order) !== idString(order._id)) {
        throw new ReturnOperationError(
          "The source shipment does not belong to this order.",
          "RETURN_SOURCE_SHIPMENT_INVALID",
          404
        );
      }
      if (
        order.orderStatus === "cancelled" ||
        order.inventoryStatus !== "deducted"
      ) {
        throw new ReturnOperationError(
          "Return authorization is unavailable because order inventory has already been restored or is not in the shipped inventory state.",
          "RETURN_ORDER_RESTORATION_CONFLICT",
          409
        );
      }
      if (
        shipment.bookingState !== "booked" ||
        typeof shipment.awb !== "string" ||
        !shipment.awb.trim()
      ) {
        throw new ReturnOperationError(
          "A confirmed booked shipment with an AWB is required.",
          "RETURN_SHIPMENT_NOT_BOOKED",
          409
        );
      }
      const existing = await repository.findCaseByShipment(shipment._id, session);
      if (existing) {
        throw new ReturnOperationError(
          "A return case already exists for this source shipment.",
          "RETURN_CASE_ALREADY_EXISTS",
          409
        );
      }

      const sourceLines = sourcePackageLines(order, shipment);
      const trackingHandover = Boolean(
        shipment.tracking?.handedOverAt &&
          Number.isFinite(new Date(shipment.tracking.handedOverAt).getTime())
      );
      const externalVerification = input.externalVerification || {};
      const externalDescription = validateText(
        externalVerification.sourceDescription,
        "External verification description",
        500
      );
      const evidenceReferences = normalizeEvidenceReferences(
        externalVerification.evidenceReferences,
        { required: true }
      );
      const manualHandover =
        input.physicalHandoverVerified === true &&
        Boolean(externalDescription) &&
        evidenceReferences.length > 0;
      const validatedLines = validateRequestedReturnLines({
        sourceShipmentHandedOver: trackingHandover || manualHandover,
        sourcePackageLines: sourceLines,
        requestedReturnLines: input.lines,
      });

      if (typeof repository.serializeOrderReturnAuthorization === "function") {
        await repository.serializeOrderReturnAuthorization(order._id, session);
      }
      const priorCases = await repository.listCasesByOrder(order._id, session);
      const authorizedByOrderItem = new Map();
      for (const priorCase of priorCases) {
        for (const line of priorCase.lines || []) {
          const key = `${line.sourceOrderItemIndex}:${idString(
            line.product
          )}:${idString(line.variantId) ?? ""}`;
          authorizedByOrderItem.set(
            key,
            (authorizedByOrderItem.get(key) || 0) +
              line.authorizedReturnQuantity
          );
        }
      }
      const requestedByOrderItem = new Map();
      for (const line of validatedLines) {
        const key = `${line.orderItemIndex}:${line.productId}:${line.variantId ?? ""}`;
        requestedByOrderItem.set(
          key,
          (requestedByOrderItem.get(key) || 0) + line.quantity
        );
      }
      for (const [key, quantity] of requestedByOrderItem) {
        const [itemIndexText] = key.split(":");
        const item = order.items[Number(itemIndexText)];
        const alreadyAuthorized = authorizedByOrderItem.get(key) || 0;
        if (
          !item ||
          alreadyAuthorized + quantity > item.quantity
        ) {
          throw new ReturnOperationError(
            "Authorized returns across this order exceed the original sellable-unit quantity.",
            "RETURN_ORDER_QUANTITY_EXCEEDED",
            409
          );
        }
      }

      const timestamp = now();
      const caseLines = validatedLines.map((line) => {
        const original = sourceLines.find(
          (sourceLine) =>
            sourceLine.packageNumber === line.packageNumber &&
            sourceLine.orderItemIndex === line.orderItemIndex &&
            sourceLine.productId === line.productId &&
            sourceLine.variantId === (line.variantId ?? null)
        );
        return {
          sourcePackageNumber: line.packageNumber,
          sourceOrderItemIndex: line.orderItemIndex,
          product: parseObjectId(line.productId, "product ID"),
          variantId: line.variantId
            ? parseObjectId(line.variantId, "variant ID")
            : null,
          productTitle: original.productTitle,
          productSku: original.productSku,
          variantSku: original.variantSku,
          shippedQuantity: original.quantity,
          authorizedReturnQuantity: line.quantity,
        };
      });
      const document = {
        order: order._id,
        sourceShipment: shipment._id,
        providerId: shipment.providerId,
        sourceAwb: shipment.awb.trim(),
        originalDispatchWarehouse: {
          warehouseId: shipment.warehouse.warehouseId,
          warehouseName: shipment.warehouse.warehouseName,
          warehouseCode: shipment.warehouse.warehouseCode,
        },
        status: "rto_initiated",
        externalVerification: {
          sourceDescription: externalDescription,
          verifiedBy: actor,
          verifiedAt: timestamp,
          evidenceReferences,
        },
        lines: caseLines,
        auditHistory: [
          makeAuditEntry({
            action: "case_created",
            toStatus: "rto_initiated",
            reason: externalDescription,
            evidenceReferences,
            actor,
            occurredAt: timestamp,
          }),
        ],
      };

      try {
        const created = await repository.createCase(document, session);
        return toPublicCase(created);
      } catch (error) {
        if (error?.code === 11000) {
          throw new ReturnOperationError(
            "A return case already exists for this source shipment.",
            "RETURN_CASE_ALREADY_EXISTS",
            409
          );
        }
        throw error;
      }
    });

  const authorizeAdditionalQuantities = async (caseId, input, adminId) =>
    transactionRunner(async (session) => {
      const actor = parseObjectId(adminId, "administrator ID");
      const returnCase = await getCaseOrThrow(caseId, session);
      const requestKey = validateRequestKey(input.requestKey);
      const reason = validateText(input.reason, "Authorization reason");
      const evidenceReferences = normalizeEvidenceReferences(
        input.evidenceReferences,
        { required: true }
      );
      if (!Array.isArray(input.lines) || input.lines.length === 0) {
        throw new ReturnOperationError(
          "At least one additional package-item quantity is required.",
          "RETURN_AUTHORIZATION_LINES_REQUIRED"
        );
      }
      const lines = input.lines.map((line) => ({
        sourcePackageNumber: line?.sourcePackageNumber,
        sourceOrderItemIndex: line?.sourceOrderItemIndex,
        quantity: line?.quantity,
      }));
      const fingerprint = requestFingerprint({
        lines,
        reason,
        evidenceReferences,
      });
      const priorRequest = (returnCase.authorizationRequests || []).find(
        (request) => request.requestKey === requestKey
      );
      if (priorRequest) {
        if (priorRequest.requestFingerprint !== fingerprint) {
          throw new ReturnOperationError(
            "The idempotency key was already used for a different authorization.",
            "RETURN_REQUEST_KEY_CONFLICT",
            409
          );
        }
        return toPublicCase(returnCase);
      }
      if (
        !["rto_initiated", "return_in_transit"].includes(returnCase.status) ||
        returnCase.receipts?.length ||
        returnCase.receiptClosedAt
      ) {
        throw new ReturnOperationError(
          "Additional quantities can only be authorized before physical receipt begins.",
          "RETURN_AUTHORIZATION_NOT_ALLOWED",
          409
        );
      }

      const order = await repository.getOrder(returnCase.order, session);
      const shipment = await repository.getShipment(
        returnCase.sourceShipment,
        session
      );
      if (
        !order ||
        !shipment ||
        idString(shipment.order) !== idString(order._id) ||
        order.orderStatus === "cancelled" ||
        order.inventoryStatus !== "deducted"
      ) {
        throw new ReturnOperationError(
          "The source order or shipment is no longer eligible for return authorization.",
          "RETURN_SOURCE_SHIPMENT_INVALID",
          409
        );
      }
      const sourceLines = sourcePackageLines(order, shipment);
      const requestedLines = lines.map((requested) => {
        const caseLine = returnCase.lines.find(
          (line) =>
            line.sourcePackageNumber === requested.sourcePackageNumber &&
            line.sourceOrderItemIndex === requested.sourceOrderItemIndex
        );
        const source = sourceLines.find(
          (line) =>
            line.packageNumber === requested.sourcePackageNumber &&
            line.orderItemIndex === requested.sourceOrderItemIndex
        );
        if (
          !caseLine ||
          !source ||
          idString(caseLine.product) !== source.productId ||
          idString(caseLine.variantId) !== source.variantId ||
          caseLine.shippedQuantity !== source.quantity
        ) {
          throw new ReturnOperationError(
            "An additional quantity must match an existing, unchanged source-shipment item.",
            "RETURN_SOURCE_SNAPSHOT_CONFLICT",
            409
          );
        }
        return {
          packageNumber: source.packageNumber,
          orderItemIndex: source.orderItemIndex,
          productId: source.productId,
          variantId: source.variantId,
          quantity: requested.quantity,
        };
      });
      const validatedLines = validateRequestedReturnLines({
        sourceShipmentHandedOver: true,
        sourcePackageLines: sourceLines,
        previousReturnLines: returnCase.lines.map((line) => ({
          packageNumber: line.sourcePackageNumber,
          orderItemIndex: line.sourceOrderItemIndex,
          productId: idString(line.product),
          variantId: idString(line.variantId),
          quantity: line.authorizedReturnQuantity,
        })),
        requestedReturnLines: requestedLines,
      });

      if (typeof repository.serializeOrderReturnAuthorization === "function") {
        await repository.serializeOrderReturnAuthorization(order._id, session);
      }
      const priorCases = await repository.listCasesByOrder(order._id, session);
      const authorizedByOrderItem = new Map();
      for (const priorCase of priorCases) {
        for (const line of priorCase.lines || []) {
          const key = `${line.sourceOrderItemIndex}:${idString(
            line.product
          )}:${idString(line.variantId) ?? ""}`;
          authorizedByOrderItem.set(
            key,
            (authorizedByOrderItem.get(key) || 0) +
              line.authorizedReturnQuantity
          );
        }
      }
      const requestedByOrderItem = new Map();
      for (const line of validatedLines) {
        const key = `${line.orderItemIndex}:${line.productId}:${line.variantId ?? ""}`;
        requestedByOrderItem.set(
          key,
          (requestedByOrderItem.get(key) || 0) + line.quantity
        );
      }
      for (const [key, quantity] of requestedByOrderItem) {
        const [itemIndexText] = key.split(":");
        const item = order.items[Number(itemIndexText)];
        if (
          !item ||
          authorizedByOrderItem.get(key) === undefined ||
          authorizedByOrderItem.get(key) + quantity > item.quantity
        ) {
          throw new ReturnOperationError(
            "Additional authorization across this order exceeds the original sellable-unit quantity.",
            "RETURN_ORDER_QUANTITY_EXCEEDED",
            409
          );
        }
      }

      const timestamp = now();
      for (const line of validatedLines) {
        const caseLine = returnCase.lines.find(
          (entry) =>
            entry.sourcePackageNumber === line.packageNumber &&
            entry.sourceOrderItemIndex === line.orderItemIndex
        );
        const previousQuantity = caseLine.authorizedReturnQuantity;
        caseLine.authorizedReturnQuantity += line.quantity;
        if (!Array.isArray(caseLine.authorizationHistory)) {
          caseLine.authorizationHistory = [];
        }
        caseLine.authorizationHistory.push({
          requestKey,
          previousQuantity,
          addedQuantity: line.quantity,
          newQuantity: caseLine.authorizedReturnQuantity,
          reason,
          evidenceReferences,
          authorizedBy: actor,
          authorizedAt: timestamp,
        });
      }
      if (!Array.isArray(returnCase.authorizationRequests)) {
        returnCase.authorizationRequests = [];
      }
      returnCase.authorizationRequests.push({
        requestKey,
        requestFingerprint: fingerprint,
        reason,
        evidenceReferences,
        authorizedBy: actor,
        authorizedAt: timestamp,
      });
      returnCase.auditHistory.push(
        makeAuditEntry({
          action: "quantity_authorized",
          reason,
          evidenceReferences,
          actor,
          occurredAt: timestamp,
        })
      );
      return toPublicCase(await repository.saveCase(returnCase, session));
    });

  const transitionCase = async (caseId, input, adminId) =>
    transactionRunner(async (session) => {
      const actor = parseObjectId(adminId, "administrator ID");
      const returnCase = await getCaseOrThrow(caseId, session);
      const targetStatus = input.targetStatus;
      const reason = validateText(input.reason, "Transition reason");
      const evidenceReferences = normalizeEvidenceReferences(
        input.evidenceReferences
      );
      const fromStatus = returnCase.status;
      const allowed =
        (fromStatus === "rto_initiated" &&
          targetStatus === "return_in_transit") ||
        (fromStatus === "inspection_completed" &&
          ["inventory_adjustment_pending", "refund_review"].includes(
            targetStatus
          )) ||
        (fromStatus === "inventory_adjustment_pending" &&
          targetStatus === "refund_review");
      if (!allowed) {
        throw new ReturnOperationError(
          "This return lifecycle transition is not permitted.",
          "RETURN_TRANSITION_INVALID",
          409
        );
      }
      if (targetStatus === "inventory_adjustment_pending") {
        const disposition = calculateLineDisposition(returnCase.lines);
        if (
          !returnCase.receiptClosedAt ||
          !returnCase.inspections.length ||
          !disposition.inspectionComplete ||
          disposition.sellable === 0
        ) {
          throw new ReturnOperationError(
            "Inventory adjustment is available only after inspection confirms sellable units.",
            "RETURN_INVENTORY_NOT_READY",
            409
          );
        }
      }
      if (targetStatus === "refund_review") {
        const disposition = calculateLineDisposition(returnCase.lines);
        const unresolvedSellable = returnCase.lines.some(
          (line) => line.sellableQuantity > 0 && !line.inventoryAdjustment
        );
        const unresolvedNonSellable =
          disposition.nonSellable > 0 &&
          !["quarantined", "disposed"].includes(
            returnCase.nonSellableDisposition?.status
          );
        if (
          !returnCase.receiptClosedAt ||
          !returnCase.inspections.length ||
          !disposition.inspectionComplete ||
          unresolvedSellable ||
          unresolvedNonSellable
        ) {
          throw new ReturnOperationError(
            "Inventory and non-sellable disposition must be resolved before refund review.",
            "RETURN_INVENTORY_DISPOSITION_PENDING",
            409
          );
        }
      }
      returnCase.status = targetStatus;
      returnCase.auditHistory.push(
        makeAuditEntry({
          action: "status_changed",
          fromStatus,
          toStatus: targetStatus,
          reason,
          evidenceReferences,
          actor,
          occurredAt: now(),
        })
      );
      if (returnCase.status === "inspection_pending") {
        returnCase.status = "inspection_pending";
      }
      returnCase.auditHistory.push(
        makeAuditEntry({
          action: "status_changed",
          fromStatus,
          toStatus: returnCase.status,
          reason: input.notes?.trim() || "Physical receipt recorded.",
          actor,
          occurredAt: timestamp,
        })
      );
      return toPublicCase(await repository.saveCase(returnCase, session));
    });

  const recordReceipt = async (caseId, input, adminId) =>
    transactionRunner(async (session) => {
      const actor = parseObjectId(adminId, "administrator ID");
      const returnCase = await getCaseOrThrow(caseId, session);
      const requestKey = validateRequestKey(input.requestKey);
      const evidenceReferences = normalizeEvidenceReferences(
        input.evidenceReferences
      );
      const normalizedLines = Array.isArray(input.lines)
        ? input.lines.map((line) => ({
            sourcePackageNumber: line.sourcePackageNumber,
            sourceOrderItemIndex: line.sourceOrderItemIndex,
            quantity: line.quantity,
          }))
        : null;
      const fingerprint = requestFingerprint({
        receivingWarehouseId: String(input.receivingWarehouseId ?? ""),
        lines: normalizedLines,
        receiptClosed: input.receiptClosed === true,
        notes: input.notes?.trim() || "",
        evidenceReferences,
      });
      const priorRequest = returnCase.receipts.find(
        (receipt) => receipt.requestKey === requestKey
      );
      if (priorRequest) {
        if (priorRequest.requestFingerprint !== fingerprint) {
          throw new ReturnOperationError(
            "The idempotency key was already used for a different receipt.",
            "RETURN_REQUEST_KEY_CONFLICT",
            409
          );
        }
        return toPublicCase(returnCase);
      }
      if (
        !["rto_initiated", "return_in_transit", "received", "inspection_pending"].includes(
          returnCase.status
        ) ||
        returnCase.receiptClosedAt
      ) {
        throw new ReturnOperationError(
          "This return case is not accepting further receipts.",
          "RETURN_RECEIPT_NOT_ALLOWED",
          409
        );
      }
      if (input.physicalReceiptConfirmed !== true) {
        throw new ReturnOperationError(
          "Explicit physical warehouse receipt confirmation is required.",
          "RETURN_RECEIPT_NOT_CONFIRMED"
        );
      }
      const warehouseId = parseObjectId(
        input.receivingWarehouseId,
        "receiving warehouse ID"
      );
      const warehouse = await repository.getWarehouse(warehouseId, session);
      if (!warehouse || warehouse.isActive !== true) {
        throw new ReturnOperationError(
          "Select an active receiving warehouse.",
          "RETURN_WAREHOUSE_INVALID",
          409
        );
      }
      if (
        returnCase.receivingWarehouse &&
        idString(returnCase.receivingWarehouse) !== idString(warehouse._id)
      ) {
        throw new ReturnOperationError(
          "The receiving warehouse cannot change after receipt has begun.",
          "RETURN_WAREHOUSE_CONFLICT",
          409
        );
      }
      if (
        !Array.isArray(normalizedLines) ||
        normalizedLines.some(
          (line) =>
            !Number.isSafeInteger(line.sourcePackageNumber) ||
            !Number.isSafeInteger(line.sourceOrderItemIndex) ||
            !Number.isSafeInteger(line.quantity) ||
            line.quantity < 1
        )
      ) {
        throw new ReturnOperationError(
          "Receipt lines must contain original package references and positive whole quantities.",
          "RETURN_RECEIPT_LINES_INVALID"
        );
      }
      const requestedLines = normalizedLines.map((line) => {
        const source = returnCase.lines.find(
          (entry) =>
            entry.sourcePackageNumber === line.sourcePackageNumber &&
            entry.sourceOrderItemIndex === line.sourceOrderItemIndex
        );
        if (!source) {
          throw new ReturnOperationError(
            "A receipt line does not match an authorized package item.",
            "RETURN_SOURCE_LINE_NOT_FOUND",
            409
          );
        }
        return {
          packageNumber: source.sourcePackageNumber,
          orderItemIndex: source.sourceOrderItemIndex,
          productId: idString(source.product),
          variantId: idString(source.variantId),
          quantity: line.quantity,
        };
      });
      if (requestedLines.length) {
        validateRequestedReturnLines({
          sourceShipmentHandedOver: true,
          sourcePackageLines: returnCase.lines.map((line) => ({
            packageNumber: line.sourcePackageNumber,
            orderItemIndex: line.sourceOrderItemIndex,
            productId: idString(line.product),
            variantId: idString(line.variantId),
            quantity: line.authorizedReturnQuantity,
          })),
          previousReturnLines: returnCase.lines
            .filter((line) => line.receivedQuantity > 0)
            .map((line) => ({
              packageNumber: line.sourcePackageNumber,
              orderItemIndex: line.sourceOrderItemIndex,
              productId: idString(line.product),
              variantId: idString(line.variantId),
              quantity: line.receivedQuantity,
            })),
          requestedReturnLines: requestedLines,
        });
      } else if (input.receiptClosed !== true) {
        throw new ReturnOperationError(
          "A receipt must include physically received units or explicitly close the return with zero new units.",
          "RETURN_RECEIPT_LINES_REQUIRED"
        );
      }

      for (const line of normalizedLines) {
        const target = returnCase.lines.find(
          (entry) =>
            entry.sourcePackageNumber === line.sourcePackageNumber &&
            entry.sourceOrderItemIndex === line.sourceOrderItemIndex
        );
        target.receivedQuantity += line.quantity;
      }
      const timestamp = now();
      returnCase.receivingWarehouse = warehouse._id;
      returnCase.receivingWarehouseSnapshot = {
        warehouseId: warehouse._id,
        warehouseName: warehouse.name,
        warehouseCode: warehouse.code,
      };
      returnCase.receipts.push({
        requestKey,
        requestFingerprint: fingerprint,
        receivingWarehouse: warehouse._id,
        receivingWarehouseSnapshot: returnCase.receivingWarehouseSnapshot,
        physicalReceiptConfirmed: true,
        receiptClosed: input.receiptClosed === true,
        lines: normalizedLines,
        notes: (input.notes || "").trim().slice(0, 2000),
        evidenceReferences,
        recordedBy: actor,
        receivedAt: timestamp,
      });
      const fromStatus = returnCase.status;
      returnCase.status = returnCase.inspections.length
        ? "inspection_pending"
        : "received";
      if (input.receiptClosed === true) {
        returnCase.receiptClosedAt = timestamp;
        returnCase.receiptClosedBy = actor;
        for (const line of returnCase.lines) {
          line.missingQuantity =
            line.authorizedReturnQuantity - line.receivedQuantity;
        }
        if (
          returnCase.inspections.length &&
          returnCase.lines.every(
            (line) =>
              line.receivedQuantity ===
              line.sellableQuantity +
                line.damagedQuantity +
                line.mismatchedQuantity
          )
        ) {
          returnCase.status = "inspection_completed";
        }
      }
      returnCase.auditHistory.push(
        makeAuditEntry({
          action: "receipt_recorded",
          fromStatus,
          toStatus: returnCase.status,
          reason: input.notes?.trim() || "Physical warehouse receipt confirmed.",
          evidenceReferences,
          actor,
          occurredAt: timestamp,
        })
      );
      return toPublicCase(await repository.saveCase(returnCase, session));
    });

  const recordInspection = async (caseId, input, adminId) =>
    transactionRunner(async (session) => {
      const actor = parseObjectId(adminId, "administrator ID");
      const returnCase = await getCaseOrThrow(caseId, session);
      const requestKey = validateRequestKey(input.requestKey);
      const notes = validateText(input.notes, "Inspection notes", 2000);
      const evidenceReferences = normalizeEvidenceReferences(
        input.evidenceReferences
      );
      const lines = Array.isArray(input.lines) ? input.lines : null;
      const fingerprint = requestFingerprint({
        physicalInspectionConfirmed: input.physicalInspectionConfirmed === true,
        lines,
        notes,
        evidenceReferences,
      });
      const priorRequest = returnCase.inspections.find(
        (entry) => entry.requestKey === requestKey
      );
      if (priorRequest) {
        if (priorRequest.requestFingerprint !== fingerprint) {
          throw new ReturnOperationError(
            "The idempotency key was already used for a different inspection.",
            "RETURN_REQUEST_KEY_CONFLICT",
            409
          );
        }
        return toPublicCase(returnCase);
      }
      if (
        !["received", "inspection_pending"].includes(returnCase.status) ||
        !returnCase.receivingWarehouse ||
        !returnCase.receipts.length
      ) {
        throw new ReturnOperationError(
          "A recorded physical receipt is required before inspection.",
          "RETURN_INSPECTION_NOT_ALLOWED",
          409
        );
      }
      if (input.physicalInspectionConfirmed !== true) {
        throw new ReturnOperationError(
          "Explicit physical inspection confirmation is required.",
          "RETURN_INSPECTION_NOT_CONFIRMED"
        );
      }
      if (!lines || lines.some((line) => !line || typeof line !== "object")) {
        throw new ReturnOperationError(
          "Inspection item lines are required.",
          "RETURN_INSPECTION_LINES_INVALID"
        );
      }
      const seen = new Set();
      const normalizedLines = lines.map((inputLine) => {
        const line = returnCase.lines.find(
          (entry) =>
            entry.sourcePackageNumber === inputLine.sourcePackageNumber &&
            entry.sourceOrderItemIndex === inputLine.sourceOrderItemIndex
        );
        if (!line) {
          throw new ReturnOperationError(
            "An inspection line does not match an authorized package item.",
            "RETURN_SOURCE_LINE_NOT_FOUND",
            409
          );
        }
        const key = caseLineKey(line);
        if (seen.has(key)) {
          throw new ReturnOperationError(
            "A package item can only appear once per inspection.",
            "RETURN_LINE_DUPLICATE"
          );
        }
        seen.add(key);
        const categories = {
          sellableQuantity: inputLine.sellableQuantity,
          damagedQuantity: inputLine.damagedQuantity,
          mismatchedQuantity: inputLine.mismatchedQuantity,
        };
        const inspectedQuantity =
          categories.sellableQuantity +
          categories.damagedQuantity +
          categories.mismatchedQuantity;
        const alreadyInspected =
          line.sellableQuantity +
          line.damagedQuantity +
          line.mismatchedQuantity;
        const uninspectedQuantity =
          line.receivedQuantity - alreadyInspected;
        validateReturnInspectionQuantities({
          physicalReceiptConfirmed: true,
          authorizedQuantity: uninspectedQuantity,
          receivedQuantity: inspectedQuantity,
          ...categories,
        });
        if (
          !Number.isSafeInteger(inputLine.inspectedQuantity) ||
          inputLine.inspectedQuantity !== inspectedQuantity
        ) {
          throw new ReturnOperationError(
            "Inspection quantity must equal the sellable, damaged, and mismatched quantities.",
            "RETURN_INSPECTION_QUANTITY_MISMATCH"
          );
        }
        return {
          sourcePackageNumber: line.sourcePackageNumber,
          sourceOrderItemIndex: line.sourceOrderItemIndex,
          inspectedQuantity,
          ...categories,
        };
      });
      if (!normalizedLines.length) {
        if (
          !returnCase.receiptClosedAt ||
          returnCase.lines.some(
            (line) =>
              line.receivedQuantity >
              line.sellableQuantity +
                line.damagedQuantity +
                line.mismatchedQuantity
          )
        ) {
          throw new ReturnOperationError(
            "At least one received item must be inspected.",
            "RETURN_INSPECTION_LINES_REQUIRED"
          );
        }
      }

      for (const inspectedLine of normalizedLines) {
        const line = returnCase.lines.find(
          (entry) =>
            entry.sourcePackageNumber === inspectedLine.sourcePackageNumber &&
            entry.sourceOrderItemIndex === inspectedLine.sourceOrderItemIndex
        );
        line.sellableQuantity += inspectedLine.sellableQuantity;
        line.damagedQuantity += inspectedLine.damagedQuantity;
        line.mismatchedQuantity += inspectedLine.mismatchedQuantity;
      }
      const timestamp = now();
      returnCase.inspections.push({
        requestKey,
        requestFingerprint: fingerprint,
        physicalInspectionConfirmed: true,
        lines: normalizedLines,
        notes,
        evidenceReferences,
        inspectedBy: actor,
        inspectedAt: timestamp,
      });
      const fromStatus = returnCase.status;
      const isComplete =
        Boolean(returnCase.receiptClosedAt) &&
        returnCase.lines.every(
          (line) =>
            line.receivedQuantity ===
            line.sellableQuantity +
              line.damagedQuantity +
              line.mismatchedQuantity
        );
      returnCase.status = isComplete
        ? "inspection_completed"
        : "inspection_pending";
      returnCase.auditHistory.push(
        makeAuditEntry({
          action: "inspection_recorded",
          fromStatus,
          toStatus: returnCase.status,
          reason: notes,
          evidenceReferences,
          actor,
          occurredAt: timestamp,
        })
      );
      return toPublicCase(await repository.saveCase(returnCase, session));
    });

  const recordExpense = async (caseId, input, adminId) =>
    transactionRunner(async (session) => {
      const actor = parseObjectId(adminId, "administrator ID");
      const returnCase = await getCaseOrThrow(caseId, session);
      if (returnCase.status === "completed") {
        throw new ReturnOperationError(
          "Completed return cases cannot be changed.",
          "RETURN_CASE_COMPLETED",
          409
        );
      }
      const requestKey = validateRequestKey(input.requestKey);
      const expenseType = input.expenseType;
      if (!["forward", "rto"].includes(expenseType)) {
        throw new ReturnOperationError(
          "Expense type must be forward or RTO.",
          "RETURN_EXPENSE_TYPE_INVALID"
        );
      }
      if (
        !Number.isSafeInteger(input.amountMinor) ||
        input.amountMinor < 0 ||
        typeof input.currency !== "string" ||
        !/^[A-Za-z]{3}$/.test(input.currency)
      ) {
        throw new ReturnOperationError(
          "Enter an actual non-negative expense in minor units and a valid ISO currency code.",
          "RETURN_EXPENSE_INVALID"
        );
      }
      const description = validateText(input.description, "Expense description", 300);
      const evidenceReferences = normalizeEvidenceReferences(
        input.evidenceReferences,
        { required: true }
      );
      const fingerprint = requestFingerprint({
        expenseType,
        amountMinor: input.amountMinor,
        currency: input.currency.toUpperCase(),
        description,
        evidenceReferences,
      });
      const expenses =
        expenseType === "forward"
          ? returnCase.forwardExpenseEvidence
            ? [returnCase.forwardExpenseEvidence]
            : []
          : returnCase.rtoExpenseEvidence;
      const duplicateRequest = expenses.find(
        (expense) => expense.requestKey === requestKey
      );
      if (duplicateRequest) {
        if (duplicateRequest.requestFingerprint !== fingerprint) {
          throw new ReturnOperationError(
            "The idempotency key was already used for a different expense.",
            "RETURN_REQUEST_KEY_CONFLICT",
            409
          );
        }
        return toPublicCase(returnCase);
      }
      if (
        expenses.some((expense) =>
          expense.evidenceReferences.some((existing) =>
            evidenceReferences.some(
              (proposed) => proposed.reference === existing.reference
            )
          )
        )
      ) {
        throw new ReturnOperationError(
          "This expense evidence reference has already been recorded.",
          "RETURN_EXPENSE_EVIDENCE_DUPLICATE",
          409
        );
      }
      if (expenseType === "forward" && returnCase.forwardExpenseEvidence) {
        throw new ReturnOperationError(
          "Forward expense evidence is already recorded for this return case.",
          "RETURN_EXPENSE_ALREADY_RECORDED",
          409
        );
      }
      if (expenseType === "forward") {
        const shipment = await repository.getShipment(
          returnCase.sourceShipment,
          session
        );
        const actualCost = shipment?.actualCourierCost;
        const actualMinorCandidate = actualCost?.amount * 100;
        const actualAmountMinor = Number.isSafeInteger(actualMinorCandidate)
          ? actualMinorCandidate
          : null;
        if (
          !actualCost ||
          actualCost.currency !== input.currency.toUpperCase() ||
          actualAmountMinor !== input.amountMinor
        ) {
          throw new ReturnOperationError(
            "Forward expense must match the saved actual courier cost for the source shipment.",
            "RETURN_FORWARD_EXPENSE_UNVERIFIED",
            409
          );
        }
      }
      const timestamp = now();
      const evidence = {
        requestKey,
        requestFingerprint: fingerprint,
        amountMinor: input.amountMinor,
        currency: input.currency.toUpperCase(),
        description,
        evidenceReferences,
        recordedBy: actor,
        recordedAt: timestamp,
        verifiedBy: actor,
        verifiedAt: timestamp,
      };
      if (expenseType === "forward") {
        returnCase.forwardExpenseEvidence = evidence;
      } else {
        returnCase.rtoExpenseEvidence.push(evidence);
      }
      returnCase.auditHistory.push(
        makeAuditEntry({
          action: "expense_recorded",
          reason: `${expenseType} expense verified: ${description}`,
          evidenceReferences,
          actor,
          occurredAt: timestamp,
        })
      );
      return toPublicCase(await repository.saveCase(returnCase, session));
    });

  const recordNonSellableDisposition = async (caseId, input, adminId) =>
    transactionRunner(async (session) => {
      const actor = parseObjectId(adminId, "administrator ID");
      const returnCase = await getCaseOrThrow(caseId, session);
      const reason = validateText(input.reason, "Disposition reason");
      const status = input.status;
      if (!["quarantined", "disposed"].includes(status)) {
        throw new ReturnOperationError(
          "Non-sellable items must be quarantined or explicitly disposed.",
          "RETURN_DISPOSITION_INVALID"
        );
      }
      const totals = calculateLineDisposition(returnCase.lines);
      if (totals.nonSellable === 0 || !totals.inspectionComplete) {
        throw new ReturnOperationError(
          "Completed inspection with damaged or mismatched items is required.",
          "RETURN_DISPOSITION_NOT_REQUIRED",
          409
        );
      }
      if (
        returnCase.status === "completed" ||
        returnCase.nonSellableDisposition?.status !== "pending"
      ) {
        throw new ReturnOperationError(
          "Non-sellable disposition has already been resolved.",
          "RETURN_DISPOSITION_ALREADY_RECORDED",
          409
        );
      }
      returnCase.nonSellableDisposition = {
        status,
        reason,
        recordedBy: actor,
        recordedAt: now(),
      };
      returnCase.auditHistory.push(
        makeAuditEntry({
          action: "non_sellable_disposition",
          reason,
          actor,
          occurredAt: now(),
        })
      );
      return toPublicCase(await repository.saveCase(returnCase, session));
    });

  const restoreSellableInventory = async (caseId, input, adminId) => {
    if (!inventoryMutationEnabled()) {
      throw createReturnInventoryDisabledError();
    }
    return transactionRunner(async (session) => {
      if (!inventoryMutationEnabled()) {
        throw createReturnInventoryDisabledError();
      }
      const actor = parseObjectId(adminId, "administrator ID");
      const approvalReason = validateText(
        input.approvalReason,
        "Inventory restoration approval reason"
      );
      if (input.confirmInventoryRestoration !== true) {
        throw new ReturnOperationError(
          "Explicit administrator confirmation is required before inventory restoration.",
          "RETURN_INVENTORY_APPROVAL_REQUIRED"
        );
      }
      const returnCase = await getCaseOrThrow(caseId, session);
      if (
        returnCase.status !== "inventory_adjustment_pending" ||
        !returnCase.receiptClosedAt ||
        !returnCase.inspections.length ||
        !returnCase.receivingWarehouse ||
        !calculateLineDisposition(returnCase.lines).inspectionComplete
      ) {
        throw new ReturnOperationError(
          "Closed physical receipt and completed inspection are required before inventory restoration.",
          "RETURN_INVENTORY_NOT_READY",
          409
        );
      }
      const order = await repository.getOrder(returnCase.order, session);
      if (
        !order ||
        order.orderStatus === "cancelled" ||
        order.inventoryStatus !== "deducted"
      ) {
        throw new ReturnOperationError(
          "Order cancellation restoration conflicts with this return. Review the order inventory ledger before proceeding.",
          "RETURN_ORDER_RESTORATION_CONFLICT",
          409
        );
      }
      const warehouse = await repository.getWarehouse(
        returnCase.receivingWarehouse,
        session
      );
      if (!warehouse || warehouse.isActive !== true) {
        throw new ReturnOperationError(
          "The receiving warehouse is not active.",
          "RETURN_WAREHOUSE_INVALID",
          409
        );
      }

      const restoredAdjustments = [];
      for (const line of returnCase.lines) {
        if (line.sellableQuantity < 1 || line.inventoryAdjustment) continue;
        const lineKey = caseLineKey(line);
        const existingAdjustment = await repository.findAdjustment(
          returnCase._id,
          lineKey,
          session
        );
        if (existingAdjustment) {
          if (
            idString(existingAdjustment.sourceReturnCase) !==
              idString(returnCase._id) ||
            existingAdjustment.sourceReturnLineKey !== lineKey ||
            idString(existingAdjustment.product) !== idString(line.product) ||
            idString(existingAdjustment.variantId) !== idString(line.variantId) ||
            idString(existingAdjustment.warehouse) !== idString(warehouse._id) ||
            existingAdjustment.adjustmentType !==
              "warehouse_return_restoration" ||
            existingAdjustment.newQuantity -
              existingAdjustment.previousQuantity !==
              line.sellableQuantity
          ) {
            throw new ReturnOperationError(
              "An existing inventory ledger entry conflicts with this return line. Manual reconciliation is required.",
              "RETURN_INVENTORY_LEDGER_CONFLICT",
              409
            );
          }
          line.inventoryAdjustment = existingAdjustment._id;
          if (!returnCase.inventoryAdjustments.some(
            (id) => idString(id) === idString(existingAdjustment._id)
          )) {
            returnCase.inventoryAdjustments.push(existingAdjustment._id);
          }
          continue;
        }
        const product = await repository.getProduct(line.product, session);
        if (!product) {
          throw new ReturnOperationError(
            "The original product no longer exists; no stock was restored.",
            "RETURN_PRODUCT_MISSING",
            409
          );
        }
        const adjustment = await inventoryOperations.restoreReturnInventory({
          productId: line.product,
          variantId: line.variantId,
          warehouseId: warehouse._id,
          quantity: line.sellableQuantity,
          returnCaseId: returnCase._id,
          returnLineKey: lineKey,
          orderId: returnCase.order,
          adminUser: actor,
          reason: approvalReason,
          session,
        });
        line.inventoryAdjustment = adjustment._id;
        line.inventoryRestorationKey = lineKey;
        returnCase.inventoryAdjustments.push(adjustment._id);
        restoredAdjustments.push(adjustment);
      }
      const totals = calculateLineDisposition(returnCase.lines);
      const remainingSellable = returnCase.lines.some(
        (line) => line.sellableQuantity > 0 && !line.inventoryAdjustment
      );
      const remainingNonSellable =
        totals.nonSellable > 0 &&
        !["quarantined", "disposed"].includes(
          returnCase.nonSellableDisposition?.status
        );
      if (!remainingSellable && !remainingNonSellable) {
        returnCase.status = "refund_review";
      }
      returnCase.auditHistory.push(
        makeAuditEntry({
          action: "inventory_restored",
          reason: approvalReason,
          actor,
          occurredAt: now(),
        })
      );
      const saved = await repository.saveCase(returnCase, session);
      return {
        returnCase: toPublicCase(saved),
        inventoryAdjustments: restoredAdjustments,
        restoredQuantity: restoredAdjustments.reduce(
          (sum, adjustment) =>
            sum + adjustment.newQuantity - adjustment.previousQuantity,
          0
        ),
      };
    });
  };

  const resolveRefundReview = async (caseId, input, adminId) =>
    transactionRunner(async (session) => {
      const actor = parseObjectId(adminId, "administrator ID");
      const returnCase = await getCaseOrThrow(caseId, session);
      if (returnCase.status !== "refund_review") {
        throw new ReturnOperationError(
          "Refund review is not ready for this return case.",
          "RETURN_REFUND_REVIEW_NOT_READY",
          409
        );
      }
      if (returnCase.refundReview?.outcome !== "not_reviewed") {
        throw new ReturnOperationError(
          "Refund review has already been resolved for this return case.",
          "RETURN_REFUND_REVIEW_ALREADY_RESOLVED",
          409
        );
      }
      const reason = validateText(input.reason, "Refund review reason");
      if (typeof repository.serializeOrderReturnAuthorization === "function") {
        await repository.serializeOrderReturnAuthorization(
          returnCase.order,
          session
        );
      }
      const outcome = input.outcome;
      let refundIds = [];
      if (outcome === "no_refund") {
        refundIds = [];
      } else if (outcome === "refunds_processed") {
        if (
          !Array.isArray(input.refundIds) ||
          input.refundIds.length === 0 ||
          input.refundIds.length > 20
        ) {
          throw new ReturnOperationError(
            "Select at least one processed refund record.",
            "RETURN_REFUND_REFERENCE_REQUIRED"
          );
        }
        refundIds = input.refundIds.map((id) =>
          parseObjectId(id, "refund record ID")
        );
        const refunds = await repository.findRefunds(
          returnCase.order,
          refundIds,
          session
        );
        if (
          refunds.length !== refundIds.length ||
          refunds.some((refund) => refund.status !== "processed")
        ) {
          throw new ReturnOperationError(
            "Only verified processed refunds for this order can resolve return refund review.",
            "RETURN_REFUND_REFERENCE_INVALID",
            409
          );
        }
        if (typeof repository.findCaseByRefundId === "function") {
          for (const refundId of refundIds) {
            const existingCase = await repository.findCaseByRefundId(
              refundId,
              returnCase._id,
              session
            );
            if (existingCase) {
              throw new ReturnOperationError(
                "A processed refund can be associated with only one return case.",
                "RETURN_REFUND_ALREADY_ASSOCIATED",
                409
              );
            }
          }
        }
      } else {
        throw new ReturnOperationError(
          "Refund outcome must be no_refund or refunds_processed.",
          "RETURN_REFUND_OUTCOME_INVALID"
        );
      }
      returnCase.refundReview = {
        outcome,
        reason,
        refunds: refundIds,
        reviewedBy: actor,
        reviewedAt: now(),
      };
      returnCase.auditHistory.push(
        makeAuditEntry({
          action: "refund_reviewed",
          reason,
          actor,
          occurredAt: now(),
        })
      );
      return toPublicCase(await repository.saveCase(returnCase, session));
    });

  const completeCase = async (caseId, reason, adminId) =>
    transactionRunner(async (session) => {
      const actor = parseObjectId(adminId, "administrator ID");
      const returnCase = await getCaseOrThrow(caseId, session);
      if (returnCase.status !== "refund_review" || !isReturnCaseComplete(returnCase)) {
        throw new ReturnOperationError(
          "Return completion requires closed receipt, complete inspection, resolved inventory disposition, and a refund or approved no-refund review.",
          "RETURN_COMPLETION_BLOCKED",
          409
        );
      }
      const completionReason = validateText(reason, "Completion reason");
      returnCase.status = "completed";
      returnCase.auditHistory.push(
        makeAuditEntry({
          action: "case_completed",
          fromStatus: "refund_review",
          toStatus: "completed",
          reason: completionReason,
          actor,
          occurredAt: now(),
        })
      );
      return toPublicCase(await repository.saveCase(returnCase, session));
    });

  const listCases = async (query = {}) => {
    const page = Number(query.page ?? 1);
    const limit = Number(query.limit ?? 20);
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > PAGE_LIMIT_MAX
    ) {
      throw new ReturnOperationError(
        `Page must be positive and limit must be from 1 to ${PAGE_LIMIT_MAX}.`,
        "RETURN_PAGINATION_INVALID"
      );
    }
    const result = await repository.listCases({
      filter: buildCaseListFilter(query),
      page,
      limit,
    });
    const counts = Object.fromEntries(
      RETURN_STATUSES.map((status) => [status, result.counts[status] || 0])
    );
    const inventoryRestorationEnabled = inventoryMutationEnabled();
    return {
      cases: result.cases.map(toPublicCase),
      pagination: {
        page,
        limit,
        total: result.total,
        totalPages: Math.ceil(result.total / limit),
      },
      counts: {
        returnInTransit: counts.return_in_transit,
        awaitingReceipt: ["rto_initiated", "return_in_transit"].reduce(
          (sum, status) => sum + counts[status],
          0
        ),
        awaitingInspection:
          counts.received + counts.inspection_pending,
        inventoryAdjustmentPending: counts.inventory_adjustment_pending,
        refundReview: counts.refund_review,
        completed: counts.completed,
        byStatus: counts,
      },
      inventoryRestorationEnabled,
      inventoryRestorationDisabledReason: inventoryRestorationEnabled
        ? null
        : RETURN_INVENTORY_DISABLED_REASON,
    };
  };

  const listCasesForOrder = async (orderId) => {
    const parsedOrderId = parseObjectId(orderId, "order ID");
    const cases = await repository.listCasesByOrder(parsedOrderId);
    const inventoryRestorationEnabled = inventoryMutationEnabled();
    return {
      cases: cases.map(toPublicCase),
      inventoryRestorationEnabled,
      inventoryRestorationDisabledReason: inventoryRestorationEnabled
        ? null
        : RETURN_INVENTORY_DISABLED_REASON,
    };
  };

  const getCase = async (caseId) =>
    toPublicCase(await getCaseOrThrow(caseId));

  return {
    completeCase,
    authorizeAdditionalQuantities,
    createCase,
    getCase,
    listCases,
    listCasesForOrder,
    recordExpense,
    recordInspection,
    recordNonSellableDisposition,
    recordReceipt,
    resolveRefundReview,
    restoreSellableInventory,
    transitionCase,
  };
};

module.exports = {
  PAGE_LIMIT_MAX,
  RETURN_STATUSES,
  ReturnOperationError,
  buildCaseListFilter,
  calculateLineDisposition,
  createDefaultRepository,
  createReturnCaseService,
  isReturnCaseComplete,
  sourcePackageLines,
};
