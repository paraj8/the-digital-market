const inventoryService = require("../inventory/inventory_service");
const { ShippingError } = require("./shipping_errors");

const buildWarehouseAllocationPreview = ({
  items,
  inventoryRows,
  warehouses,
}) => {
  const warehousesById = new Map(
    warehouses.map((warehouse) => [String(warehouse._id), warehouse])
  );
  const allocations = [];

  for (const item of items) {
    if (item.product.inventoryMode !== "warehouse") {
      if (item.product.shippingRequired !== false) {
        throw new ShippingError(
          `A warehouse shipping origin is not configured for ${item.product.title}.`,
          409,
          "SHIPPING_ORIGIN_UNAVAILABLE"
        );
      }
      continue;
    }

    const stocks = inventoryRows
      .filter(
        (row) =>
          String(row.product) === String(item.product._id) &&
          String(row.variantId ?? "") === String(item.variantId ?? "") &&
          row.isActive
      )
      .map((row) => ({
        entry: row,
        quantity: inventoryService.getInventoryAvailableQuantity(row),
        warehouse: warehousesById.get(String(row.warehouse)),
      }))
      .filter(
        (stock) => stock.warehouse?.isActive && stock.quantity > 0
      );

    let planned;
    try {
      planned = inventoryService.planWarehouseAllocations(
        stocks,
        item.quantity
      );
    } catch (error) {
      throw new ShippingError(
        error.message,
        error.statusCode || 409,
        "SHIPPING_INVENTORY_UNAVAILABLE"
      );
    }

    for (const allocation of planned) {
      const snapshot = inventoryService.snapshotWarehouseAllocation(
        allocation.warehouse,
        allocation.quantity
      );
      const warehouseSnapshot = {
        warehouseId: snapshot.warehouseId,
        warehouseName: snapshot.warehouseName,
        warehouseCode: snapshot.warehouseCode,
        city: snapshot.city,
        state: snapshot.state,
        postalCode: snapshot.postalCode,
        country: snapshot.country,
        quantity: snapshot.quantity,
      };
      allocations.push({
        orderItemIndex: item.orderItemIndex,
        product: item.product,
        productId: String(item.product._id),
        variantId: item.variantId ? String(item.variantId) : null,
        warehouseId: String(snapshot.warehouseId),
        warehouseName: snapshot.warehouseName,
        warehouseCode: snapshot.warehouseCode,
        quantity: allocation.quantity,
        warehouseSnapshot,
      });
    }
  }

  return allocations;
};

module.exports = { buildWarehouseAllocationPreview };
