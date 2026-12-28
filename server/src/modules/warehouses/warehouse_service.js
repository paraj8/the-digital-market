const mongoose = require("mongoose");
const Warehouse = require("./warehouse_model");
const inventoryService = require("../inventory/inventory_service");
const { runMongoTransaction } = require("../../services/mongo_transaction_service");
const { normalizeIndianPinCode } = require("../shipping/serviceability_evidence");
const Inventory = require("../inventory/inventory_model");
const InventoryReservation = require("../inventory/inventory_reservation_model");
const Shipment = require("../shipping/shipment_model");
const ShippingPackagingProfile = require("../shipping/shipping_packaging_profile_model");
const Order = require("../orders/order_model");

const createWarehouseError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const parseWarehouseId = (id) => {
  if (id instanceof mongoose.Types.ObjectId) {
    return id;
  }
  if (typeof id !== "string" || !/^[a-f\d]{24}$/i.test(id)) {
    throw createWarehouseError("Invalid warehouse ID.");
  }
  return new mongoose.Types.ObjectId(id);
};

const parsePagination = (page, limit) => {
  const currentPage = Number(page ?? 1);
  const pageSize = Number(limit ?? 20);
  if (
    !Number.isInteger(currentPage) ||
    currentPage < 1 ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100
  ) {
    throw createWarehouseError("Invalid pagination values.");
  }
  return { currentPage, pageSize };
};

const normalizeWarehouseData = (input, current = {}) => {
  const value = (key) =>
    input[key] === undefined ? current[key] : input[key];
  const text = (key, label, { required = true, max = 200 } = {}) => {
    const raw = value(key);
    if (typeof raw !== "string") {
      if (!required && (raw === undefined || raw === null)) {
        return "";
      }
      throw createWarehouseError(`${label} is required.`);
    }
    const normalized = raw.trim();
    if ((!normalized && required) || normalized.length > max) {
      throw createWarehouseError(
        `${label} must be ${required ? "provided and " : ""}at most ${max} characters.`
      );
    }
    return normalized;
  };

  const name = text("name", "Warehouse name", { max: 120 });
  const code = text("code", "Warehouse code", { max: 32 }).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(code)) {
    throw createWarehouseError(
      "Warehouse code must contain 2-32 letters, numbers, underscores, or hyphens."
    );
  }
  const contactPerson = text("contactPerson", "Contact person", { max: 120 });
  const phone = text("phone", "Phone number", { max: 24 });
  if (!/^\+?[0-9().\s-]{7,24}$/.test(phone)) {
    throw createWarehouseError("Enter a valid warehouse phone number.");
  }
  const email = text("email", "Email", {
    required: false,
    max: 254,
  }).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw createWarehouseError("Enter a valid warehouse email address.");
  }

  const isActiveValue = value("isActive");
  if (typeof isActiveValue !== "boolean") {
    throw createWarehouseError("Warehouse status must be a boolean.");
  }

  const pickupLocationName =
    input.delhiveryPickupLocationName === undefined
      ? current.delhiveryPickupLocationName ?? null
      : input.delhiveryPickupLocationName === ""
        ? null
        : input.delhiveryPickupLocationName;
  if (
    pickupLocationName !== null &&
    (typeof pickupLocationName !== "string" ||
      pickupLocationName.length > 120 ||
      !pickupLocationName.trim())
  ) {
    throw createWarehouseError(
      "Delhivery pickup location name must be non-empty and at most 120 characters."
    );
  }
  if (
    input.delhiveryPickupLocationVerified !== undefined &&
    typeof input.delhiveryPickupLocationVerified !== "boolean"
  ) {
    throw createWarehouseError(
      "Delhivery pickup location verification must be a boolean."
    );
  }

  return {
    name,
    code,
    contactPerson,
    phone,
    email,
    addressLine1: text("addressLine1", "Address line 1", { max: 200 }),
    addressLine2: text("addressLine2", "Address line 2", {
      required: false,
      max: 200,
    }),
    city: text("city", "City", { max: 120 }),
    state: text("state", "State", { max: 120 }),
    postalCode: normalizeIndianPinCode(value("postalCode")),
    country: text("country", "Country", { max: 120 }),
    delhiveryPickupLocationName: pickupLocationName,
    isActive: isActiveValue,
  };
};

const applyPickupLocationVerification = (
  warehouse,
  input,
  previousName,
  actorId,
  verifiedAt = new Date()
) => {
  const nameChanged =
    warehouse.delhiveryPickupLocationName !== previousName;
  const reviewRequired = Boolean(
    warehouse.delhiveryPickupLocationReviewRequiredAt
  );
  if (
    input.delhiveryPickupLocationVerified === true &&
    typeof warehouse.delhiveryPickupLocationName === "string" &&
    warehouse.delhiveryPickupLocationName.trim()
  ) {
    if (
      nameChanged ||
      !warehouse.delhiveryPickupLocationVerifiedAt ||
      !warehouse.delhiveryPickupLocationVerifiedBy ||
      reviewRequired
    ) {
      warehouse.delhiveryPickupLocationVerifiedAt = verifiedAt;
      warehouse.delhiveryPickupLocationVerifiedBy = actorId || null;
    }
    warehouse.delhiveryPickupLocationReviewRequiredAt = null;
    warehouse.delhiveryPickupLocationReviewReason = null;
    return;
  }
  if (
    input.delhiveryPickupLocationVerified === false ||
    nameChanged ||
    !warehouse.delhiveryPickupLocationName
  ) {
    warehouse.delhiveryPickupLocationVerifiedAt = null;
    warehouse.delhiveryPickupLocationVerifiedBy = null;
  }
};

const listWarehouses = async ({
  search,
  status = "all",
  page = 1,
  limit = 20,
} = {}) => {
  const { currentPage, pageSize } = parsePagination(page, limit);
  if (!["all", "active", "inactive"].includes(status)) {
    throw createWarehouseError("Invalid warehouse status filter.");
  }
  const filter = {
    isDeleted: { $ne: true },
  };
  if (status === "active") {
    filter.isActive = true;
  } else if (status === "inactive") {
    filter.isActive = false;
  }
  const term = typeof search === "string" ? search.trim().slice(0, 100) : "";
  if (term) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");
    filter.$or = [
      { name: regex },
      { code: regex },
      { contactPerson: regex },
      { phone: regex },
      { city: regex },
      { state: regex },
    ];
  }
  const [warehouses, total] = await Promise.all([
    Warehouse.find(filter)
      .sort({ isActive: -1, name: 1, _id: 1 })
      .skip((currentPage - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    Warehouse.countDocuments(filter),
  ]);
  return {
    warehouses,
    pagination: {
      total,
      page: currentPage,
      limit: pageSize,
      totalPages: Math.ceil(total / pageSize),
    },
  };
};

const getWarehouse = async (id) => {
  const warehouse = await Warehouse.findOne({
    _id: parseWarehouseId(id),
    isDeleted: { $ne: true },
  }).lean();
  if (!warehouse) {
    throw createWarehouseError("Warehouse not found.", 404);
  }
  return warehouse;
};

const createWarehouse = async (input, actorId) => {
  const data = normalizeWarehouseData({
    ...input,
    isActive: input.isActive === undefined ? true : input.isActive,
  });
  delete data.delhiveryPickupLocationName;
  try {
    const warehouse = new Warehouse(data);
    warehouse.delhiveryPickupLocationName =
      input.delhiveryPickupLocationName ?? null;
    applyPickupLocationVerification(
      warehouse,
      input,
      null,
      actorId
    );
    return await warehouse.save();
  } catch (error) {
    if (error.code === 11000) {
      throw createWarehouseError(
        "A warehouse with this code already exists.",
        409
      );
    }
    if (error.name === "ValidationError") {
      throw createWarehouseError("Warehouse details are invalid.");
    }
    throw error;
  }
};

const updateWarehouse = async (id, input, actorId) => {
  const warehouseId = parseWarehouseId(id);
  try {
    return await runMongoTransaction(async (session) => {
      const warehouse = await Warehouse.findById(warehouseId).session(session);
      if (!warehouse) {
        throw createWarehouseError("Warehouse not found.", 404);
      }
      const previousStatus = warehouse.isActive;
      const previousPickupLocationName =
        warehouse.delhiveryPickupLocationName ?? null;
      Object.assign(
        warehouse,
        normalizeWarehouseData(input, warehouse.toObject())
      );
      applyPickupLocationVerification(
        warehouse,
        input,
        previousPickupLocationName,
        actorId
      );
      await warehouse.save({ session });

      if (previousStatus !== warehouse.isActive) {
        await inventoryService.refreshWarehouseProductSummaries(
          warehouse._id,
          session
        );
      }
      return warehouse;
    });
  } catch (error) {
    if (error.code === 11000) {
      throw createWarehouseError(
        "A warehouse with this code already exists.",
        409
      );
    }
    if (error.name === "ValidationError") {
      throw createWarehouseError("Warehouse details are invalid.");
    }
    throw error;
  }
};

const getWarehouseInventory = async (id, query = {}) => {
  const warehouseId = parseWarehouseId(id);
  const exists = await Warehouse.exists({
    _id: warehouseId,
    isDeleted: { $ne: true },
  });
  if (!exists) {
    throw createWarehouseError("Warehouse not found.", 404);
  }
  return inventoryService.listInventory({
    ...query,
    warehouseId: String(warehouseId),
  });
};

const getWarehouseDeletionPreview = async (id) => {
  const warehouseId = parseWarehouseId(id);
  const warehouse = await Warehouse.findById(warehouseId).lean();
  if (!warehouse) {
    throw createWarehouseError("Warehouse not found.", 404);
  }

  const [inventoryRows, activeReservations, unresolvedOrders, activeShipments, profiles] =
    await Promise.all([
      Inventory.find({
        warehouse: warehouseId,
        isActive: true,
      })
        .populate("product", "title sku hasVariants variants")
        .lean(),
      InventoryReservation.find({
        status: { $in: ["active", "reconciliation_required"] },
        "allocations.warehouse": warehouseId,
      }).select("order allocations").lean(),
      Order.find({
        "items.allocations.warehouse": warehouseId,
        orderStatus: { $nin: ["delivered", "cancelled"] },
      }).select("_id orderNumber orderStatus").lean(),
      Shipment.find({
        "warehouse.warehouseId": warehouseId,
        bookingState: { $nin: ["cancelled"] },
      }).select("_id shipmentKey bookingState").lean(),
      ShippingPackagingProfile.find({
        warehouseIds: warehouseId,
        archivedAt: null,
      }).select("_id code name isActive isDefault").lean(),
    ]);

  const stockUnits = inventoryRows.reduce(
    (sum, row) => sum + (row.quantity ?? 0),
    0
  );
  const reservedUnits = inventoryRows.reduce(
    (sum, row) => sum + (row.reservedQuantity ?? 0),
    0
  );
  const blocked =
    stockUnits > 0 ||
    reservedUnits > 0 ||
    activeReservations.length > 0 ||
    unresolvedOrders.length > 0 ||
    activeShipments.length > 0 ||
    profiles.length > 0;

  return {
    warehouse: {
      id: String(warehouse._id),
      name: warehouse.name,
      code: warehouse.code,
      isActive: warehouse.isActive,
    },
    stockUnits,
    reservedUnits,
    inventoryRecords: inventoryRows,
    activeReservations,
    unresolvedOrders,
    activeShipments,
    packagingProfiles: profiles,
    blocked,
    canArchive: !blocked,
  };
};

const deleteWarehouse = async (id, actorId) => {
  const preview = await getWarehouseDeletionPreview(id);
  if (!preview.canArchive) {
    const blockers = [];
    if (preview.stockUnits > 0) blockers.push("remaining product/variant stock");
    if (preview.activeReservations.length) blockers.push("active reservations");
    if (preview.unresolvedOrders.length) blockers.push("pending fulfillment");
    if (preview.activeShipments.length) blockers.push("existing shipments");
    if (preview.packagingProfiles.length) blockers.push("packaging profile assignments");
    throw createWarehouseError(
      `Warehouse cannot be deleted or archived: ${blockers.join(", ")}. Transfer or remove these dependencies first.`,
      409
    );
  }

  return runMongoTransaction(async (session) => {
    const warehouse = await Warehouse.findById(parseWarehouseId(id)).session(session);
    if (!warehouse) {
      throw createWarehouseError("Warehouse not found.", 404);
    }
    warehouse.isDeleted = true;
    warehouse.isActive = false;
    warehouse.deletedAt = new Date();
    warehouse.deletedBy = actorId || null;
    await warehouse.save({ session });
    await Inventory.deleteMany(
      { warehouse: warehouse._id, quantity: 0, reservedQuantity: 0 },
      { session }
    );
    return {
      message: "Warehouse archived successfully. No warehouse inventory or historical shipment references were deleted.",
      warehouseId: String(warehouse._id),
    };
  });
};

module.exports = {
  normalizeWarehouseData,
  applyPickupLocationVerification,
  listWarehouses,
  getWarehouse,
  createWarehouse,
  updateWarehouse,
  getWarehouseInventory,
  getWarehouseDeletionPreview,
  deleteWarehouse,
};
