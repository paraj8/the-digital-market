import { useNavigate } from "react-router-dom";
import { FiMapPin, FiPlus, FiTrash2 } from "react-icons/fi";
import type {
  ProductVariant,
  ProductWarehouseAssignment,
} from "../../../../../shared/types/product";
import type { AdminWarehouse } from "../../../../api/adminWarehouseApi";
import type { AdminProduct } from "./types";

type AssignmentDraft = ProductWarehouseAssignment & {
  initialQuantity?: number;
  isNew?: boolean;
};

interface WarehouseInventoryFieldsProps {
  form: Partial<AdminProduct>;
  warehouses: AdminWarehouse[];
  isLoadingWarehouses: boolean;
  warehouseError: boolean;
  onChange: (assignments: AssignmentDraft[]) => void;
}

const variantKey = (variant: ProductVariant) =>
  variant._id
    ? `id:${variant._id}`
    : `attributes:${JSON.stringify(variant.attributes)}`;

const assignmentVariantKey = (assignment: AssignmentDraft) =>
  assignment.variantId
    ? `id:${assignment.variantId}`
    : assignment.variantAttributes
      ? `attributes:${JSON.stringify(assignment.variantAttributes)}`
      : "base";

const getVariantAttributes = (variant: ProductVariant) => ({
  ...variant.attributes,
});

function WarehouseInventoryFields({
  form,
  warehouses,
  isLoadingWarehouses,
  warehouseError,
  onChange,
}: WarehouseInventoryFieldsProps) {
  const navigate = useNavigate();
  const warehouseMode = form.inventoryMode === "warehouse";
  const assignments = (form.warehouseInventory ?? []) as AssignmentDraft[];
  const variants = form.hasVariants ? form.variants ?? [] : [];

  const updateAssignment = (
    index: number,
    updates: Partial<AssignmentDraft>
  ) => {
    onChange(
      assignments.map((assignment, assignmentIndex) =>
        assignmentIndex === index
          ? { ...assignment, ...updates }
          : assignment
      )
    );
  };

  const addAssignment = () => {
    const variant = variants[0];
    const next: AssignmentDraft = {
      warehouseId: "",
      variantId: variant?._id ?? null,
      variantAttributes: variant
        ? getVariantAttributes(variant)
        : null,
      quantity: 0,
      initialQuantity: 0,
      isNew: true,
    };
    const availableWarehouse = warehouses.find(
      (warehouse) =>
        !assignments.some(
          (assignment) =>
            assignment.warehouseId === warehouse._id &&
            assignmentVariantKey(assignment) ===
              assignmentVariantKey(next)
        )
    );
    next.warehouseId = availableWarehouse?._id ?? "";
    onChange([...assignments, next]);
  };

  const changeVariant = (index: number, nextKey: string) => {
    if (nextKey === "base") {
      updateAssignment(index, {
        variantId: null,
        variantAttributes: null,
      });
      return;
    }
    const variant = variants.find(
      (candidate) => variantKey(candidate) === nextKey
    );
    if (!variant) {
      return;
    }
    updateAssignment(index, {
      variantId: variant._id ?? null,
      variantAttributes: getVariantAttributes(variant),
    });
  };

  const assignmentWarehouse = (assignment: AssignmentDraft) =>
    warehouses.find(
      (warehouse) => warehouse._id === assignment.warehouseId
    ) ??
    assignment.warehouse ??
    null;

  const getVariantLabel = (variant: ProductVariant) =>
    Object.entries(variant.attributes)
      .map(([name, value]) => `${name}: ${value}`)
      .join(" / ") || variant.sku || "Variant";

  const totalsByVariant = new Map<string, number>();
  for (const assignment of assignments) {
    const key = assignmentVariantKey(assignment);
    totalsByVariant.set(
      key,
      (totalsByVariant.get(key) ?? 0) + assignment.quantity
    );
  }
  const totalQuantity = assignments.reduce(
    (total, assignment) => total + assignment.quantity,
    0
  );
  const currentLegacyStock = form.legacyStock ?? 0;

  return (
    <section className="space-y-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">
            Warehouse Inventory
          </h3>
          <p className="mt-1 text-xs text-gray-400">
            Assign independent stock quantities to real, active fulfilment
            locations.
          </p>
        </div>
        {warehouseMode && (
          <span className="rounded-full bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-300">
            Total assigned: {totalQuantity} units
          </span>
        )}
      </div>

      {!warehouseMode ? (
        <p className="rounded-lg border border-white/5 bg-slate-900/50 p-3 text-sm text-gray-400">
          To allocate stock by location, change <strong className="text-gray-200">Inventory source</strong> above to Warehouse inventory.
          Existing product stock will not be auto-assigned.
        </p>
      ) : (
        <>
          {currentLegacyStock > 0 && (
            <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-amber-200">
              {currentLegacyStock} legacy units are not assigned to a warehouse.
              Enter the quantities you want to make available at each location;
              no address or stock is created automatically.
            </p>
          )}

          {warehouseError && (
            <p role="alert" className="text-sm text-red-300">
              Active warehouses could not be loaded.
            </p>
          )}
          {isLoadingWarehouses ? (
            <div className="h-16 animate-pulse rounded-lg bg-white/5" />
          ) : warehouses.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/10 p-4 text-sm text-gray-400">
              <p>Create a warehouse with a real address before assigning stock.</p>
              <button
                type="button"
                onClick={() => navigate("/admin/warehouses")}
                className="mt-2 text-violet-300 hover:text-violet-200"
              >
                Manage warehouses
              </button>
            </div>
          ) : form.hasVariants && variants.length === 0 ? (
            <p role="alert" className="text-sm text-amber-300">
              Generate at least one product variant before assigning variant
              inventory.
            </p>
          ) : (
            <>
              {assignments.length === 0 && (
                <p className="rounded-lg border border-dashed border-white/10 p-4 text-sm text-gray-400">
                  No warehouse allocations are assigned yet.
                </p>
              )}
              <div className="space-y-3">
                {assignments.map((assignment, index) => {
                  const selectedWarehouse =
                    assignmentWarehouse(assignment);
                  const currentVariantKey =
                    assignmentVariantKey(assignment);
                  const warehouseOptions = [
                    ...warehouses,
                    ...(selectedWarehouse &&
                    !warehouses.some(
                      (warehouse) =>
                        warehouse._id === selectedWarehouse._id
                    )
                      ? [selectedWarehouse as AdminWarehouse]
                      : []),
                  ];

                  return (
                    <div
                      key={`${assignment.warehouseId}-${currentVariantKey}-${index}`}
                      className="grid gap-3 rounded-lg border border-white/10 bg-slate-900/40 p-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1.2fr_150px_auto]"
                    >
                      {form.hasVariants && (
                        <label className="text-xs text-gray-400">
                          Product variant
                          <select
                            value={currentVariantKey}
                            onChange={(event) =>
                              changeVariant(index, event.target.value)
                            }
                            className="product-input mt-1"
                          >
                            {variants.map((variant) => (
                              <option
                                key={variantKey(variant)}
                                value={variantKey(variant)}
                              >
                                {getVariantLabel(variant)}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}

                      <label className="text-xs text-gray-400">
                        Warehouse
                        <select
                          value={assignment.warehouseId}
                          onChange={(event) =>
                            updateAssignment(index, {
                              warehouseId: event.target.value,
                            })
                          }
                          required
                          className="product-input mt-1"
                        >
                          <option value="" disabled>
                            Select warehouse
                          </option>
                          {warehouseOptions.map((warehouse) => {
                            const duplicate = assignments.some(
                              (other, otherIndex) =>
                                otherIndex !== index &&
                                other.warehouseId === warehouse._id &&
                                assignmentVariantKey(other) ===
                                  currentVariantKey
                            );
                            return (
                              <option
                                key={warehouse._id}
                                value={warehouse._id}
                                disabled={duplicate}
                              >
                                {warehouse.name} · {warehouse.code}
                                {!warehouse.isActive ? " (inactive)" : ""}
                              </option>
                            );
                          })}
                        </select>
                        {selectedWarehouse && (
                          <span className="mt-1 flex items-start gap-1 text-[11px] leading-4 text-gray-500">
                            <FiMapPin className="mt-0.5 shrink-0" />
                            {selectedWarehouse.addressLine1},{" "}
                            {selectedWarehouse.city},{" "}
                            {selectedWarehouse.state}{" "}
                            {selectedWarehouse.postalCode}
                          </span>
                        )}
                      </label>

                      <label className="text-xs text-gray-400">
                        On-hand quantity
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={assignment.quantity}
                          onChange={(event) =>
                            updateAssignment(index, {
                              quantity: Number(event.target.value),
                            })
                          }
                          className="product-input mt-1"
                        />
                        <span className="mt-1 block text-[11px] text-gray-500">
                          {assignment.reservedQuantity ?? 0} reserved ·{" "}
                          {assignment.availableQuantity ??
                            assignment.quantity} available
                        </span>
                      </label>

                      <button
                        type="button"
                        disabled={
                          assignment.quantity > 0 ||
                          (!assignment.isNew &&
                            (assignment.initialQuantity ?? 0) > 0)
                        }
                        onClick={() =>
                          onChange(
                            assignments.filter(
                              (_, assignmentIndex) =>
                                assignmentIndex !== index
                            )
                          )
                        }
                        title={
                          assignment.quantity > 0 ||
                          (!assignment.isNew &&
                            (assignment.initialQuantity ?? 0) > 0)
                            ? "Set quantity to zero and save before removing this assignment."
                            : "Remove assignment"
                        }
                        className="inline-flex items-center justify-center gap-1 self-end rounded-lg border border-white/10 px-3 py-2 text-sm text-red-300 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <FiTrash2 /> Remove
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={addAssignment}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-200 hover:bg-white/5"
                >
                  <FiPlus /> Add warehouse assignment
                </button>
                {form.hasVariants && (
                  <span className="text-xs text-gray-500">
                    Totals:{" "}
                    {variants
                      .map(
                        (variant) =>
                          `${getVariantLabel(variant)}: ${
                            totalsByVariant.get(variantKey(variant)) ?? 0
                          }`
                      )
                      .join(" · ")}
                  </span>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

export default WarehouseInventoryFields;
