const Inventory = require("./inventory_model");
const InventoryAdjustment = require("./inventory_adjustment_model");
const InventoryReservation = require("./inventory_reservation_model");
const Product = require("../products/products_model");
const Warehouse = require("../warehouses/warehouse_model");
const Order = require("../orders/order_model");
const inventoryService = require("./inventory_service");
const { runMongoTransaction } = require("../../services/mongo_transaction_service");

const RESERVATION_TTL_ENV = "INVENTORY_RESERVATION_TTL_MINUTES";
const DEFAULT_RESERVATION_TTL_MINUTES = 15;
const MAX_RESERVATION_TTL_MINUTES = 1440;

const createReservationError = (message, statusCode = 409, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) {
    error.code = code;
  }
  return error;
};

const getReservationTtlMs = () => {
  const configured = process.env[RESERVATION_TTL_ENV];
  const minutes =
    configured === undefined
      ? DEFAULT_RESERVATION_TTL_MINUTES
      : Number(configured);
  if (
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > MAX_RESERVATION_TTL_MINUTES
  ) {
    throw new Error(
      `${RESERVATION_TTL_ENV} must be a whole number from 1 to ${MAX_RESERVATION_TTL_MINUTES}.`
    );
  }
  return minutes * 60 * 1000;
};

const toWarehouseSnapshot = (warehouse) => ({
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
});

const toOrderAllocation = (allocation) => {
  const warehouseSnapshot =
    typeof allocation.warehouseSnapshot?.toObject === "function"
      ? allocation.warehouseSnapshot.toObject()
      : allocation.warehouseSnapshot;
  return {
    warehouseId: allocation.warehouse,
    ...warehouseSnapshot,
    quantity: allocation.quantity,
  };
};

const getWarehouseStocks = async ({
  productId,
  variantId,
  session,
}) => {
  const rows = await Inventory.find({
    product: productId,
    variantId: variantId ?? null,
    isActive: true,
    quantity: { $gt: 0 },
  }).session(session);
  const warehouses = rows.length
    ? await Warehouse.find({
        _id: { $in: rows.map((row) => row.warehouse) },
        isActive: true,
      }).session(session)
    : [];
  const warehousesById = new Map(
    warehouses.map((warehouse) => [String(warehouse._id), warehouse])
  );
  return rows
    .map((entry) => ({
      entry,
      quantity: inventoryService.getInventoryAvailableQuantity(entry),
      warehouse: warehousesById.get(String(entry.warehouse)),
    }))
    .filter((stock) => stock.warehouse && stock.quantity > 0);
};

const reserveAllocations = async ({
  orderItemIndex,
  product,
  variantId,
  quantity,
  session,
}) => {
  const stocks = await getWarehouseStocks({
    productId: product._id,
    variantId,
    session,
  });
  let plan;
  try {
    plan = inventoryService.planWarehouseAllocations(stocks, quantity);
  } catch (error) {
    if (error.statusCode === 409) {
      throw createReservationError(
        error.message,
        409,
        "RESERVATION_STOCK_UNAVAILABLE"
      );
    }
    throw error;
  }
  const allocations = [];

  for (const allocation of plan) {
    const updated = await Inventory.findOneAndUpdate(
      {
        _id: allocation.entry._id,
        product: product._id,
        variantId: variantId ?? null,
        isActive: true,
        $expr: {
          $gte: [
            {
              $subtract: [
                "$quantity",
                { $ifNull: ["$reservedQuantity", 0] },
              ],
            },
            allocation.quantity,
          ],
        },
      },
      { $inc: { reservedQuantity: allocation.quantity } },
      { new: true, session }
    );
    if (!updated) {
      throw createReservationError(
        "Warehouse stock changed while reserving this order. Retry checkout.",
        409,
        "RESERVATION_STOCK_CHANGED"
      );
    }

    allocations.push({
      orderItemIndex,
      product: product._id,
      variantId: variantId ?? null,
      warehouse: updated.warehouse,
      quantity: allocation.quantity,
      warehouseSnapshot: toWarehouseSnapshot(allocation.warehouse),
    });
  }

  return allocations;
};

const refreshReservedProductSummaries = async (allocations, session) => {
  const productIds = [
    ...new Set(allocations.map((allocation) => String(allocation.product))),
  ];
  for (const productId of productIds) {
    await inventoryService.refreshProductStockSummary(productId, session);
  }
};

const createOrderReservation = async ({
  order,
  customerId,
  session,
  now = new Date(),
}) => {
  if (!session) {
    throw new Error("Inventory reservations require a MongoDB transaction.");
  }

  const existing = await InventoryReservation.findOne({
    order: order._id,
  }).session(session);
  if (existing) {
    if (String(existing.customer) !== String(customerId)) {
      throw createReservationError(
        "An inventory reservation already exists for this order.",
        409,
        "RESERVATION_ORDER_CONFLICT"
      );
    }
    if (existing.status !== "active") {
      throw createReservationError(
        "This order already has a non-active inventory reservation.",
        409,
        "RESERVATION_ORDER_CONFLICT"
      );
    }
    return existing;
  }

  const allocations = [];
  for (let index = 0; index < order.items.length; index += 1) {
    const item = order.items[index];
    const product = await Product.findById(item.product).session(session);
    if (!product) {
      throw createReservationError(
        `Product for ${item.title} is no longer available.`,
        409,
        "RESERVATION_PRODUCT_UNAVAILABLE"
      );
    }
    if (product.inventoryMode !== "warehouse") {
      continue;
    }
    if (!product.trackInventory || product.allowBackorder) {
      throw createReservationError(
        "Warehouse-managed products must track stock and cannot allow backorders.",
        409,
        "RESERVATION_PRODUCT_UNAVAILABLE"
      );
    }

    const variant = item.variantId
      ? product.variants.id(item.variantId)
      : null;
    if (
      (product.hasVariants && !variant) ||
      (item.variantId && (!variant || !variant.isActive))
    ) {
      throw createReservationError(
        `Variant for ${item.title} is no longer available.`,
        409,
        "RESERVATION_VARIANT_UNAVAILABLE"
      );
    }

    item.inventoryMode = "warehouse";
    item.stockDeductedQuantity = 0;
    const itemAllocations = await reserveAllocations({
      orderItemIndex: index,
      product,
      variantId: variant?._id ?? null,
      quantity: item.quantity,
      session,
    });
    allocations.push(...itemAllocations);
    item.allocations = itemAllocations.map(toOrderAllocation);
  }

  if (allocations.length === 0) {
    return null;
  }

  const expiresAt = new Date(now.getTime() + getReservationTtlMs());
  const [reservation] = await InventoryReservation.create(
    [
      {
        order: order._id,
        customer: customerId,
        allocations,
        status: "active",
        expiresAt,
      },
    ],
    { session }
  );

  order.inventoryReservation = reservation._id;
  order.reservationExpiresAt = expiresAt;
  order.reservationRequired = true;
  order.fulfilmentStatus = "reserved";
  await order.save({ session });
  await refreshReservedProductSummaries(allocations, session);
  return reservation;
};

const releaseOrderReservation = async ({
  orderId,
  session,
  status = "released",
  now = new Date(),
}) => {
  if (!session) {
    throw new Error("Inventory reservations require a MongoDB transaction.");
  }
  const reservation = await InventoryReservation.findOne({
    order: orderId,
  }).session(session);
  if (!reservation || reservation.releasedAt) {
    return { released: false, reservation: reservation ?? null };
  }
  if (reservation.status === "consumed") {
    return { released: false, reservation };
  }

  for (const allocation of reservation.allocations) {
    const inventory = await Inventory.findOneAndUpdate(
      {
        product: allocation.product,
        variantId: allocation.variantId ?? null,
        warehouse: allocation.warehouse,
        $expr: {
          $gte: [
            { $ifNull: ["$reservedQuantity", 0] },
            allocation.quantity,
          ],
        },
      },
      { $inc: { reservedQuantity: -allocation.quantity } },
      { new: true, session }
    );
    if (!inventory) {
      throw createReservationError(
        "Reserved warehouse stock could not be released consistently.",
        409,
        "RESERVATION_RELEASE_CONFLICT"
      );
    }
  }

  reservation.status = status;
  reservation.releasedAt = now;
  await reservation.save({ session });
  await refreshReservedProductSummaries(reservation.allocations, session);
  return { released: true, reservation };
};

const groupReservationAllocationsByOrderItem = (allocations) => {
  const groups = new Map();
  for (const allocation of allocations) {
    const key = allocation.orderItemIndex;
    const group = groups.get(key) ?? [];
    group.push(allocation);
    groups.set(key, group);
  }
  return groups;
};

const reacquireReleasedReservation = async ({
  order,
  session,
}) => {
  const allocations = [];
  for (let index = 0; index < order.items.length; index += 1) {
    const item = order.items[index];
    if (item.inventoryMode !== "warehouse") {
      continue;
    }
    const product = await Product.findById(item.product).session(session);
    if (!product || product.inventoryMode !== "warehouse") {
      throw createReservationError(
        `Warehouse stock for ${item.title} cannot be reacquired.`,
        409,
        "RESERVATION_STOCK_UNAVAILABLE"
      );
    }
    allocations.push(
      ...(await reserveAllocations({
        orderItemIndex: index,
        product,
        variantId: item.variantId ?? null,
        quantity: item.quantity,
        session,
      }))
    );
  }
  return allocations;
};

const prepareOrderReservationForPayment = async ({
  order,
  session,
  now = new Date(),
}) => {
  if (!session) {
    throw new Error("Inventory reservations require a MongoDB transaction.");
  }
  if (!order.reservationRequired) {
    return null;
  }

  let reservation = await InventoryReservation.findOne({
    order: order._id,
  }).session(session);
  if (reservation?.status === "consumed") {
    throw createReservationError(
      "This order's inventory reservation has already been consumed.",
      409,
      "RESERVATION_ALREADY_CONSUMED"
    );
  }

  if (reservation && !reservation.releasedAt) {
    reservation.status = "active";
    reservation.expiresAt = new Date(now.getTime() + getReservationTtlMs());
    await reservation.save({ session });
    order.inventoryReservation = reservation._id;
    order.reservationExpiresAt = reservation.expiresAt;
    order.fulfilmentStatus = "reserved";
    for (const [itemIndex, itemAllocations] of groupReservationAllocationsByOrderItem(
      reservation.allocations
    )) {
      const item = order.items[itemIndex];
      if (item) {
        item.allocations = itemAllocations.map(toOrderAllocation);
        item.stockDeductedQuantity = 0;
      }
    }
    await order.save({ session });
    return reservation;
  }

  const allocations = await reacquireReleasedReservation({ order, session });
  if (allocations.length === 0) {
    throw createReservationError(
      "Warehouse stock for this order cannot be reacquired.",
      409,
      "RESERVATION_STOCK_UNAVAILABLE"
    );
  }
  const expiresAt = new Date(now.getTime() + getReservationTtlMs());
  if (!reservation) {
    [reservation] = await InventoryReservation.create(
      [
        {
          order: order._id,
          customer: order.user,
          allocations,
          status: "active",
          expiresAt,
        },
      ],
      { session }
    );
  } else {
    reservation.allocations = allocations;
    reservation.status = "active";
    reservation.expiresAt = expiresAt;
    reservation.releasedAt = null;
    reservation.consumedAt = null;
    await reservation.save({ session });
  }
  for (const [itemIndex, itemAllocations] of groupReservationAllocationsByOrderItem(
    allocations
  )) {
    const item = order.items[itemIndex];
    if (item) {
      item.allocations = itemAllocations.map(toOrderAllocation);
      item.stockDeductedQuantity = 0;
    }
  }
  order.inventoryReservation = reservation._id;
  order.reservationExpiresAt = expiresAt;
  order.fulfilmentStatus = "reserved";
  await order.save({ session });
  await refreshReservedProductSummaries(allocations, session);
  return reservation;
};

const consumeOrderReservation = async ({
  order,
  session,
  now = new Date(),
}) => {
  if (!session) {
    throw new Error("Inventory reservations require a MongoDB transaction.");
  }

  let reservation = await InventoryReservation.findOne({
    order: order._id,
  }).session(session);
  if (reservation?.status === "consumed") {
    return { consumed: true, duplicate: true, reservation };
  }

  let allocations = reservation?.allocations ?? [];
  const released = Boolean(reservation?.releasedAt);
  if (!reservation || released) {
    allocations = await reacquireReleasedReservation({ order, session });
    if (allocations.length === 0) {
      throw createReservationError(
        "No warehouse reservation exists for this order.",
        409,
        "RESERVATION_MISSING"
      );
    }
    if (!reservation) {
      [reservation] = await InventoryReservation.create(
        [
          {
            order: order._id,
            customer: order.user,
            allocations,
            status: "active",
            expiresAt: order.reservationExpiresAt ?? now,
          },
        ],
        { session }
      );
    } else {
      reservation.allocations = allocations;
      reservation.status = "active";
      reservation.releasedAt = null;
      await reservation.save({ session });
    }
  }

  const allocationsByItem = groupReservationAllocationsByOrderItem(allocations);
  for (let index = 0; index < order.items.length; index += 1) {
    const item = order.items[index];
    if (item.inventoryMode !== "warehouse") {
      continue;
    }
    const reservedQuantity = (allocationsByItem.get(index) ?? []).reduce(
      (total, allocation) => total + allocation.quantity,
      0
    );
    if (reservedQuantity !== item.quantity) {
      throw createReservationError(
        "Reserved quantity does not match the order quantity.",
        409,
        "RESERVATION_ORDER_CONFLICT"
      );
    }
  }
  for (const [itemIndex, itemAllocations] of allocationsByItem) {
    const item = order.items[itemIndex];
    if (!item) {
      throw createReservationError(
        "Reservation does not match the order items.",
        409,
        "RESERVATION_ORDER_CONFLICT"
      );
    }

    const product = await Product.findById(item.product).session(session);
    if (!product) {
      throw createReservationError(
        `Product for ${item.title} is no longer available.`,
        409,
        "RESERVATION_PRODUCT_UNAVAILABLE"
      );
    }
    const variant = item.variantId
      ? product.variants.id(item.variantId)
      : null;
    if (item.variantId && !variant) {
      throw createReservationError(
        `Variant for ${item.title} is no longer available.`,
        409,
        "RESERVATION_VARIANT_UNAVAILABLE"
      );
    }

    let consumedQuantity = 0;
    for (const allocation of itemAllocations) {
      const current = await Inventory.findOne({
        product: allocation.product,
        variantId: allocation.variantId ?? null,
        warehouse: allocation.warehouse,
      }).session(session);
      if (!current) {
        throw createReservationError(
          "Reserved warehouse stock no longer exists.",
          409,
          "RESERVATION_STOCK_UNAVAILABLE"
        );
      }

      const updated = await Inventory.findOneAndUpdate(
        {
          _id: current._id,
          quantity: { $gte: allocation.quantity },
          $expr: {
            $gte: [
              { $ifNull: ["$reservedQuantity", 0] },
              allocation.quantity,
            ],
          },
        },
        {
          $inc: {
            quantity: -allocation.quantity,
            reservedQuantity: -allocation.quantity,
          },
        },
        { new: true, session }
      );
      if (!updated) {
        throw createReservationError(
          "Reserved stock changed before payment settlement.",
          409,
          "RESERVATION_STOCK_UNAVAILABLE"
        );
      }

      consumedQuantity += allocation.quantity;
      await InventoryAdjustment.create(
        [
          {
            product: product._id,
            productTitle: product.title,
            productSku: product.sku,
            variantId: variant?._id ?? null,
            variantSku: variant?.sku ?? "",
            variantAttributes: variant?.attributes ?? {},
            warehouse: allocation.warehouse,
            warehouseName: allocation.warehouseSnapshot.warehouseName,
            warehouseCode: allocation.warehouseSnapshot.warehouseCode,
            previousQuantity: current.quantity,
            newQuantity: current.quantity - allocation.quantity,
            adjustmentType: "order_deduction",
            reason: "Consumed payment-time inventory reservation",
            order: order._id,
          },
        ],
        { session }
      );
    }
    if (consumedQuantity !== item.quantity) {
      throw createReservationError(
        "Reserved quantity does not match the order quantity.",
        409,
        "RESERVATION_ORDER_CONFLICT"
      );
    }
    item.inventoryMode = "warehouse";
    item.allocations = itemAllocations.map(toOrderAllocation);
    item.stockDeductedQuantity = consumedQuantity;
  }

  reservation.status = "consumed";
  reservation.consumedAt = now;
  await reservation.save({ session });
  order.inventoryReservation = reservation._id;
  order.reservationRequired = true;
  await refreshReservedProductSummaries(allocations, session);
  return { consumed: true, duplicate: false, reservation };
};

const expireInventoryReservations = async ({
  now = new Date(),
  limit = 100,
} = {}) => {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
    throw new Error("Reservation expiry batch size must be from 1 to 1000.");
  }
  const candidates = await InventoryReservation.find({
    status: "active",
    expiresAt: { $lte: now },
  })
    .sort({ expiresAt: 1, _id: 1 })
    .limit(limit)
    .select("_id order");

  let expired = 0;
  let released = 0;
  let heldForReconciliation = 0;
  for (const candidate of candidates) {
    const result = await runMongoTransaction(async (session) => {
      const reservation = await InventoryReservation.findOne({
        _id: candidate._id,
        status: "active",
        expiresAt: { $lte: now },
      }).session(session);
      if (!reservation) {
        return "unchanged";
      }
      const order = await Order.findById(reservation.order).session(session);
      if (!order || order.paymentStatus === "paid") {
        return "unchanged";
      }

      const hasPaymentAttempt = Boolean(
        order.paymentProcessing ||
          order.razorpayOrderId ||
          order.cashfreeOrderId
      );
      if (order.paymentStatus === "pending" && hasPaymentAttempt) {
        reservation.status = "expired";
        await reservation.save({ session });
        order.fulfilmentStatus = "reconciliation_required";
        await order.save({ session });
        return "held";
      }

      await releaseOrderReservation({
        orderId: order._id,
        session,
        status: "expired",
        now,
      });
      order.fulfilmentStatus = "expired";
      await order.save({ session });
      return "released";
    });
    if (result === "released") {
      expired += 1;
      released += 1;
    } else if (result === "held") {
      expired += 1;
      heldForReconciliation += 1;
    }
  }
  return { expired, released, heldForReconciliation };
};

module.exports = {
  RESERVATION_TTL_ENV,
  DEFAULT_RESERVATION_TTL_MINUTES,
  getReservationTtlMs,
  createOrderReservation,
  prepareOrderReservationForPayment,
  releaseOrderReservation,
  consumeOrderReservation,
  expireInventoryReservations,
};
