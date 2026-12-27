import type { ChangeEvent } from "react";
import type { AdminProduct } from "../types";
import FieldInfo from "../FieldInfo";

interface InventoryFieldsProps {
  form: Partial<AdminProduct>;
  warehouseModeLocked: boolean;
  hasVariants?: boolean;
  onChange: (
    event: ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ) => void;
}

function InventoryFields({
  form,
  warehouseModeLocked,
  hasVariants = false,
  onChange,
}: InventoryFieldsProps) {
  const warehouseMode = form.inventoryMode === "warehouse";
  return (
    <section className="space-y-4">
      <label className="block max-w-sm text-sm font-medium text-gray-300">
        <span className="flex items-center gap-1">
          Inventory source
          <FieldInfo content="Choose product-level legacy stock or stock tracked by fulfilment location." />
        </span>
        <select
          name="inventoryMode"
          value={form.inventoryMode ?? "legacy"}
          onChange={onChange}
          disabled={warehouseModeLocked}
          className="product-input mt-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <option value="legacy">Product-level stock</option>
          <option value="warehouse">Warehouse inventory</option>
        </select>
      </label>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {!warehouseMode && !hasVariants && (
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-300">
              Stock
            </label>
            <input
              type="number"
              name="stock"
              min="0"
              step="1"
              value={form.stock ?? ""}
              onChange={onChange}
              placeholder="0"
              className="product-input"
            />
          </div>
        )}

        {/* Low Stock Threshold */}
        <div>
          <label className="mb-2 block text-sm font-medium text-gray-300">
            Low Stock Threshold
          </label>

          <input
            type="number"
            name="lowStockThreshold"
            min="0"
            value={form.lowStockThreshold ?? ""}
            onChange={onChange}
            placeholder="5"
            className="product-input"
          />
        </div>

        {warehouseMode && (
          <div className="rounded-lg border border-violet-500/20 bg-violet-500/5 p-3 text-sm text-gray-300">
            <span className="flex items-center gap-1">
              Legacy inventory
              <FieldInfo content="Existing product-level stock is retained separately and is not automatically moved into a warehouse." />
            </span>
            Warehouse-managed stock is calculated from active warehouse
            assignments. Existing product-level stock is preserved separately and
            is not automatically moved into a warehouse.
            {(form.legacyStock ?? 0) > 0 && (
              <span className="mt-1 block text-amber-300">
                Legacy stock retained: {form.legacyStock} units.
                Assign it to real warehouses if it should remain sellable.
              </span>
            )}
          </div>
        )}
      </div>

      {/* Inventory Settings */}
      <div className="flex flex-col gap-3 sm:flex-row sm:gap-6">
        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            name="trackInventory"
            checked={warehouseMode || (form.trackInventory ?? true)}
            disabled={warehouseMode}
            onChange={onChange}
            className="h-4 w-4 accent-violet-600 disabled:opacity-60"
          />

          <span className="text-sm text-gray-300">
            Track inventory
          </span>
        </label>

        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            name="allowBackorder"
            checked={warehouseMode ? false : (form.allowBackorder ?? false)}
            disabled={warehouseMode}
            onChange={onChange}
            className="h-4 w-4 accent-violet-600 disabled:opacity-60"
          />

          <span className="text-sm text-gray-300">
            Allow backorders
          </span>
        </label>
      </div>
    </section>
  );
}

export default InventoryFields;