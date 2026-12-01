import { Link } from "react-router-dom";
import {
  FiAlertTriangle,
  FiArchive,
  FiMapPin,
  FiPackage,
} from "react-icons/fi";
import type {
  AdminDashboardData,
  DashboardInventoryAlert,
} from "../../../api/adminDashboardApi";
import DashboardPanel from "./DashboardPanel";
import {
  formatCount,
  formatRelativeTime,
  formatVariantLabel,
} from "./dashboardUtils";

function AlertList({
  title,
  alerts,
  status,
}: {
  title: string;
  alerts: DashboardInventoryAlert[];
  status: "low-stock" | "out-of-stock";
}) {
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        <Link
          to={`/admin/inventory?status=${status}`}
          className="text-xs font-medium text-violet-300 hover:text-violet-200"
        >
          View all
        </Link>
      </div>
      {alerts.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-gray-500">
          No {status === "low-stock" ? "low-stock" : "out-of-stock"} items.
        </p>
      ) : (
        <ul className="space-y-2">
          {alerts.map((alert) => (
            <li
              key={`${alert.productId}-${alert.variantId ?? "base"}`}
              className="rounded-xl border border-white/5 bg-slate-950/60 p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-100">
                    {alert.title}
                  </p>
                  <p className="mt-1 truncate text-xs text-gray-500">
                    {alert.variantId
                      ? formatVariantLabel(alert.attributes, alert.sku)
                      : alert.sku}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
                    status === "out-of-stock"
                      ? "bg-red-500/10 text-red-300"
                      : "bg-amber-500/10 text-amber-300"
                  }`}
                >
                  {alert.quantity} left
                </span>
              </div>
              <p className="mt-2 flex items-center gap-1.5 text-xs text-gray-500">
                <FiMapPin aria-hidden="true" />
                {alert.warehouses.length > 0
                  ? alert.warehouses
                      .map(
                        (warehouse) =>
                          `${warehouse.name} (${warehouse.quantity})`
                      )
                      .join(", ")
                  : alert.inventoryMode === "legacy"
                    ? "Legacy / unassigned stock"
                    : "No active warehouse assignment"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DashboardInventorySection({
  inventory,
}: {
  inventory: AdminDashboardData["inventory"];
}) {
  const recentAdjustments = inventory.recentAdjustments;
  return (
    <div className="space-y-5">
      <DashboardPanel
        title="Inventory and warehouses"
        description="Current stock uses the existing warehouse stock summary; legacy stock is shown separately."
        href="/admin/inventory"
        actionLabel="Manage inventory"
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: "Active warehouses",
              value: inventory.activeWarehouses,
              icon: FiMapPin,
            },
            {
              label: "Total stock units",
              value: inventory.totalStockUnits,
              icon: FiPackage,
            },
            {
              label: "Low-stock items",
              value: inventory.lowStockItems,
              icon: FiAlertTriangle,
            },
            {
              label: "Out-of-stock items",
              value: inventory.outOfStockItems,
              icon: FiArchive,
            },
          ].map(({ label, value, icon: Icon }) => (
            <div
              key={label}
              className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-slate-950/60 p-4"
            >
              <div>
                <p className="text-xs text-gray-400">{label}</p>
                <p className="mt-2 text-xl font-semibold text-white">
                  {formatCount(value)}
                </p>
              </div>
              <Icon aria-hidden="true" className="text-violet-300" size={20} />
            </div>
          ))}
        </div>
        {inventory.stockByWarehouse.length > 0 && (
          <div className="mt-5">
            <h3 className="mb-2 text-sm font-medium text-gray-300">
              Stock distribution
            </h3>
            <div className="flex flex-wrap gap-2">
              {inventory.stockByWarehouse.slice(0, 5).map((warehouse) => (
                <Link
                  key={warehouse.warehouseId ?? "legacy"}
                  to={
                    warehouse.warehouseId
                      ? `/admin/inventory?warehouseId=${warehouse.warehouseId}`
                      : "/admin/inventory"
                  }
                  className="rounded-full border border-white/10 bg-slate-950/60 px-3 py-1.5 text-xs text-gray-300 hover:border-violet-500/40"
                >
                  {warehouse.name}: {formatCount(warehouse.units)} units
                </Link>
              ))}
            </div>
          </div>
        )}
      </DashboardPanel>

      <div className="grid gap-5 xl:grid-cols-2">
        <DashboardPanel title="Inventory alerts">
          <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
            <AlertList
              title="Low stock"
              alerts={inventory.alerts.lowStock}
              status="low-stock"
            />
            <AlertList
              title="Out of stock"
              alerts={inventory.alerts.outOfStock}
              status="out-of-stock"
            />
          </div>
        </DashboardPanel>
        <DashboardPanel
          title="Recent inventory adjustments"
          description="Latest recorded stock changes."
          href="/admin/inventory"
          actionLabel="View inventory"
        >
          {recentAdjustments.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-gray-400">
              No inventory adjustments have been recorded.
            </p>
          ) : (
            <ul className="space-y-3">
              {recentAdjustments.map((adjustment) => (
                <li
                  key={adjustment._id}
                  className="flex items-start justify-between gap-3 border-b border-white/5 pb-3 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-200">
                      {adjustment.productTitle}
                    </p>
                    <p className="mt-1 truncate text-xs text-gray-500">
                      {adjustment.warehouseName} ·{" "}
                      {adjustment.adjustmentType.replace(/_/g, " ")}
                    </p>
                    <p className="mt-1 text-xs text-gray-500">
                      {adjustment.previousQuantity} → {adjustment.newQuantity}
                    </p>
                  </div>
                  <time
                    dateTime={adjustment.createdAt}
                    className="shrink-0 text-xs text-gray-500"
                  >
                    {formatRelativeTime(adjustment.createdAt)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </DashboardPanel>
      </div>
    </div>
  );
}

export default DashboardInventorySection;
