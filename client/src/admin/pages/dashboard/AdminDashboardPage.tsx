import {
  FiBox,
  FiDollarSign,
  FiShoppingBag,
  FiTrendingUp,
  FiUsers,
} from "react-icons/fi";
import { useAdminDashboard } from "../../hooks/useAdminDashboard";
import DashboardInventorySection from "./components/DashboardInventorySection";
import DashboardPanel from "./components/DashboardPanel";
import DashboardStatusSummary from "./components/DashboardStatusSummary";
import {
  DashboardQuickActions,
  TodayActivity,
} from "./components/DashboardOperations";
import {
  RecentActivity,
  RecentCustomers,
  RecentOrders,
} from "./components/DashboardRecentSections";
import StatCard from "./components/StatCard";
import { formatDashboardDate, formatInr } from "./components/dashboardUtils";

function DashboardLoading() {
  return (
    <div className="space-y-5" aria-label="Loading business dashboard">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => (
          <div
            key={index}
            className="h-36 animate-pulse rounded-2xl border border-white/10 bg-slate-900/70"
          />
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="h-64 animate-pulse rounded-2xl border border-white/10 bg-slate-900/70" />
        <div className="h-64 animate-pulse rounded-2xl border border-white/10 bg-slate-900/70" />
      </div>
      <div className="h-72 animate-pulse rounded-2xl border border-white/10 bg-slate-900/70" />
    </div>
  );
}

function AdminDashboardPage() {
  const dashboardQuery = useAdminDashboard();
  const dashboard = dashboardQuery.data;
  const storedUser = localStorage.getItem("user");
  const adminUser = storedUser
    ? (JSON.parse(storedUser) as { role?: string })
    : null;
  const isAdmin = adminUser?.role === "admin";

  if (dashboardQuery.isLoading) {
    return <DashboardLoading />;
  }

  if (dashboardQuery.isError || !dashboard) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-red-500/20 bg-red-500/10 p-6 text-center"
      >
        <h1 className="text-lg font-semibold text-white">
          Business dashboard unavailable
        </h1>
        <p className="mt-2 text-sm text-red-200">
          We couldn’t load the latest operational data.
        </p>
        <button
          type="button"
          onClick={() => void dashboardQuery.refetch()}
          className="mt-4 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
        >
          Retry
        </button>
      </div>
    );
  }

  const { overview, inventory } = dashboard;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-violet-300">
            Business operations
          </p>
          <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-gray-400">
            Current activity, fulfilment status and operational alerts.
          </p>
        </div>
        <p className="text-xs text-gray-500">
          Today: {formatDashboardDate(dashboard.generatedAt)} · UTC
        </p>
      </header>

      <section
        aria-label="Business overview"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"
      >
        <StatCard
          title="Total revenue"
          value={formatInr(overview.revenue.total)}
          icon={FiDollarSign}
          description={`Today ${formatInr(overview.revenue.today)} · This month ${formatInr(overview.revenue.month)}`}
          href="/admin/analytics"
        />
        <StatCard
          title="Total orders"
          value={overview.orders.total.toLocaleString("en-IN")}
          icon={FiShoppingBag}
          color="text-blue-400"
          description={`Today ${overview.orders.today} · Pending ${overview.orders.pending} · Needs attention ${overview.orders.requiringAttention}`}
          href={isAdmin ? "/admin/orders" : undefined}
        />
        <StatCard
          title="Total customers"
          value={overview.customers.total.toLocaleString("en-IN")}
          icon={FiUsers}
          color="text-emerald-400"
          description={`${overview.customers.newToday.toLocaleString("en-IN")} registered today`}
          href={isAdmin ? "/admin/customers" : undefined}
        />
        <StatCard
          title="Total products"
          value={overview.products.totalProducts.toLocaleString("en-IN")}
          icon={FiBox}
          color="text-amber-400"
          description={`${overview.products.activeProducts} active · ${overview.products.inactiveProducts} inactive · ${overview.products.outOfStockProducts} out of stock`}
          href="/admin/products"
        />
        <StatCard
          title="Average order value"
          value={formatInr(overview.averageOrderValue)}
          icon={FiTrendingUp}
          color="text-violet-400"
          description="Paid merchandise sales ÷ paid orders"
          href="/admin/analytics"
        />
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <TodayActivity
          orders={overview.orders}
          customers={overview.customers}
          revenue={overview.revenue}
          isAdmin={isAdmin}
        />
        <DashboardPanel
          title="Operational attention"
          description="Orders currently awaiting payment or fulfilment follow-up."
          href={isAdmin ? "/admin/orders" : undefined}
          actionLabel={isAdmin ? "Review orders" : undefined}
        >
          <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
            <div>
              <p className="text-sm text-gray-400">Orders requiring attention</p>
              <p className="mt-2 text-3xl font-semibold text-amber-300">
                {overview.orders.requiringAttention.toLocaleString("en-IN")}
              </p>
            </div>
            <div>
              <p className="text-sm text-gray-400">Active warehouses</p>
              <p className="mt-2 text-2xl font-semibold text-white">
                {inventory.activeWarehouses.toLocaleString("en-IN")}
              </p>
            </div>
            <div>
              <p className="text-sm text-gray-400">New customers today</p>
              <p className="mt-2 text-2xl font-semibold text-white">
                {overview.customers.newToday.toLocaleString("en-IN")}
              </p>
            </div>
          </div>
          <p className="mt-4 text-xs text-gray-500">
            Attention count includes pending/failed payments and paid orders in
            pending or confirmed fulfilment states.
          </p>
        </DashboardPanel>
      </div>

      <DashboardStatusSummary orders={overview.orders} isAdmin={isAdmin} />
      <DashboardInventorySection inventory={inventory} />
      <RecentOrders orders={dashboard.recentOrders} isAdmin={isAdmin} />

      <div className="grid gap-5 xl:grid-cols-2">
        <RecentCustomers customers={overview.customers.recent} isAdmin={isAdmin} />
        <RecentActivity
          activities={dashboard.recentActivity}
          isAdmin={isAdmin}
        />
      </div>

      <DashboardQuickActions isAdmin={isAdmin} />
      <p className="pb-2 text-xs text-gray-500">
        Revenue is paid merchandise subtotal less recorded discounts, using
        order creation time as in Analytics. Refund amounts and payment
        settlement timestamps are not stored.
      </p>
    </div>
  );
}

export default AdminDashboardPage;
