import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { isAxiosError } from "axios";
import { FiAlertTriangle, FiBox, FiSearch, FiSliders } from "react-icons/fi";
import {
  useAllAdminWarehouses,
} from "../../hooks/useAdminWarehouses";
import {
  useAdjustAdminInventory,
  useAdminInventory,
  useAdminInventoryAdjustments,
} from "../../hooks/useAdminInventory";
import type {
  InventoryAdjustment,
  InventoryItem,
} from "../../api/adminInventoryApi";

const PAGE_SIZE = 20;

function getErrorMessage(error: unknown) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message ?? "Unable to update inventory.";
  }
  return error instanceof Error ? error.message : "Unable to update inventory.";
}

function AdjustmentDialog({
  item,
  isSaving,
  onClose,
  onSubmit,
}: {
  item: InventoryItem;
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (delta: number, reason: string) => Promise<void>;
}) {
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedDelta = Number(delta);
    if (!Number.isInteger(parsedDelta) || parsedDelta === 0) {
      setError("Enter a non-zero whole number. Use a negative number to reduce stock.");
      return;
    }
    if (
      item.quantity + parsedDelta <
      (item.reservedQuantity ?? 0)
    ) {
      setError("An adjustment cannot reduce inventory below reserved stock.");
      return;
    }
    setError("");
    try {
      await onSubmit(parsedDelta, reason.trim());
    } catch (submitError) {
      setError(getErrorMessage(submitError));
    }
  };

  const variantLabel = item.variant?.attributes
    ? Object.entries(item.variant.attributes)
        .map(([name, value]) => `${name}: ${value}`)
        .join(" / ")
    : item.variant?.sku;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-950 p-5 shadow-2xl sm:p-7"
      >
        <h2 className="text-xl font-semibold text-white">Adjust stock</h2>
        <p className="mt-1 text-sm text-gray-400">
          {item.product.title}
          {variantLabel ? ` · ${variantLabel}` : ""}
        </p>
        <p className="mt-2 text-sm text-gray-300">
          {item.warehouse.name} ({item.warehouse.code}) · on hand{" "}
          <strong className="text-white">{item.quantity}</strong>, reserved{" "}
          <strong className="text-white">{item.reservedQuantity ?? 0}</strong>,
          available{" "}
          <strong className="text-white">
            {item.availableQuantity ?? item.quantity}
          </strong>
        </p>

        <label className="mt-5 block text-sm text-gray-300">
          Adjustment
          <input
            type="number"
            step="1"
            value={delta}
            onChange={(event) => setDelta(event.target.value)}
            placeholder="e.g. 10 or -3"
            required
            className="mt-1.5 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-white outline-none focus:border-violet-500"
          />
          <span className="mt-1 block text-xs text-gray-500">
            Positive adds stock; negative removes stock.
          </span>
        </label>

        <label className="mt-4 block text-sm text-gray-300">
          Reason (optional)
          <textarea
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            className="mt-1.5 w-full resize-y rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-white outline-none focus:border-violet-500"
          />
        </label>

        {error && (
          <p role="alert" className="mt-4 text-sm text-red-300">
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="rounded-lg border border-white/10 px-4 py-2 text-sm text-gray-300 hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
          >
            {isSaving ? "Saving…" : "Record adjustment"}
          </button>
        </div>
      </form>
    </div>
  );
}

function InventoryStatus({ item }: { item: InventoryItem }) {
  if (!item.warehouse.isActive) {
    return (
      <span className="rounded-full bg-gray-500/15 px-2.5 py-1 text-xs text-gray-300">
        Warehouse inactive
      </span>
    );
  }
  const availableQuantity = item.availableQuantity ?? item.quantity;
  if (availableQuantity === 0) {
    return (
      <span className="rounded-full bg-red-500/10 px-2.5 py-1 text-xs text-red-300">
        Out of stock
      </span>
    );
  }
  if (availableQuantity <= item.product.lowStockThreshold) {
    return (
      <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-xs text-amber-300">
        Low stock
      </span>
    );
  }
  return (
    <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300">
      In stock
    </span>
  );
}

function AdjustmentHistoryRow({
  adjustment,
}: {
  adjustment: InventoryAdjustment;
}) {
  const delta = adjustment.newQuantity - adjustment.previousQuantity;
  return (
    <tr className="border-t border-white/5">
      <td className="px-4 py-3 text-sm text-gray-200">
        <div>{adjustment.productTitle}</div>
        <div className="text-xs text-gray-500">
          {adjustment.variantSku || adjustment.productSku}
        </div>
      </td>
      <td className="px-4 py-3 text-sm text-gray-300">
        {adjustment.warehouseName}
      </td>
      <td className="px-4 py-3 text-sm text-gray-300">
        {adjustment.previousQuantity} → {adjustment.newQuantity}
        <span
          className={`ml-2 ${delta >= 0 ? "text-emerald-300" : "text-red-300"}`}
        >
          ({delta > 0 ? "+" : ""}
          {delta})
        </span>
      </td>
      <td className="px-4 py-3 text-sm text-gray-400">
        <div className="text-gray-300">
          {adjustment.adjustmentType.replace(/_/g, " ")}
        </div>
        {adjustment.reason && (
          <div className="mt-1 text-xs text-gray-500">
            {adjustment.reason}
          </div>
        )}
      </td>
      <td className="px-4 py-3 text-sm text-gray-400">
        {new Date(adjustment.createdAt).toLocaleString()}
      </td>
    </tr>
  );
}

function AdminInventoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedWarehouseId = searchParams.get("warehouseId") ?? "";
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const requestedStatus = searchParams.get("status");
  const [status, setStatus] = useState<
    "all" | "low-stock" | "out-of-stock"
  >(
    requestedStatus === "low-stock" || requestedStatus === "out-of-stock"
      ? requestedStatus
      : "all"
  );
  const [page, setPage] = useState(1);
  const [adjustmentsPage, setAdjustmentsPage] = useState(1);
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(null);
  const [pageError, setPageError] = useState("");
  const warehousesQuery = useAllAdminWarehouses("all");
  const inventoryQuery = useAdminInventory({
    warehouseId: selectedWarehouseId || undefined,
    search: debouncedSearch,
    status,
    page,
    limit: PAGE_SIZE,
  });
  const adjustmentQuery = useAdminInventoryAdjustments({
    warehouseId: selectedWarehouseId || undefined,
    page: adjustmentsPage,
    limit: 20,
  });
  const adjustmentMutation = useAdjustAdminInventory();
  const inventory = inventoryQuery.data?.data ?? [];
  const pagination = inventoryQuery.data?.pagination;
  const adjustments = adjustmentQuery.data?.data ?? [];
  const adjustmentPagination = adjustmentQuery.data?.pagination;
  const warehouses = warehousesQuery.data ?? [];

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      250
    );
    return () => window.clearTimeout(timer);
  }, [search]);

  const submitAdjustment = async (delta: number, reason: string) => {
    if (!selectedItem) {
      return;
    }
    setPageError("");
    await adjustmentMutation.mutateAsync({
      productId: selectedItem.product._id,
      variantId: selectedItem.variantId,
      warehouseId: selectedItem.warehouse._id,
      delta,
      reason,
    });
    setSelectedItem(null);
  };

  const variantText = (item: InventoryItem) =>
    item.variant?.attributes
      ? Object.entries(item.variant.attributes)
          .map(([name, value]) => `${name}: ${value}`)
          .join(" / ")
      : item.variant?.sku ?? "";

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-white">Inventory</h1>
        <p className="mt-1 text-sm text-gray-400">
          Inspect stock by product, variant and warehouse. Adjustments are
          validated and audited.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-white/10 bg-slate-900/70 p-4">
          <p className="text-xs uppercase tracking-wide text-gray-500">
            Matching assignments
          </p>
          <p className="mt-2 text-2xl font-semibold text-white">
            {inventoryQuery.isLoading ? "—" : pagination?.total ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/70 p-4">
          <p className="text-xs uppercase tracking-wide text-gray-500">
            Active warehouses
          </p>
          <p className="mt-2 text-2xl font-semibold text-white">
            {warehouses.filter((warehouse) => warehouse.isActive).length}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/70 p-4">
          <p className="text-xs uppercase tracking-wide text-gray-500">
            Alert filter
          </p>
          <p className="mt-2 text-sm font-medium text-amber-300">
            {status === "all"
              ? "All stock levels"
              : status === "low-stock"
                ? "Low stock"
                : "Out of stock"}
          </p>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px_220px]">
        <label className="relative">
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search product, SKU or warehouse"
            className="w-full rounded-lg border border-white/10 bg-slate-900 py-2.5 pl-10 pr-3 text-sm text-white outline-none focus:border-violet-500"
          />
        </label>
        <select
          value={selectedWarehouseId}
          onChange={(event) =>
            {
              setPage(1);
              setAdjustmentsPage(1);
              setSearchParams(
                event.target.value
                  ? { warehouseId: event.target.value }
                  : {},
                { replace: true }
              );
            }
          }
          className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white outline-none"
        >
          <option value="">All warehouses</option>
          {warehouses.map((warehouse) => (
            <option key={warehouse._id} value={warehouse._id}>
              {warehouse.name} · {warehouse.code}
              {!warehouse.isActive ? " (inactive)" : ""}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(event) =>
            {
              setPage(1);
              setStatus(
                event.target.value as "all" | "low-stock" | "out-of-stock"
              );
            }
          }
          className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white outline-none"
        >
          <option value="all">All stock</option>
          <option value="low-stock">Low stock</option>
          <option value="out-of-stock">Out of stock</option>
        </select>
      </div>

      {pageError && (
        <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">
          {pageError}
        </p>
      )}
      {inventoryQuery.isError && (
        <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">
          Unable to load inventory. Please try again.
        </p>
      )}
      {inventoryQuery.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }, (_, index) => (
            <div
              key={index}
              className="h-16 animate-pulse rounded-xl bg-slate-900/70"
            />
          ))}
        </div>
      ) : inventory.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 bg-slate-900/40 px-6 py-14 text-center">
          <FiBox className="mx-auto text-3xl text-gray-500" />
          <h2 className="mt-3 font-semibold text-white">No inventory found</h2>
          <p className="mt-1 text-sm text-gray-400">
            Assign a product to a warehouse or adjust the selected filters.
          </p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-white/10 lg:block">
            <table className="w-full min-w-[850px] text-left">
              <thead className="bg-white/[0.03] text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3">Product / variant</th>
                  <th className="px-4 py-3">Warehouse</th>
                  <th className="px-4 py-3">On hand / available</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {inventory.map((item) => (
                  <tr key={item._id} className="border-t border-white/5">
                    <td className="px-4 py-3">
                      <p className="font-medium text-white">{item.product.title}</p>
                      <p className="text-xs text-gray-500">
                        {variantText(item) || item.product.sku}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-300">
                      {item.warehouse.name}
                      <span className="ml-1 text-xs text-gray-500">
                        ({item.warehouse.code})
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm font-semibold text-white">
                      <div>{item.quantity} on hand</div>
                      <div className="text-xs font-normal text-gray-400">
                        {item.reservedQuantity ?? 0} reserved ·{" "}
                        {item.availableQuantity ?? item.quantity} available
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <InventoryStatus item={item} />
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500">
                      {new Date(item.updatedAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="rounded-lg border border-white/10 px-3 py-1.5 text-sm text-gray-200 hover:bg-white/5"
                      >
                        Adjust
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-3 lg:hidden">
            {inventory.map((item) => (
              <article
                key={item._id}
                className="rounded-xl border border-white/10 bg-slate-900/70 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-medium text-white">
                      {item.product.title}
                    </h2>
                    <p className="mt-1 text-xs text-gray-500">
                      {variantText(item) || item.product.sku}
                    </p>
                  </div>
                  <InventoryStatus item={item} />
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-white/5 pt-3">
                  <div>
                    <p className="text-xs text-gray-500">
                      {item.warehouse.name} · {item.warehouse.code}
                    </p>
                    <p className="mt-1 text-sm text-gray-300">
                      On hand: <strong className="text-white">{item.quantity}</strong>
                    </p>
                    <p className="text-xs text-gray-500">
                      Reserved: {item.reservedQuantity ?? 0} · Available:{" "}
                      {item.availableQuantity ?? item.quantity}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedItem(item)}
                    className="rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-200"
                  >
                    Adjust
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-white/10 pt-4 text-sm text-gray-400">
          <span>{pagination.total} inventory assignments</span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((current) => current - 1)}
              className="rounded-lg border border-white/10 px-3 py-2 text-gray-200 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((current) => current + 1)}
              className="rounded-lg border border-white/10 px-3 py-2 text-gray-200 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <FiSliders className="text-violet-300" />
          <h2 className="text-lg font-semibold text-white">
            Recent adjustment history
          </h2>
        </div>
        {adjustmentQuery.isError ? (
          <p role="alert" className="text-sm text-amber-300">
            Adjustment history is temporarily unavailable.
          </p>
        ) : adjustmentQuery.isLoading ? (
          <div className="space-y-2" role="status">
            {Array.from({ length: 3 }, (_, index) => (
              <div
                key={index}
                className="h-12 animate-pulse rounded-lg bg-slate-900/70"
              />
            ))}
            <span className="sr-only">Loading adjustment history…</span>
          </div>
        ) : adjustments.length === 0 ? (
          <p className="rounded-xl border border-white/10 bg-slate-900/50 p-4 text-sm text-gray-400">
            No adjustments have been recorded for this filter.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full min-w-[740px] text-left">
              <thead className="bg-white/[0.03] text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3">Product / SKU</th>
                  <th className="px-4 py-3">Warehouse</th>
                  <th className="px-4 py-3">Quantity</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {adjustments.map((adjustment) => (
                  <AdjustmentHistoryRow
                    key={adjustment._id}
                    adjustment={adjustment}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {adjustmentPagination &&
          adjustmentPagination.totalPages > 1 && (
            <div className="flex items-center justify-between text-sm text-gray-400">
              <span>
                {adjustmentPagination.total} stock adjustments
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={adjustmentsPage <= 1}
                  onClick={() =>
                    setAdjustmentsPage((current) => current - 1)
                  }
                  className="rounded-lg border border-white/10 px-3 py-2 text-gray-200 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={
                    adjustmentsPage >= adjustmentPagination.totalPages
                  }
                  onClick={() =>
                    setAdjustmentsPage((current) => current + 1)
                  }
                  className="rounded-lg border border-white/10 px-3 py-2 text-gray-200 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
      </section>

      {selectedItem && (
        <AdjustmentDialog
          item={selectedItem}
          isSaving={adjustmentMutation.isPending}
          onClose={() => {
            setPageError("");
            setSelectedItem(null);
          }}
          onSubmit={submitAdjustment}
        />
      )}
      {warehousesQuery.isError && (
        <p className="flex items-center gap-2 text-xs text-amber-300">
          <FiAlertTriangle /> Warehouse filter options could not be loaded.
        </p>
      )}
    </div>
  );
}

export default AdminInventoryPage;
