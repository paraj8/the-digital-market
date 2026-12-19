import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  getAdminReturnCases,
  type WarehouseReturnFilters,
  type WarehouseReturnStatus,
} from "../../api/adminReturnApi";
import { useAllAdminWarehouses } from "../../hooks/useAdminWarehouses";
import ReturnCaseOperations from "./ReturnCaseOperations";

const STATUSES: { value: WarehouseReturnStatus | ""; label: string }[] = [
  { value: "", label: "All return statuses" },
  { value: "rto_initiated", label: "RTO initiated" },
  { value: "return_in_transit", label: "Return in transit" },
  { value: "received", label: "Received" },
  { value: "inspection_pending", label: "Inspection pending" },
  { value: "inspection_completed", label: "Inspection completed" },
  { value: "inventory_adjustment_pending", label: "Inventory adjustment pending" },
  { value: "refund_review", label: "Refund review" },
  { value: "completed", label: "Completed" },
  { value: "reconciliation_required", label: "Reconciliation required" },
];

const filterClass =
  "rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white";

function AdminReturnsPage() {
  const [filters, setFilters] = useState<WarehouseReturnFilters>({
    page: 1,
    limit: 20,
    search: "",
    status: "",
    warehouseId: "",
    dateFrom: "",
    dateTo: "",
  });
  const [expandedCaseId, setExpandedCaseId] = useState<string | null>(null);
  const returnsQuery = useQuery({
    queryKey: ["admin-return-cases", filters],
    queryFn: () => getAdminReturnCases(filters),
  });
  const warehousesQuery = useAllAdminWarehouses();
  const result = returnsQuery.data?.data;
  const cases = result?.cases ?? [];
  const pagination = result?.pagination;

  const updateFilter = <K extends keyof WarehouseReturnFilters>(
    key: K,
    value: WarehouseReturnFilters[K]
  ) => setFilters((current) => ({ ...current, [key]: value, page: 1 }));

  return (
    <main className="space-y-5 p-3 sm:p-6">
      <header>
        <h1 className="text-2xl font-semibold text-white">Returns and RTO</h1>
        <p className="mt-1 max-w-3xl text-sm text-gray-400">
          Admin-recorded return receipt and inspection remain separate from courier tracking, order status, inventory, and refunds.
        </p>
      </header>

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Return in transit", result?.counts.returnInTransit],
          ["Awaiting receipt", result?.counts.awaitingReceipt],
          ["Awaiting inspection", result?.counts.awaitingInspection],
          ["Inventory pending", result?.counts.inventoryAdjustmentPending],
          ["Refund review", result?.counts.refundReview],
          ["Completed", result?.counts.completed],
        ].map(([label, count]) => (
          <div key={String(label)} className="rounded-xl border border-white/10 bg-slate-900/60 p-3">
            <p className="text-xs text-gray-500">{label}</p>
            <p className="mt-1 text-xl font-semibold text-white">{count ?? "—"}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-2 rounded-xl border border-white/10 bg-slate-900/60 p-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-xs text-gray-400">
          Search order ID or AWB
          <input
            className={`${filterClass} mt-1 w-full`}
            value={filters.search ?? ""}
            onChange={(event) => updateFilter("search", event.target.value)}
            placeholder="Order ID or AWB"
          />
        </label>
        <label className="text-xs text-gray-400">
          Warehouse
          <select
            className={`${filterClass} mt-1 w-full`}
            value={filters.warehouseId ?? ""}
            onChange={(event) => updateFilter("warehouseId", event.target.value)}
          >
            <option value="">All warehouses</option>
            {(warehousesQuery.data ?? []).map((warehouse) => (
              <option key={warehouse._id} value={warehouse._id}>
                {warehouse.name} ({warehouse.code})
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-gray-400">
          Return status
          <select
            className={`${filterClass} mt-1 w-full`}
            value={filters.status ?? ""}
            onChange={(event) =>
              updateFilter("status", event.target.value as WarehouseReturnStatus | "")
            }
          >
            {STATUSES.map((status) => (
              <option key={status.value} value={status.value}>{status.label}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-gray-400">
          From date
          <input
            className={`${filterClass} mt-1 w-full`}
            type="date"
            value={filters.dateFrom ?? ""}
            onChange={(event) => updateFilter("dateFrom", event.target.value)}
          />
        </label>
        <label className="text-xs text-gray-400">
          To date
          <input
            className={`${filterClass} mt-1 w-full`}
            type="date"
            value={filters.dateTo ?? ""}
            onChange={(event) => updateFilter("dateTo", event.target.value)}
          />
        </label>
      </section>

      {result && !result.inventoryRestorationEnabled && (
        <p role="status" className="break-all rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-100">
          {result.inventoryRestorationDisabledReason}
        </p>
      )}
      {returnsQuery.isLoading && <p role="status" className="text-sm text-gray-400">Loading return cases…</p>}
      {returnsQuery.isError && <p role="alert" className="text-sm text-red-300">Return cases could not be loaded.</p>}

      {!returnsQuery.isLoading && !returnsQuery.isError && (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-white/10 md:block">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-900 text-xs uppercase text-gray-500">
                <tr>
                  <th className="p-3">Order / AWB</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Warehouse</th>
                  <th className="p-3">Updated</th>
                  <th className="p-3">Case</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((returnCase) => (
                  <tr key={returnCase._id} className="border-t border-white/5 text-gray-300">
                    <td className="p-3">
                      <Link className="text-violet-300 hover:underline" to={`/admin/orders?orderId=${returnCase.order}`}>
                        {returnCase.order}
                      </Link>
                      <p className="mt-1 break-all text-xs text-gray-500">{returnCase.sourceAwb || returnCase.sourceShipment}</p>
                    </td>
                    <td className="p-3 capitalize">{returnCase.status.replace(/_/g, " ")}</td>
                    <td className="p-3">{returnCase.receivingWarehouseSnapshot?.warehouseName ?? "Not received"}</td>
                    <td className="p-3">{new Date(returnCase.updatedAt).toLocaleDateString()}</td>
                    <td className="p-3">
                      <button
                        className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white"
                        aria-expanded={expandedCaseId === returnCase._id}
                        onClick={() => setExpandedCaseId(expandedCaseId === returnCase._id ? null : returnCase._id)}
                      >
                        {expandedCaseId === returnCase._id ? "Close" : "Open case"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 md:hidden">
            {cases.map((returnCase) => (
              <article key={returnCase._id} className="space-y-3 rounded-xl border border-white/10 bg-slate-900/60 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link className="break-all text-xs text-violet-300" to={`/admin/orders?orderId=${returnCase.order}`}>{returnCase.order}</Link>
                    <p className="mt-1 break-all text-xs text-gray-500">AWB {returnCase.sourceAwb || "unavailable"}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-slate-800 px-2 py-1 text-[10px] capitalize text-gray-300">{returnCase.status.replace(/_/g, " ")}</span>
                </div>
                <p className="text-xs text-gray-400">Receiving: {returnCase.receivingWarehouseSnapshot?.warehouseName ?? "Not received"}</p>
                <button
                  className="w-full rounded-lg border border-white/10 px-3 py-2 text-xs text-white"
                  aria-expanded={expandedCaseId === returnCase._id}
                  onClick={() => setExpandedCaseId(expandedCaseId === returnCase._id ? null : returnCase._id)}
                >
                  {expandedCaseId === returnCase._id ? "Close case" : "Open case"}
                </button>
              </article>
            ))}
          </div>

          {cases.length === 0 && <p className="rounded-xl border border-white/10 p-6 text-center text-sm text-gray-400">No return cases match these filters.</p>}
          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between text-sm text-gray-400">
              <span>Page {pagination.page} of {pagination.totalPages} · {pagination.total} cases</span>
              <div className="flex gap-2">
                <button className="rounded border border-white/10 px-3 py-2 disabled:opacity-40" disabled={pagination.page <= 1} onClick={() => setFilters((current) => ({ ...current, page: Math.max(1, (current.page ?? 1) - 1) }))}>Previous</button>
                <button className="rounded border border-white/10 px-3 py-2 disabled:opacity-40" disabled={pagination.page >= pagination.totalPages} onClick={() => setFilters((current) => ({ ...current, page: (current.page ?? 1) + 1 }))}>Next</button>
              </div>
            </div>
          )}
          {expandedCaseId && (
            <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3 sm:p-5">
              {cases
                .filter((returnCase) => returnCase._id === expandedCaseId)
                .map((returnCase) => (
                  <ReturnCaseOperations
                    key={returnCase._id}
                    returnCase={returnCase}
                    inventoryRestorationEnabled={result?.inventoryRestorationEnabled ?? false}
                    inventoryRestorationDisabledReason={result?.inventoryRestorationDisabledReason ?? null}
                    onUpdated={() => setExpandedCaseId(returnCase._id)}
                  />
                ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}

export default AdminReturnsPage;
