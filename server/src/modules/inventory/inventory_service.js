const mongoose = require("mongoose");
const Product = require("../products/products_model");
const Warehouse = require("../warehouses/warehouse_model");
const Inventory = require("./inventory_model");
const InventoryAdjustment = require("./inventory_adjustment_model");
const Order = require("../orders/order_model");
const WarehouseReturnCase = require("../returns/warehouse_return_case_model");
const {
  createReturnInventoryDisabledError,
  isReturnInventoryRestorationEnabled,
} = require("../returns/return_inventory_feature_flag");

const MAX_QUANTITY = 1_000_000;

const getInventoryAvailableQuantity = (inventory) =>
  Math.max(0, inventory.quantity - (inventory.reservedQuantity ?? 0));

const createInventoryError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const parseObjectId = (value, label) => {
  const normalizedValue =
    value instanceof mongoose.Types.ObjectId
      ? String(value)
      : value;
  if (
    typeof normalizedValue !== "string" ||
    !/^[a-f\d]{24}$/i.test(normalizedValue)
  ) {
    throw createInventoryError(`Invalid ${label}.`);
  }
  return new mongoose.Types.ObjectId(normalizedValue);
};

const validateQuantity = (value, label = "quantity") => {
  if (
    !Number.isInteger(value) ||
    value < 0 ||
    value > MAX_QUANTITY
  ) {
    throw createInventoryError(
      `${label} must be a whole number between 0 and ${MAX_QUANTITY}.`
    );
  }
  return value;
};

const parseAssignments = (value) => {
  let assignments = value;
  if (typeof assignments === "string") {
    try {
      assignments = JSON.parse(assignments);
    } catch {
      throw createInventoryError("Invalid warehouse inventory data.");
    }
  }
  if (!Array.isArray(assignments) || assignments.length > 5000) {
    throw createInventoryError("Warehouse inventory must be an array.");
  }

  const normalized = assignments.map((assignment) => {
    if (!assignment || typeof assignment !== "object") {
      throw createInventoryError("Invalid warehouse inventory assignment.");
    }
    if (
      typeof assignment.quantity === "boolean" ||
      (typeof assignment.quantity === "string" &&
        assignment.quantity.trim() === "")
    ) {
      throw createInventoryError("Inventory quantity must be a whole number.");
    }
    const variantAttributes =
      assignment.variantAttributes &&
      typeof assignment.variantAttributes === "object" &&
      !Array.isArray(assignment.variantAttributes)
        ? Object.fromEntries(
            Object.entries(assignment.variantAttributes).map(
              ([name, value]) => [String(name), String(value)]
            )
          )
        : null;
    return {
      warehouseId: parseObjectId(assignment.warehouseId, "warehouse ID"),
      variantId: assignment.variantId
        ? parseObjectId(assignment.variantId, "variant ID")
        : null,
      variantAttributes,
      quantity: validateQuantity(Number(assignment.quantity)),
    };
  });
  const keys = normalized.map(
    ({ warehouseId, variantId, variantAttributes }) =>
      `${warehouseId}:${variantId ?? (variantAttributes
        ? JSON.stringify(Object.entries(variantAttributes).sort())
        : "base")}`
  );
  if (new Set(keys).size !== keys.length) {
    throw createInventoryError(
      "A warehouse can only be assigned once per product or variant."
    );
  }
  return normalized;
};

const getVariantForAssignment = (product, variantId) => {
  if (product.hasVariants) {
    const variant = variantId ? product.variants.id(variantId) : null;
    if (!variant) {
      throw createInventoryError(
        "Each warehouse assignment must identify a valid product variant."
      );
    }
    return variant;
  }

  if (variantId) {
    throw createInventoryError(
      "This product does not have variants."
    );
  }
  return null;
};

const inventoryKey = (warehouseId, variantId) =>
  `${warehouseId}:${variantId ?? "base"}`;

const createAdjustment = async ({
  product,
  variant,
  warehouse,
  previousQuantity,
  newQuantity,
  adjustmentType,
  reason = "",
  order = null,
  adminUser = null,
  sourceReturnCase = null,
  sourceReturnLineKey = null,
  adjustmentModel = InventoryAdjustment,
  session,
}) => {
  if (previousQuantity === newQuantity) {
    return null;
  }

  const [adjustment] = await adjustmentModel.create(
    [
      {
        product: product._id,
        productTitle: product.title,
        productSku: product.sku,
        variantId: variant?._id ?? null,
        variantSku: variant?.sku ?? "",
        variantAttributes: variant?.attributes ?? {},
        warehouse: warehouse._id,
        warehouseName: warehouse.name,
        warehouseCode: warehouse.code,
        previousQuantity,
        newQuantity,
        adjustmentType,
        reason,
        order,
        adminUser,
        sourceReturnCase,
        sourceReturnLineKey,
      },
    ],
    { session }
  );
  return adjustment;
};

const refreshProductStockSummary = async (productId, session) => {
  const product = await Product.findById(productId).session(session);
  if (!product) {
    throw createInventoryError("Product not found.", 404);
  }
  if (product.inventoryMode !== "warehouse") {
    return product;
  }

  const totals = await Inventory.aggregate([
    {
      $match: {
        product: product._id,
        isActive: true,
      },
    },
    {
      $lookup: {
        from: Warehouse.collection.name,
        localField: "warehouse",
        foreignField: "_id",
        as: "warehouseRecord",
      },
    },
    { $unwind: "$warehouseRecord" },
    { $match: { "warehouseRecord.isActive": true } },
    {
      $group: {
        _id: "$variantId",
        quantity: {
          $sum: {
            $max: [
              0,
              {
                $subtract: [
                  "$quantity",
                  { $ifNull: ["$reservedQuantity", 0] },
                ],
              },
            ],
          },
        },
      },
    },
  ])
    .session(session)
    .exec();
  const quantities = new Map(
    totals.map((entry) => [
      entry._id ? String(entry._id) : "base",
      entry.quantity,
    ])
  );

  if (product.hasVariants) {
    let total = 0;
    for (const variant of product.variants) {
      const quantity = quantities.get(String(variant._id)) ?? 0;
      variant.stock = quantity;
      total += quantity;
    }
    product.stock = total;
  } else {
    product.stock = quantities.get("base") ?? 0;
  }

  await product.save({ session });
  return product;
};

const getProductInventory = async (productId) => {
  const rows = await Inventory.find({
    product: productId,
    isActive: true,
  })
    .populate(
      "warehouse",
      "name code contactPerson phone email addressLine1 addressLine2 city state postalCode country isActive"
    )
    .sort({ warehouse: 1, variantId: 1 })
    .lean();
  return rows.map((row) => ({
    ...row,
    reservedQuantity: row.reservedQuantity ?? 0,
    availableQuantity: getInventoryAvailableQuantity(row),
  }));
};

const getAvailableStock = async (
  productId,
  variantId = null,
  session = null
) => {
  const productObjectId = new mongoose.Types.ObjectId(String(productId));
  const variantObjectId = variantId
    ? new mongoose.Types.ObjectId(String(variantId))
    : null;
  const aggregate = Inventory.aggregate([
    {
      $match: {
        product: productObjectId,
        variantId: variantObjectId,
        isActive: true,
      },
    },
    {
      $lookup: {
        from: Warehouse.collection.name,
        localField: "warehouse",
        foreignField: "_id",
        as: "warehouseRecord",
      },
    },
    { $unwind: "$warehouseRecord" },
    { $match: { "warehouseRecord.isActive": true } },
    {
      $group: {
        _id: null,
        quantity: {
          $sum: {
            $max: [
              0,
              {
                $subtract: [
                  "$quantity",
                  { $ifNull: ["$reservedQuantity", 0] },
                ],
              },
            ],
          },
        },
      },
    },
  ]);
  if (session) {
    aggregate.session(session);
  }
  const [result] = await aggregate.exec();
  return result?.quantity ?? 0;
};

const syncProductAssignments = async ({
  product,
  assignments: rawAssignments,
  adminUser,
  session,
}) => {
  if (product.inventoryMode !== "warehouse") {
    throw createInventoryError(
      "Enable warehouse inventory before assigning stock."
    );
  }
  if (!product.trackInventory || product.allowBackorder) {
    throw createInventoryError(
      "Warehouse-managed products must track stock and cannot allow backorders."
    );
  }

  const parsedAssignments = parseAssignments(rawAssignments);
  const assignments = parsedAssignments.map((assignment) => {
    let variant = null;
    if (product.hasVariants) {
      if (assignment.variantId) {
        variant = getVariantForAssignment(
          product,
          assignment.variantId
        );
        if (
          assignment.variantAttributes &&
          Object.entries(assignment.variantAttributes).some(
            ([name, value]) =>
              String(variant.attributes.get(name) ?? "") !== value
          )
        ) {
          throw createInventoryError(
            "Warehouse assignment variant details do not match the product."
          );
        }
      } else if (assignment.variantAttributes) {
        const attributeEntries = Object.entries(
          assignment.variantAttributes
        );
        variant = product.variants.find((candidate) => {
          const attributes = Object.fromEntries(candidate.attributes);
          return (
            Object.keys(attributes).length === attributeEntries.length &&
            attributeEntries.every(
              ([name, value]) => attributes[name] === value
            )
          );
        });
        if (!variant) {
          throw createInventoryError(
            "Warehouse assignment does not match a valid product variant."
          );
        }
      } else {
        throw createInventoryError(
          "Each warehouse assignment must identify a valid product variant."
        );
      }
    } else if (assignment.variantId || assignment.variantAttributes) {
      throw createInventoryError("This product does not have variants.");
    }

    return {
      ...assignment,
      variantId: variant?._id ?? null,
    };
  });
  const resolvedKeys = assignments.map((assignment) =>
    inventoryKey(assignment.warehouseId, assignment.variantId)
  );
  if (new Set(resolvedKeys).size !== resolvedKeys.length) {
    throw createInventoryError(
      "A warehouse can only be assigned once per product or variant."
    );
  }
  const warehouseIds = [...new Set(assignments.map((entry) => String(entry.warehouseId)))];
  const warehouses = warehouseIds.length
    ? await Warehouse.find({ _id: { $in: warehouseIds } }).session(session)
    : [];
  const warehousesById = new Map(
    warehouses.map((warehouse) => [String(warehouse._id), warehouse])
  );
  for (const assignment of assignments) {
    if (!warehousesById.has(String(assignment.warehouseId))) {
      throw createInventoryError("Warehouse not found.", 404);
    }
    getVariantForAssignment(product, assignment.variantId);
  }

  const existing = await Inventory.find({ product: product._id }).session(session);
  const existingByKey = new Map(
    existing.map((entry) => [
      inventoryKey(entry.warehouse, entry.variantId),
      entry,
    ])
  );
  const submittedKeys = new Set();

  for (const assignment of assignments) {
    const key = inventoryKey(
      assignment.warehouseId,
      assignment.variantId
    );
    submittedKeys.add(key);
    const warehouse = warehousesById.get(String(assignment.warehouseId)) ??
      await Warehouse.findById(assignment.warehouseId).session(session);
    if (!warehouse) {
      throw createInventoryError("Warehouse not found.", 404);
    }
    const current = existingByKey.get(key);
    const previousQuantity = current?.quantity ?? 0;
    const reservedQuantity = current?.reservedQuantity ?? 0;
    if (assignment.quantity < reservedQuantity) {
      throw createInventoryError(
        `Warehouse stock cannot be reduced below the ${reservedQuantity} reserved units.`,
        409
      );
    }

    if (
      !warehouse.isActive &&
      assignment.quantity > previousQuantity
    ) {
      throw createInventoryError(
        `Inactive warehouse ${warehouse.name} cannot receive additional stock.`
      );
    }

    let inventory = current;
    if (!inventory) {
      if (assignment.quantity === 0) {
        continue;
      }
      [inventory] = await Inventory.create(
        [
          {
            product: product._id,
            variantId: assignment.variantId,
            warehouse: assignment.warehouseId,
            quantity: assignment.quantity,
            updatedBy: adminUser,
          },
        ],
        { session }
      );
    } else {
      inventory.quantity = assignment.quantity;
      inventory.isActive = true;
      inventory.updatedBy = adminUser;
      await inventory.save({ session });
    }

    if (previousQuantity !== assignment.quantity) {
      const variant = getVariantForAssignment(
        product,
        assignment.variantId
      );
      await createAdjustment({
        product,
        variant,
        warehouse,
        previousQuantity,
        newQuantity: assignment.quantity,
        adjustmentType: "product_assignment",
        reason: "Updated from product editor",
        adminUser,
        session,
      });
    }
  }

  for (const [key, inventory] of existingByKey) {
    if (submittedKeys.has(key) || !inventory.isActive) {
      continue;
    }
    if (inventory.quantity > 0) {
      throw createInventoryError(
        "Set an assignment to zero stock before removing it."
      );
    }
    inventory.isActive = false;
    inventory.updatedBy = adminUser;
    await inventory.save({ session });
  }

  return refreshProductStockSummary(product._id, session);
};

const adjustInventory = async ({
  productId,
  variantId,
  warehouseId,
  delta,
  reason,
  adminUser,
  session,
}) => {
  const product = await Product.findById(productId).session(session);
  if (!product) {
    throw createInventoryError("Product not found.", 404);
  }
  if (product.inventoryMode !== "warehouse") {
    throw createInventoryError(
      "Assign this product to warehouse inventory before adjusting stock."
    );
  }
  if (!product.trackInventory || product.allowBackorder) {
    throw createInventoryError(
      "Warehouse-managed products must track stock and cannot allow backorders."
    );
  }
  const variant = getVariantForAssignment(product, variantId);
  if (!Number.isInteger(delta) || delta === 0) {
    throw createInventoryError(
      "Adjustment delta must be a non-zero whole number."
    );
  }
  const warehouse = await Warehouse.findById(warehouseId).session(session);
  if (!warehouse) {
    throw createInventoryError("Warehouse not found.", 404);
  }
  if (warehouse.isActive !== true && delta > 0) {
    throw createInventoryError(
      "Inactive warehouses cannot receive additional stock."
    );
  }

  const identity = {
    product: product._id,
    variantId: variant?._id ?? null,
    warehouse: warehouse._id,
  };
  let inventory = await Inventory.findOne(identity).session(session);
  const previousQuantity = inventory?.quantity ?? 0;
  const newQuantity = validateQuantity(
    previousQuantity + delta,
    "Adjusted quantity"
  );
  if (delta === 0) {
    throw createInventoryError("Adjustment must change the stock quantity.");
  }
  if (inventory) {
    const filter = {
      _id: inventory._id,
      ...(delta < 0
        ? {
            $expr: {
              $gte: [
                {
                  $subtract: [
                    "$quantity",
                    { $ifNull: ["$reservedQuantity", 0] },
                  ],
                },
                Math.abs(delta),
              ],
            },
          }
        : { quantity: { $lte: MAX_QUANTITY - delta } }),
    };
    inventory = await Inventory.findOneAndUpdate(
      filter,
      {
        $inc: { quantity: delta },
        $set: { isActive: true, updatedBy: adminUser },
      },
      { new: true, runValidators: true, session }
    );
    if (!inventory) {
      throw createInventoryError(
        "Stock changed before this adjustment was applied. Reload and retry.",
        409
      );
    }
  } else {
    if (delta < 0) {
      throw createInventoryError("Cannot reduce stock from an unassigned warehouse.");
    }
    [inventory] = await Inventory.create(
      [
        {
          ...identity,
          quantity: delta,
          updatedBy: adminUser,
        },
      ],
      { session }
    );
  }

  await createAdjustment({
    product,
    variant,
    warehouse,
    previousQuantity,
    newQuantity,
    adjustmentType: "manual_adjustment",
    reason,
    adminUser,
    session,
  });
  await refreshProductStockSummary(product._id, session);
  return inventory;
};

const planWarehouseAllocations = (warehouseStocks, requestedQuantity) => {
  validateQuantity(requestedQuantity, "Requested quantity");
  if (requestedQuantity < 1) {
    throw createInventoryError("Requested quantity must be at least one.");
  }
  const available = warehouseStocks
    .filter((stock) => stock.warehouse?.isActive && stock.quantity > 0)
    .sort((left, right) => {
      if (left.quantity !== right.quantity) {
        return left.quantity - right.quantity;
      }
      return left.warehouse.code.localeCompare(right.warehouse.code);
    });

  const singleWarehouse = available.find(
    (stock) => stock.quantity >= requestedQuantity
  );
  if (singleWarehouse) {
    return [{ ...singleWarehouse, quantity: requestedQuantity }];
  }

  const split = [];
  let remaining = requestedQuantity;
  for (const stock of [...available].sort(
    (left, right) =>
      right.quantity - left.quantity ||
      left.warehouse.code.localeCompare(right.warehouse.code)
  )) {
    const quantity = Math.min(stock.quantity, remaining);
    split.push({ ...stock, quantity });
    remaining -= quantity;
    if (remaining === 0) {
      return split;
    }
  }

  throw createInventoryError(
    `Insufficient warehouse stock. ${requestedQuantity - remaining} of ${requestedQuantity} units are available.`,
    409
  );
};

const snapshotWarehouseAllocation = (warehouse, quantity) => ({
  warehouseId: warehouse._id,
  warehouseName: warehouse.name,
  warehouseCode: warehouse.code,
  contactPerson: warehouse.contactPerson,
  phone: warehouse.phone,
  email: warehouse.email ?? "",
  addressLine1: warehouse.addressLine1,
  addressLine2: warehouse.addressLine2 ?? "",
  city: warehouse.city,
  state: warehouse.state,
  postalCode: warehouse.postalCode,
  country: warehouse.country,
  quantity,
});

const deductWarehouseItem = async ({
  product,
  variantId,
  quantity,
  order,
  session,
}) => {
  const inventoryRows = await Inventory.find({
    product: product._id,
    variantId: variantId ?? null,
    isActive: true,
    $expr: {
      $gt: [
        {
          $subtract: [
            "$quantity",
            { $ifNull: ["$reservedQuantity", 0] },
          ],
        },
        0,
      ],
    },
  }).session(session);
  const warehouseIds = inventoryRows.map((entry) => entry.warehouse);
  const warehouses = await Warehouse.find({
    _id: { $in: warehouseIds },
    isActive: true,
  }).session(session);
  const warehousesById = new Map(
    warehouses.map((warehouse) => [String(warehouse._id), warehouse])
  );
  const stocks = inventoryRows
    .map((entry) => ({
      entry,
      quantity: getInventoryAvailableQuantity(entry),
      warehouse: warehousesById.get(String(entry.warehouse)),
    }))
    .filter((stock) => stock.warehouse);
  const allocations = planWarehouseAllocations(stocks, quantity);
  const snapshots = [];
  const variant = variantId ? product.variants.id(variantId) : null;

  for (const allocation of allocations) {
    const inventory = await Inventory.findOneAndUpdate(
      {
        _id: allocation.entry._id,
        isActive: true,
        $expr: {
          $gte: [
            {
              $max: [
                0,
                {
                  $subtract: [
                    "$quantity",
                    { $ifNull: ["$reservedQuantity", 0] },
                  ],
                },
              ],
            },
            allocation.quantity,
          ],
        },
      },
      { $inc: { quantity: -allocation.quantity } },
      { new: true, session }
    );
    if (!inventory) {
      throw createInventoryError(
        "Warehouse stock changed during order processing. Retry payment verification.",
        409
      );
    }

    snapshots.push(
      snapshotWarehouseAllocation(
        allocation.warehouse,
        allocation.quantity
      )
    );
    await createAdjustment({
      product,
      variant,
      warehouse: allocation.warehouse,
      previousQuantity: allocation.entry.quantity,
      newQuantity: allocation.entry.quantity - allocation.quantity,
      adjustmentType: "order_deduction",
      reason: "Paid order inventory deduction",
      order: order._id,
      session,
    });
  }

  return snapshots;
};

const restoreWarehouseItem = async ({
  product,
  variantId,
  allocations,
  order,
  session,
}) => {
  const variant = variantId ? product.variants.id(variantId) : null;
  if (variantId && !variant) {
    throw createInventoryError(
      `Cannot restore stock: variant for ${product.title} no longer exists.`,
      409
    );
  }

  for (const allocation of allocations) {
    const warehouse = await Warehouse.findById(
      allocation.warehouseId
    ).session(session);
    if (!warehouse) {
      throw createInventoryError(
        `Cannot restore stock: warehouse ${allocation.warehouseCode} no longer exists.`,
        409
      );
    }
    const identity = {
      product: product._id,
      variantId: variant?._id ?? null,
      warehouse: warehouse._id,
    };
    let inventory = await Inventory.findOne(identity).session(session);
    const previousQuantity = inventory?.quantity ?? 0;
    const restoredQuantity = validateQuantity(
      previousQuantity + allocation.quantity,
      "Restored quantity"
    );
    if (inventory) {
      inventory = await Inventory.findOneAndUpdate(
        {
          _id: inventory._id,
          quantity: { $lte: MAX_QUANTITY - allocation.quantity },
        },
        {
          $inc: { quantity: allocation.quantity },
          $set: { isActive: true, updatedBy: null },
        },
        { new: true, session }
      );
      if (!inventory) {
        throw createInventoryError(
          "Stock changed before order restoration completed. Retry the cancellation.",
          409
        );
      }
    } else {
      [inventory] = await Inventory.create(
        [
          {
            ...identity,
            quantity: restoredQuantity,
            isActive: true,
          },
        ],
        { session }
      );
    }
    await createAdjustment({
      product,
      variant,
      warehouse,
      previousQuantity,
      newQuantity: restoredQuantity,
      adjustmentType: "order_restoration",
      reason: "Cancelled order inventory restoration",
      order: order._id,
      session,
    });
  }
};

const createReturnInventoryRestorer = ({
  productModel = Product,
  warehouseModel = Warehouse,
  inventoryModel = Inventory,
  adjustmentModel = InventoryAdjustment,
  orderModel = Order,
  returnCaseModel = WarehouseReturnCase,
  refreshProductSummary = refreshProductStockSummary,
  featureEnabled = isReturnInventoryRestorationEnabled,
} = {}) => async ({
  productId,
  variantId,
  warehouseId,
  quantity,
  returnCaseId,
  returnLineKey,
  orderId,
  adminUser,
  reason,
  session,
}) => {
  if (!featureEnabled()) {
    throw createReturnInventoryDisabledError();
  }
  if (!session) {
    throw createInventoryError(
      "Return inventory restoration requires a MongoDB transaction."
    );
  }
  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw createInventoryError(
      "Return restoration quantity must be a positive whole number."
    );
  }
  if (
    typeof returnLineKey !== "string" ||
    !returnLineKey.trim() ||
    typeof reason !== "string" ||
    !reason.trim() ||
    !adminUser
  ) {
    throw createInventoryError(
      "Return line key, approval reason, and administrator are required."
    );
  }

  const parsedOrderId = parseObjectId(orderId, "order ID");
  const parsedReturnCaseId = parseObjectId(
    returnCaseId,
    "return case ID"
  );
  const orderQuery = orderModel.findById(parsedOrderId);
  const order = await orderQuery.session(session);
  if (
    !order ||
    order.orderStatus === "cancelled" ||
    order.inventoryStatus !== "deducted"
  ) {
    throw createInventoryError(
      "Order cancellation restoration conflicts with this return restoration.",
      409
    );
  }
  const orderLock = await orderModel.updateOne(
    {
      _id: parsedOrderId,
      orderStatus: { $ne: "cancelled" },
      inventoryStatus: "deducted",
    },
    { $inc: { __v: 1 } },
    { session, timestamps: false }
  );
  if (!orderLock.matchedCount) {
    throw createInventoryError(
      "Order inventory state changed before return restoration. Reconcile cancellation first.",
      409
    );
  }

  const returnCaseQuery = returnCaseModel.findById(parsedReturnCaseId);
  const returnCase = await returnCaseQuery.session(session);
  if (
    !returnCase ||
    String(returnCase.order) !== String(order._id) ||
    returnCase.status !== "inventory_adjustment_pending" ||
    !returnCase.receiptClosedAt ||
    !returnCase.inspections.length ||
    String(returnCase.receivingWarehouse) !== String(warehouseId)
  ) {
    throw createInventoryError(
      "The return case is not approved for inventory restoration.",
      409
    );
  }
  const returnLine = returnCase.lines.find((line) => {
    const key = [
      line.sourcePackageNumber,
      line.sourceOrderItemIndex,
      String(line.product),
      String(line.variantId ?? ""),
    ].join(":");
    return key === returnLineKey;
  });
  if (
    !returnLine ||
    String(returnLine.product) !== String(productId) ||
    String(returnLine.variantId ?? "") !== String(variantId ?? "") ||
    returnLine.sellableQuantity !== quantity ||
    returnLine.inventoryAdjustment ||
    returnCase.lines.some(
      (line) =>
        line.receivedQuantity > line.authorizedReturnQuantity ||
        line.missingQuantity !==
          line.authorizedReturnQuantity - line.receivedQuantity ||
        line.receivedQuantity !==
        line.sellableQuantity +
          line.damagedQuantity +
          line.mismatchedQuantity
    )
  ) {
    throw createInventoryError(
      "Inspected sellable return quantity does not match the approved return line.",
      409
    );
  }

  const existingAdjustmentQuery = adjustmentModel.findOne({
    sourceReturnCase: parsedReturnCaseId,
    sourceReturnLineKey: returnLineKey,
  });
  const existingAdjustment = await existingAdjustmentQuery.session(session);
  if (existingAdjustment) {
    if (
      String(existingAdjustment.sourceReturnCase) !==
        String(parsedReturnCaseId) ||
      existingAdjustment.sourceReturnLineKey !== returnLineKey ||
      String(existingAdjustment.product) !== String(productId) ||
      String(existingAdjustment.variantId ?? "") !== String(variantId ?? "") ||
      String(existingAdjustment.warehouse) !== String(warehouseId) ||
      existingAdjustment.adjustmentType !== "warehouse_return_restoration" ||
      existingAdjustment.newQuantity - existingAdjustment.previousQuantity !==
        quantity
    ) {
      throw createInventoryError(
        "An existing inventory ledger entry conflicts with this return line. Manual reconciliation is required.",
        409
      );
    }
    return existingAdjustment;
  }

  const productQuery = productModel.findById(
    parseObjectId(productId, "product ID")
  );
  const product = await productQuery.session(session);
  if (
    !product ||
    product.isActive !== true ||
    product.inventoryMode !== "warehouse" ||
    !product.trackInventory ||
    product.allowBackorder
  ) {
    throw createInventoryError(
      "Only active, warehouse-managed tracked products can receive returned sellable stock.",
      409
    );
  }
  const variant = getVariantForAssignment(product, variantId);
  if (variant && variant.isActive === false) {
    throw createInventoryError(
      "Inactive product variants cannot receive returned sellable stock.",
      409
    );
  }
  const warehouseQuery = warehouseModel.findById(
    parseObjectId(warehouseId, "receiving warehouse ID")
  );
  const warehouse = await warehouseQuery.session(session);
  if (!warehouse || warehouse.isActive !== true) {
    throw createInventoryError(
      "The receiving warehouse must be active.",
      409
    );
  }

  const identity = {
    product: product._id,
    variantId: variant?._id ?? null,
    warehouse: warehouse._id,
  };
  const inventoryQuery = inventoryModel.findOne(identity);
  let inventory = await inventoryQuery.session(session);
  const previousQuantity = inventory?.quantity ?? 0;
  const newQuantity = validateQuantity(
    previousQuantity + quantity,
    "Restored quantity"
  );
  if (inventory) {
    inventory = await inventoryModel.findOneAndUpdate(
      {
        _id: inventory._id,
        quantity: { $lte: MAX_QUANTITY - quantity },
      },
      {
        $inc: { quantity },
        $set: { isActive: true, updatedBy: adminUser },
      },
      { new: true, runValidators: true, session }
    );
    if (!inventory) {
      throw createInventoryError(
        "Inventory changed before return restoration completed. Retry after reconciliation.",
        409
      );
    }
  } else {
    [inventory] = await inventoryModel.create(
      [
        {
          ...identity,
          quantity,
          isActive: true,
          updatedBy: adminUser,
        },
      ],
      { session }
    );
  }
  const adjustment = await createAdjustment({
    product,
    variant,
    warehouse,
    previousQuantity,
    newQuantity,
    adjustmentType: "warehouse_return_restoration",
    reason: reason.trim(),
    order: order._id,
    adminUser,
    sourceReturnCase: parsedReturnCaseId,
    sourceReturnLineKey: returnLineKey,
    adjustmentModel,
    session,
  });
  await refreshProductSummary(product._id, session);
  return adjustment;
};

const restoreReturnInventory = createReturnInventoryRestorer();

const refreshWarehouseProductSummaries = async (
  warehouseId,
  session
) => {
  const productIds = await Inventory.distinct("product", {
    warehouse: warehouseId,
  }).session(session);
  for (const productId of productIds) {
    await refreshProductStockSummary(productId, session);
  }
};

const listInventory = async ({
  warehouseId,
  search,
  status = "all",
  page = 1,
  limit = 20,
}) => {
  const currentPage = Number(page);
  const pageSize = Number(limit);
  if (
    !Number.isInteger(currentPage) ||
    currentPage < 1 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100
  ) {
    throw createInventoryError("Invalid pagination values.");
  }
  if (!["all", "low-stock", "out-of-stock"].includes(status)) {
    throw createInventoryError("Invalid inventory status filter.");
  }

  const match = { isActive: true };
  if (warehouseId) {
    match.warehouse = parseObjectId(warehouseId, "warehouse ID");
  }
  const escapedSearch =
    typeof search === "string" ? search.trim().slice(0, 100) : "";

  const pipeline = [
    { $match: match },
    {
      $lookup: {
        from: Product.collection.name,
        localField: "product",
        foreignField: "_id",
        as: "productRecord",
      },
    },
    { $unwind: "$productRecord" },
    {
      $lookup: {
        from: Warehouse.collection.name,
        localField: "warehouse",
        foreignField: "_id",
        as: "warehouseRecord",
      },
    },
    { $unwind: "$warehouseRecord" },
    {
      $addFields: {
        reservedQuantity: { $ifNull: ["$reservedQuantity", 0] },
        availableQuantity: {
          $max: [
            0,
            {
              $subtract: [
                "$quantity",
                { $ifNull: ["$reservedQuantity", 0] },
              ],
            },
          ],
        },
        variant: {
          $first: {
            $filter: {
              input: { $ifNull: ["$productRecord.variants", []] },
              as: "candidate",
              cond: { $eq: ["$$candidate._id", "$variantId"] },
            },
          },
        },
      },
    },
  ];

  if (escapedSearch) {
    const regex = new RegExp(
      escapedSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i"
    );
    pipeline.push({
      $match: {
        $or: [
          { "productRecord.title": regex },
          { "productRecord.sku": regex },
          { "variant.sku": regex },
          { "warehouseRecord.name": regex },
          { "warehouseRecord.code": regex },
        ],
      },
    });
  }
  if (status === "out-of-stock") {
    pipeline.push({ $match: { availableQuantity: 0 } });
  }
  if (status === "low-stock") {
    pipeline.push({
      $match: {
        $expr: {
          $and: [
            { $gt: ["$availableQuantity", 0] },
            {
              $lte: [
                "$availableQuantity",
                { $ifNull: ["$productRecord.lowStockThreshold", 5] },
              ],
            },
          ],
        },
      },
    });
  }
  pipeline.push({
    $facet: {
      data: [
        {
          $sort: {
            "productRecord.title": 1,
            "warehouseRecord.name": 1,
            variantId: 1,
          },
        },
        { $skip: (currentPage - 1) * pageSize },
        { $limit: pageSize },
        {
          $project: {
            _id: 1,
            quantity: 1,
            reservedQuantity: 1,
            availableQuantity: 1,
            isActive: 1,
            updatedAt: 1,
            variantId: 1,
            product: {
              _id: "$productRecord._id",
              title: "$productRecord.title",
              sku: "$productRecord.sku",
              isActive: "$productRecord.isActive",
              lowStockThreshold: "$productRecord.lowStockThreshold",
            },
            variant: {
              _id: "$variant._id",
              sku: "$variant.sku",
              attributes: "$variant.attributes",
            },
            warehouse: {
              _id: "$warehouseRecord._id",
              name: "$warehouseRecord.name",
              code: "$warehouseRecord.code",
              isActive: "$warehouseRecord.isActive",
            },
          },
        },
      ],
      pagination: [{ $count: "total" }],
    },
  });

  const [result] = await Inventory.aggregate(pipeline).exec();
  const total = result?.pagination?.[0]?.total ?? 0;
  return {
    inventory: result?.data ?? [],
    pagination: {
      total,
      page: currentPage,
      limit: pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

const buildDashboardAlertPipeline = (status, limit) => {
  const stockItems = {
    $cond: [
      { $eq: ["$hasVariants", true] },
      {
        $map: {
          input: { $ifNull: ["$variants", []] },
          as: "variant",
          in: {
            variantId: "$$variant._id",
            sku: "$$variant.sku",
            attributes: "$$variant.attributes",
            quantity: { $ifNull: ["$$variant.stock", 0] },
          },
        },
      },
      [
        {
          variantId: null,
          sku: "$sku",
          attributes: {},
          quantity: { $ifNull: ["$stock", 0] },
        },
      ],
    ],
  };
  const thresholdMatch =
    status === "low-stock"
      ? {
          $expr: {
            $and: [
              { $gt: ["$stockItem.quantity", 0] },
              {
                $lte: [
                  "$stockItem.quantity",
                  { $ifNull: ["$lowStockThreshold", 5] },
                ],
              },
            ],
          },
        }
      : { "stockItem.quantity": 0 };

  return [
    { $match: { isActive: true, trackInventory: { $ne: false } } },
    {
      $project: {
        _id: 1,
        title: 1,
        sku: 1,
        inventoryMode: 1,
        lowStockThreshold: 1,
        stockItems,
      },
    },
    { $unwind: "$stockItems" },
    { $addFields: { stockItem: "$stockItems" } },
    { $match: thresholdMatch },
    {
      $facet: {
        count: [{ $count: "total" }],
        items: [
          { $sort: { "stockItem.quantity": 1, title: 1, _id: 1 } },
          { $limit: limit },
          {
            $lookup: {
              from: Inventory.collection.name,
              let: { productId: "$_id", variantId: "$stockItem.variantId" },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ["$product", "$$productId"] },
                        { $eq: ["$variantId", "$$variantId"] },
                        { $eq: ["$isActive", true] },
                      ],
                    },
                  },
                },
                {
                  $lookup: {
                    from: Warehouse.collection.name,
                    localField: "warehouse",
                    foreignField: "_id",
                    as: "warehouseRecord",
                  },
                },
                { $unwind: "$warehouseRecord" },
                { $match: { "warehouseRecord.isActive": true } },
                {
                  $project: {
                    _id: 0,
                    quantity: 1,
                    name: "$warehouseRecord.name",
                    code: "$warehouseRecord.code",
                  },
                },
              ],
              as: "warehouses",
            },
          },
          {
            $project: {
              _id: 0,
              productId: "$_id",
              title: 1,
              sku: "$stockItem.sku",
              variantId: "$stockItem.variantId",
              attributes: "$stockItem.attributes",
              quantity: "$stockItem.quantity",
              threshold: { $ifNull: ["$lowStockThreshold", 5] },
              warehouses: 1,
              inventoryMode: { $ifNull: ["$inventoryMode", "legacy"] },
            },
          },
        ],
      },
    },
  ];
};

const getDashboardInventoryAlerts = async (limit = 6) => {
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw createInventoryError("Invalid inventory alert limit.");
  }
  const [lowStockResult = {}, outOfStockResult = {}] = await Promise.all([
    Product.aggregate(buildDashboardAlertPipeline("low-stock", limit))
      .allowDiskUse(true)
      .exec(),
    Product.aggregate(buildDashboardAlertPipeline("out-of-stock", limit))
      .allowDiskUse(true)
      .exec(),
  ]);
  const [lowStock = {}, outOfStock = {}] = [
    lowStockResult,
    outOfStockResult,
  ];
  return {
    lowStock: lowStock.items || [],
    outOfStock: outOfStock.items || [],
    lowStockCount: lowStock.count?.[0]?.total || 0,
    outOfStockCount: outOfStock.count?.[0]?.total || 0,
  };
};

const listAdjustments = async ({
  productId,
  warehouseId,
  page = 1,
  limit = 20,
}) => {
  const currentPage = Number(page);
  const pageSize = Number(limit);
  if (
    !Number.isInteger(currentPage) ||
    currentPage < 1 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100
  ) {
    throw createInventoryError("Invalid pagination values.");
  }
  const filter = {};
  if (productId) {
    filter.product = parseObjectId(productId, "product ID");
  }
  if (warehouseId) {
    filter.warehouse = parseObjectId(warehouseId, "warehouse ID");
  }
  const [adjustments, total] = await Promise.all([
    InventoryAdjustment.find(filter)
      .populate("adminUser", "fullName email")
      .sort({ createdAt: -1, _id: -1 })
      .skip((currentPage - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    InventoryAdjustment.countDocuments(filter),
  ]);
  return {
    adjustments,
    pagination: {
      total,
      page: currentPage,
      limit: pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

module.exports = {
  MAX_QUANTITY,
  getInventoryAvailableQuantity,
  createInventoryError,
  parseObjectId,
  validateQuantity,
  parseAssignments,
  getVariantForAssignment,
  getProductInventory,
  getAvailableStock,
  syncProductAssignments,
  adjustInventory,
  planWarehouseAllocations,
  snapshotWarehouseAllocation,
  deductWarehouseItem,
  restoreWarehouseItem,
  createReturnInventoryRestorer,
  restoreReturnInventory,
  refreshProductStockSummary,
  refreshWarehouseProductSummaries,
  listInventory,
  buildDashboardAlertPipeline,
  getDashboardInventoryAlerts,
  listAdjustments,
};
