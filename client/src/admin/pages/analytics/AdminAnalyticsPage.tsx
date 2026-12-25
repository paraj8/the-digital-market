import {
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  FiAlertCircle,
  FiArchive,
  FiBarChart2,
  FiBox,
  FiCalendar,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiDownload,
  FiDollarSign,
  FiInfo,
  FiPackage,
  FiRefreshCw,
  FiShoppingBag,
  FiTrendingDown,
  FiTrendingUp,
  FiUsers,
} from "react-icons/fi";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  downloadAdminAnalyticsReport,
  type AnalyticsExportReport,
  type AnalyticsFilters,
} from "../../api/adminAnalyticsApi";
import {
  useAdminAnalyticsCustomers,
  useAdminAnalyticsDashboard,
  useAdminAnalyticsOrders,
  useAdminAnalyticsProducts,
} from "../../hooks/useAdminAnalytics";
import { useAllActiveAdminWarehouses } from "../../hooks/useAdminWarehouses";
import { useCategories } from "../../../user/features/categories/hooks/useCategories";
import { formatOrderReference } from "../orders/orderFormatters";

type AnalyticsTab = "overview" | "products" | "customers" | "orders";
type DatePreset =
  | "7-days"
  | "30-days"
  | "90-days"
  | "this-month"
  | "last-month"
  | "this-year"
  | "custom";

const dateOnly = (date: Date) => date.toISOString().slice(0, 10);

const getInitialDateRange = () => {
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 29);
  return { from: dateOnly(start), to: dateOnly(end) };
};

const formatCurrency = (value: number | null | undefined) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value ?? 0);

const formatNumber = (value: number | null | undefined) =>
  new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 0,
  }).format(value ?? 0);

const formatDate = (value: string | null | undefined) => {
  if (!value) return "No orders";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);
};

const titleCase = (value: string) =>
  value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

const fieldClassName =
  "min-h-10 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-gray-200 outline-none transition focus:border-violet-500";

const panelClassName =
  "rounded-2xl border border-white/10 bg-slate-900/70";

function MetricCard({
  label,
  value,
  detail,
  icon,
  change,
}: {
  label: string;
  value: string;
  detail: string;
  icon: ReactNode;
  change?: number | null;
}) {
  const changeIsPositive = change !== null && change !== undefined && change >= 0;
  return (
    <article className={`${panelClassName} p-4 sm:p-5`}>
      <div className="flex items-start justify-between gap-3">
        <div className="rounded-xl bg-violet-500/10 p-3 text-violet-300">
          {icon}
        </div>
        {change !== undefined && change !== null ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium ${
              changeIsPositive
                ? "bg-emerald-500/10 text-emerald-300"
                : "bg-rose-500/10 text-rose-300"
            }`}
          >
            {changeIsPositive ? <FiTrendingUp /> : <FiTrendingDown />}
            {Math.abs(change).toFixed(1)}%
          </span>
        ) : null}
      </div>
      <p className="mt-4 text-sm text-gray-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-white">
        {value}
      </p>
      <p className="mt-1 text-xs text-gray-500">{detail}</p>
    </article>
  );
}

function Panel({
  title,
  subtitle,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`${panelClassName} min-w-0 ${className}`}>
      <div className="border-b border-white/5 px-5 py-4 sm:px-6">
        <h2 className="font-semibold text-white">{title}</h2>
        {subtitle ? (
          <p className="mt-1 text-sm text-gray-400">{subtitle}</p>
        ) : null}
      </div>
      <div className="p-4 sm:p-6">{children}</div>
    </section>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex min-h-32 items-center justify-center rounded-xl border border-dashed border-white/10 px-4 text-center text-sm text-gray-500">
      {message}
    </div>
  );
}

function TablePagination({
  page,
  totalPages,
  total,
  onChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  onChange: (page: number) => void;
}) {
  return (
    <div className="flex flex-col gap-3 border-t border-white/5 px-4 py-3 text-sm text-gray-400 sm:flex-row sm:items-center sm:justify-between">
      <span>{formatNumber(total)} records</span>
      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <span>
          Page {page} of {Math.max(totalPages, 1)}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => onChange(page - 1)}
            className="rounded-lg border border-white/10 p-2 text-gray-300 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FiChevronLeft />
          </button>
          <button
            type="button"
            aria-label="Next page"
            disabled={page >= totalPages}
            onClick={() => onChange(page + 1)}
            className="rounded-lg border border-white/10 p-2 text-gray-300 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FiChevronRight />
          </button>
        </div>
      </div>
    </div>
  );
}

function LoadingPanel() {
  return (
    <div className={`${panelClassName} animate-pulse p-6`}>
      <div className="h-5 w-48 rounded bg-white/10" />
      <div className="mt-6 h-64 rounded-xl bg-white/5" />
    </div>
  );
}

function AdminAnalyticsPage() {
  const [filters, setFilters] = useState<AnalyticsFilters>(() => ({
    ...getInitialDateRange(),
    compare: true,
    granularity: "auto",
  }));
  const [datePreset, setDatePreset] = useState<DatePreset>("30-days");
  const [productSearchInput, setProductSearchInput] = useState("");
  const [customerSearchInput, setCustomerSearchInput] = useState("");
  const [selectedReport, setSelectedReport] =
    useState<AnalyticsExportReport>("revenue");
  const [activeTab, setActiveTab] = useState<AnalyticsTab>("overview");
  const [page, setPage] = useState(1);
  const [exportingFormat, setExportingFormat] = useState<
    "csv" | "xlsx" | null
  >(null);
  const [exportError, setExportError] = useState("");

  const dashboardQuery = useAdminAnalyticsDashboard(filters);
  const productsQuery = useAdminAnalyticsProducts(
    filters,
    page,
    activeTab === "products"
  );
  const customersQuery = useAdminAnalyticsCustomers(
    filters,
    page,
    activeTab === "customers"
  );
  const ordersQuery = useAdminAnalyticsOrders(
    filters,
    page,
    activeTab === "orders"
  );
  const categoriesQuery = useCategories();
  const warehousesQuery = useAllActiveAdminWarehouses();

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setPage(1);
      setFilters((current) => ({
        ...current,
        productSearch: productSearchInput.trim() || undefined,
      }));
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [productSearchInput]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setPage(1);
      setFilters((current) => ({
        ...current,
        customerSearch: customerSearchInput.trim() || undefined,
      }));
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [customerSearchInput]);

  const dashboard = dashboardQuery.data;
  const categories = categoriesQuery.data ?? [];
  const warehouses = warehousesQuery.data ?? [];

  const setFilter = <K extends keyof AnalyticsFilters>(
    key: K,
    value: AnalyticsFilters[K] | ""
  ) => {
    setPage(1);
    setFilters((current) => ({
      ...current,
      [key]: value === "" ? undefined : value,
    }));
  };

  const applyDatePreset = (preset: DatePreset) => {
    setDatePreset(preset);
    if (preset === "custom") return;
    const end = new Date();
    const start = new Date(end);

    if (preset === "7-days") start.setUTCDate(start.getUTCDate() - 6);
    if (preset === "30-days") start.setUTCDate(start.getUTCDate() - 29);
    if (preset === "90-days") start.setUTCDate(start.getUTCDate() - 89);
    if (preset === "this-month") start.setUTCDate(1);
    if (preset === "last-month") {
      start.setUTCDate(1);
      start.setUTCMonth(start.getUTCMonth() - 1);
      end.setUTCDate(0);
    }
    if (preset === "this-year") {
      start.setUTCMonth(0, 1);
    }
    setPage(1);
    setFilters((current) => ({
      ...current,
      from: dateOnly(start),
      to: dateOnly(end),
    }));
  };

  const exportReport = async (format: "csv" | "xlsx") => {
    setExportingFormat(format);
    setExportError("");
    try {
      const blob = await downloadAdminAnalyticsReport(
        selectedReport,
        format,
        filters
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `analytics-${selectedReport}-${filters.from}-to-${filters.to}.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      setExportError("The report could not be exported. Please try again.");
    } finally {
      setExportingFormat(null);
    }
  };

  const chartData = useMemo(
    () =>
      dashboard?.revenueTrend.comparison.map((period) => ({
        label: period.label,
        currentSales: period.current?.paidMerchandiseSales ?? 0,
        previousSales: period.previous?.paidMerchandiseSales ?? 0,
      })) ?? [],
    [dashboard?.revenueTrend.comparison]
  );

  const pageError = dashboardQuery.error
    ? dashboardQuery.error instanceof Error
      ? dashboardQuery.error.message
      : "Analytics could not be loaded."
    : "";

  const tabs: Array<{ key: AnalyticsTab; label: string }> = [
    { key: "overview", label: "Overview" },
    { key: "products", label: "Products" },
    { key: "customers", label: "Customers" },
    { key: "orders", label: "Orders" },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-violet-300">
            <FiBarChart2 />
            <span className="text-sm font-medium">Store performance</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold text-white sm:text-3xl">
            Analytics
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-gray-400">
            Explore sales, order, customer, product, payment, and inventory
            performance using recorded store data.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="analytics-export-report">
            Export report
          </label>
          <select
            id="analytics-export-report"
            value={selectedReport}
            onChange={(event) =>
              setSelectedReport(event.target.value as AnalyticsExportReport)
            }
            className={`${fieldClassName} w-auto min-w-40`}
          >
            <option value="revenue">Revenue</option>
            <option value="orders">Orders</option>
            <option value="products">Products</option>
            <option value="categories">Categories</option>
            <option value="customers">Customers</option>
            <option value="payments">Payments</option>
            <option value="inventory">Inventory</option>
            <option value="financial">Financial availability</option>
            <option value="coupons">Coupons</option>
          </select>
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => void exportReport("csv")}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/10 px-3 text-sm text-gray-200 transition hover:bg-white/5 disabled:opacity-50"
          >
            {exportingFormat === "csv" ? (
              <FiRefreshCw className="animate-spin" />
            ) : (
              <FiDownload />
            )}
            CSV
          </button>
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => void exportReport("xlsx")}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-violet-600 px-3 text-sm font-medium text-white transition hover:bg-violet-500 disabled:opacity-50"
          >
            {exportingFormat === "xlsx" ? (
              <FiRefreshCw className="animate-spin" />
            ) : (
              <FiDownload />
            )}
            XLSX
          </button>
        </div>
      </header>

      <section className={`${panelClassName} p-4 sm:p-5`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-200">
            <FiCalendar className="text-violet-300" />
            Reporting filters
          </div>
          <button
            type="button"
            onClick={() => void dashboardQuery.refetch()}
            className="inline-flex items-center gap-2 rounded-lg px-2 py-1 text-xs text-gray-400 transition hover:bg-white/5 hover:text-white"
          >
            <FiRefreshCw />
            Refresh data
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="space-y-1.5 text-xs text-gray-400">
            Period
            <select
              value={datePreset}
              onChange={(event) =>
                applyDatePreset(event.target.value as DatePreset)
              }
              className={fieldClassName}
            >
              <option value="7-days">Last 7 days</option>
              <option value="30-days">Last 30 days</option>
              <option value="90-days">Last 90 days</option>
              <option value="this-month">This month</option>
              <option value="last-month">Last month</option>
              <option value="this-year">This year</option>
              <option value="custom">Custom range</option>
            </select>
          </label>
          <label className="space-y-1.5 text-xs text-gray-400">
            From (UTC)
            <input
              type="date"
              value={filters.from}
              onChange={(event) => {
                setDatePreset("custom");
                setFilter("from", event.target.value);
              }}
              className={fieldClassName}
            />
          </label>
          <label className="space-y-1.5 text-xs text-gray-400">
            To (UTC)
            <input
              type="date"
              value={filters.to}
              onChange={(event) => {
                setDatePreset("custom");
                setFilter("to", event.target.value);
              }}
              className={fieldClassName}
            />
          </label>
          <label className="space-y-1.5 text-xs text-gray-400">
            Chart interval
            <select
              value={filters.granularity}
              onChange={(event) =>
                setFilter(
                  "granularity",
                  event.target.value as AnalyticsFilters["granularity"]
                )
              }
              className={fieldClassName}
            >
              <option value="auto">Automatic</option>
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
              <option value="year">Yearly</option>
            </select>
          </label>
          <label className="space-y-1.5 text-xs text-gray-400">
            Category
            <select
              value={filters.categoryId ?? ""}
              onChange={(event) => setFilter("categoryId", event.target.value)}
              className={fieldClassName}
            >
              <option value="">All categories</option>
              {categories.map((category) => (
                <option key={category._id} value={category._id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-xs text-gray-400">
            Warehouse
            <select
              value={filters.warehouseId ?? ""}
              onChange={(event) => setFilter("warehouseId", event.target.value)}
              className={fieldClassName}
            >
              <option value="">All active warehouses</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse._id} value={warehouse._id}>
                  {warehouse.name} ({warehouse.code})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-xs text-gray-400">
            Product search
            <input
              type="search"
              value={productSearchInput}
              onChange={(event) => setProductSearchInput(event.target.value)}
              placeholder="Product name or SKU"
              className={fieldClassName}
            />
          </label>
          <label className="space-y-1.5 text-xs text-gray-400">
            Order status
            <select
              value={filters.orderStatus ?? ""}
              onChange={(event) => setFilter("orderStatus", event.target.value)}
              className={fieldClassName}
            >
              <option value="">All order statuses</option>
              {[
                "pending",
                "confirmed",
                "processing",
                "shipped",
                "delivered",
                "cancelled",
              ].map((status) => (
                <option key={status} value={status}>
                  {titleCase(status)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-xs text-gray-400">
            Payment provider
            <select
              value={filters.paymentProvider ?? ""}
              onChange={(event) =>
                setFilter("paymentProvider", event.target.value)
              }
              className={fieldClassName}
            >
              <option value="">All providers</option>
              <option value="CashFree">CashFree</option>
              <option value="Razorpay">Razorpay</option>
            </select>
          </label>
          <label className="flex min-h-10 items-center gap-2 self-end rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-gray-300">
            <input
              type="checkbox"
              checked={filters.compare}
              onChange={(event) => setFilter("compare", event.target.checked)}
              className="accent-violet-500"
            />
            Compare previous period
          </label>
        </div>
        {exportError ? (
          <p role="alert" className="mt-3 text-sm text-rose-300">
            {exportError}
          </p>
        ) : null}
        {categoriesQuery.isError || warehousesQuery.isError ? (
          <p role="status" className="mt-3 text-xs text-amber-300">
            Some filter options could not be loaded. Other analytics remain
            available.
          </p>
        ) : null}
      </section>

      {pageError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-xl border border-rose-400/20 bg-rose-400/5 p-4 text-sm text-rose-200"
        >
          <span className="inline-flex items-center gap-2">
            <FiAlertCircle />
            {pageError}
          </span>
          <button
            type="button"
            onClick={() => void dashboardQuery.refetch()}
            className="rounded-lg border border-rose-300/20 px-3 py-1.5 hover:bg-rose-300/10"
          >
            Retry
          </button>
        </div>
      ) : null}

      {dashboardQuery.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className={`${panelClassName} h-36 animate-pulse bg-slate-900/60`}
            />
          ))}
        </div>
      ) : dashboard ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Paid merchandise sales"
              value={formatCurrency(
                dashboard.metrics.paidMerchandiseSales.value
              )}
              detail="Paid order subtotal less recorded discounts"
              icon={<FiDollarSign size={19} />}
              change={
                dashboard.metrics.paidMerchandiseSales.changePercent
              }
            />
            <MetricCard
              label="Orders"
              value={formatNumber(dashboard.metrics.totalOrders.value)}
              detail={`${formatNumber(
                dashboard.metrics.paidOrders.value
              )} currently marked paid`}
              icon={<FiShoppingBag size={19} />}
              change={dashboard.metrics.totalOrders.changePercent}
            />
            <MetricCard
              label="Average order value"
              value={formatCurrency(
                dashboard.metrics.averageOrderValue.value
              )}
              detail="Paid merchandise sales per paid order"
              icon={<FiBarChart2 size={19} />}
              change={dashboard.metrics.averageOrderValue.changePercent}
            />
            <MetricCard
              label="Units sold"
              value={formatNumber(dashboard.metrics.unitsSold)}
              detail="Paid, non-cancelled order quantities"
              icon={<FiPackage size={19} />}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="New customers"
              value={formatNumber(dashboard.customerAnalytics.newCustomers)}
              detail="Customer accounts registered in this period"
              icon={<FiUsers size={19} />}
            />
            <MetricCard
              label="Repeat buyers"
              value={formatNumber(dashboard.customerAnalytics.repeatBuyers)}
              detail="More than one paid order in this period"
              icon={<FiTrendingUp size={19} />}
            />
            <MetricCard
              label="Refunded orders"
              value={formatNumber(dashboard.orderAnalytics.refundedOrders)}
              detail="Count only; refund amounts are unavailable"
              icon={<FiRefreshCw size={19} />}
            />
            <MetricCard
              label="Active customers"
              value={formatNumber(dashboard.customerAnalytics.active)}
              detail={`${formatNumber(
                dashboard.customerAnalytics.total
              )} non-deleted customer accounts`}
              icon={<FiCheckCircle size={19} />}
            />
          </div>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
            <Panel
              title="Revenue overview"
              subtitle={`Paid merchandise sales by ${dashboard.period.granularity} · UTC order creation date`}
            >
              {chartData.length ? (
                <div className="h-72 min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={chartData}
                      margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient
                          id="analyticsRevenueFill"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor="#8b5cf6"
                            stopOpacity={0.35}
                          />
                          <stop
                            offset="95%"
                            stopColor="#8b5cf6"
                            stopOpacity={0.02}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        stroke="#ffffff12"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: "#94a3b8", fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        minTickGap={18}
                      />
                      <YAxis
                        width={76}
                        tick={{ fill: "#94a3b8", fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(value: number) =>
                          `₹${formatNumber(value)}`
                        }
                      />
                      <Tooltip
                        contentStyle={{
                          background: "#0f172a",
                          border: "1px solid #ffffff1a",
                          borderRadius: 12,
                          color: "#e2e8f0",
                        }}
                        formatter={(value) =>
                          formatCurrency(Number(value ?? 0))
                        }
                      />
                      {filters.compare ? (
                        <Legend
                          wrapperStyle={{ color: "#cbd5e1", fontSize: 12 }}
                        />
                      ) : null}
                      <Area
                        type="monotone"
                        dataKey="currentSales"
                        name="Current period"
                        stroke="#8b5cf6"
                        strokeWidth={2.5}
                        fill="url(#analyticsRevenueFill)"
                        activeDot={{ r: 4 }}
                      />
                      {filters.compare ? (
                        <Area
                          type="monotone"
                          dataKey="previousSales"
                          name="Previous period"
                          stroke="#64748b"
                          strokeWidth={2}
                          strokeDasharray="5 5"
                          fill="transparent"
                          activeDot={{ r: 3 }}
                        />
                      ) : null}
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState message="No revenue data is available for this period." />
              )}
            </Panel>

            <Panel
              title="Order status"
              subtitle={`${formatNumber(
                dashboard.orderAnalytics.totalOrders
              )} orders in the selected scope`}
            >
              {dashboard.orderAnalytics.statuses.length ? (
                <div className="h-72 min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={dashboard.orderAnalytics.statuses.map((item) => ({
                        status: titleCase(item._id),
                        count: item.count,
                      }))}
                      layout="vertical"
                      margin={{ top: 0, right: 12, left: 4, bottom: 0 }}
                    >
                      <CartesianGrid
                        stroke="#ffffff12"
                        horizontal={false}
                      />
                      <XAxis
                        type="number"
                        tick={{ fill: "#94a3b8", fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="status"
                        width={88}
                        tick={{ fill: "#cbd5e1", fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "#0f172a",
                          border: "1px solid #ffffff1a",
                          borderRadius: 12,
                        }}
                      />
                      <Bar
                        dataKey="count"
                        name="Orders"
                        fill="#7c3aed"
                        radius={[0, 5, 5, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState message="No orders match the selected filters." />
              )}
            </Panel>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Panel
              title="Revenue, discounts, and refunds"
              subtitle="Financial amounts use stored order totals and payment states."
            >
              <div className="space-y-3">
                {[
                  {
                    label: "Gross merchandise sales",
                    value: dashboard.financial.grossMerchandiseSales,
                    detail: "Paid and refunded orders, before discounts",
                  },
                  {
                    label: "Recorded discounts",
                    value: dashboard.financial.recordedDiscounts,
                    detail: "Coupon and additional discounts recorded",
                  },
                  {
                    label: "Paid merchandise sales",
                    value: dashboard.financial.paidMerchandiseSales,
                    detail: "Currently paid orders, after recorded discounts",
                  },
                  {
                    label: "Paid transaction volume",
                    value: dashboard.financial.paidTransactionVolume,
                    detail: "Total order amount, including stored tax/shipping",
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex flex-col gap-1 rounded-xl bg-slate-950/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-sm text-gray-200">{item.label}</p>
                      <p className="text-xs text-gray-500">{item.detail}</p>
                    </div>
                    <p className="font-semibold text-white">
                      {formatCurrency(item.value)}
                    </p>
                  </div>
                ))}
                <div className="rounded-xl border border-amber-400/15 bg-amber-400/5 px-4 py-3 text-sm text-amber-100">
                  {dashboard.financial.note} Refund amount and net revenue after
                  refunds cannot be calculated from current records.
                </div>
              </div>
            </Panel>

            <Panel
              title="Customers and repeat purchasing"
              subtitle="Customer counts exclude staff, administrators, and deleted accounts."
            >
              <div className="grid grid-cols-2 gap-3">
                {[
                  ["Total customers", dashboard.customerAnalytics.total],
                  ["Blocked customers", dashboard.customerAnalytics.blocked],
                  ["Paid buyers", dashboard.customerAnalytics.buyers],
                  [
                    "Repeat purchase rate",
                    `${dashboard.customerAnalytics.repeatPurchaseRate.toFixed(1)}%`,
                  ],
                  [
                    "Average lifetime value",
                    formatCurrency(
                      dashboard.customerAnalytics.averageLifetimeValue
                    ),
                  ],
                ].map(([label, value]) => (
                  <div
                    key={String(label)}
                    className="rounded-xl bg-slate-950/70 p-4"
                  >
                    <p className="text-xs text-gray-500">{label}</p>
                    <p className="mt-1 text-xl font-semibold text-white">
                      {typeof value === "number" &&
                      label !== "Repeat purchase rate"
                        ? formatNumber(value)
                        : value}
                    </p>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-xs leading-5 text-gray-500">
                Repeat buyer means a customer with more than one order
                currently marked paid during this date range. Customer spend
                reports use paid order totals, including stored tax and
                shipping.
              </p>
              {dashboard.customerAnalytics.registrations.length ? (
                <div className="mt-5 h-40 min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dashboard.customerAnalytics.registrations}>
                      <CartesianGrid
                        stroke="#ffffff12"
                        vertical={false}
                        strokeDasharray="3 3"
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: "#94a3b8", fontSize: 10 }}
                        tickLine={false}
                        axisLine={false}
                        minTickGap={16}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: "#94a3b8", fontSize: 10 }}
                        tickLine={false}
                        axisLine={false}
                        width={32}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "#0f172a",
                          border: "1px solid #ffffff1a",
                          borderRadius: 12,
                        }}
                      />
                      <Bar
                        dataKey="count"
                        name="Registrations"
                        fill="#06b6d4"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : null}
            </Panel>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Panel
              title="Top products"
              subtitle="Paid, non-cancelled product sales after proportional discounts."
            >
              {dashboard.productAnalytics.topProducts.length ? (
                <div className="space-y-2">
                  {dashboard.productAnalytics.topProducts.map(
                    (product, index) => (
                      <div
                        key={product._id}
                        className="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-white/[0.03]"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-sm font-semibold text-violet-300">
                          {index + 1}
                        </span>
                        {product.image ? (
                          <img
                            src={product.image}
                            alt=""
                            className="h-10 w-10 shrink-0 rounded-lg bg-slate-800 object-cover"
                          />
                        ) : (
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-gray-500">
                            <FiBox />
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-white">
                            {product.title}
                          </p>
                          <p className="truncate text-xs text-gray-500">
                            {product.categoryName} · {formatNumber(product.unitsSold)} units
                          </p>
                        </div>
                        <p className="shrink-0 text-sm font-semibold text-gray-200">
                          {formatCurrency(product.netSales)}
                        </p>
                      </div>
                    )
                  )}
                  {dashboard.productAnalytics.noSalesCount ? (
                    <p className="border-t border-white/5 pt-3 text-xs text-gray-500">
                      {formatNumber(dashboard.productAnalytics.noSalesCount)}{" "}
                      products had no recorded sales in this period.
                    </p>
                  ) : null}
                  {dashboard.productAnalytics.lowProducts.length ? (
                    <div className="border-t border-white/5 pt-3">
                      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">
                        Lowest sales
                      </p>
                      <div className="space-y-2">
                        {dashboard.productAnalytics.lowProducts.map(
                          (product) => (
                            <div
                              key={product._id}
                              className="flex items-center justify-between gap-3 text-xs"
                            >
                              <span className="truncate text-gray-300">
                                {product.title}
                              </span>
                              <span className="shrink-0 text-gray-500">
                                {formatNumber(product.unitsSold)} units
                              </span>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : (
                <EmptyState message="No products match the selected filters." />
              )}
            </Panel>

            <Panel
              title="Category performance"
              subtitle="Uses each product's current category; historical category snapshots are not stored."
            >
              {dashboard.categoryAnalytics.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-left text-sm">
                    <thead className="text-xs uppercase tracking-wide text-gray-500">
                      <tr>
                        <th className="pb-3 font-medium">Category</th>
                        <th className="pb-3 text-right font-medium">Units</th>
                        <th className="pb-3 text-right font-medium">Orders</th>
                        <th className="pb-3 text-right font-medium">Sales</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {dashboard.categoryAnalytics.slice(0, 8).map((item) => (
                        <tr key={item._id} className="text-gray-300">
                          <td className="py-3">
                            <div className="font-medium text-white">
                              {item.name}
                            </div>
                            <div className="text-xs text-gray-500">
                              {item.contributionPercent.toFixed(1)}% of matched
                              category sales
                            </div>
                          </td>
                          <td className="py-3 text-right">
                            {formatNumber(item.unitsSold)}
                          </td>
                          <td className="py-3 text-right">
                            {formatNumber(item.orderCount)}
                          </td>
                          <td className="py-3 text-right font-medium text-white">
                            {formatCurrency(item.netSales)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState message="No categorized product sales match this period." />
              )}
            </Panel>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Panel
              title="Inventory overview"
              subtitle={`${formatNumber(
                dashboard.inventoryAnalytics.activeWarehouseCount
              )} active warehouse(s); stock totals show on-hand, reserved, and
                available units. Valuations use available stock and current
                prices.`}
            >
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {[
                  ["On-hand units", dashboard.inventoryAnalytics.onHandStockUnits],
                  ["Available units", dashboard.inventoryAnalytics.availableStockUnits],
                  ["Reserved units", dashboard.inventoryAnalytics.reservedStockUnits],
                  ["Low-stock items", dashboard.inventoryAnalytics.lowStockItems],
                  ["Out of stock", dashboard.inventoryAnalytics.outOfStockItems],
                  [
                    "Current selling value",
                    formatCurrency(
                      dashboard.inventoryAnalytics.currentSellingValue
                    ),
                  ],
                  [
                    "Recorded cost value",
                    formatCurrency(dashboard.inventoryAnalytics.recordedCostValue),
                  ],
                ].map(([label, value]) => (
                  <div
                    key={String(label)}
                    className="rounded-xl bg-slate-950/70 p-3"
                  >
                    <p className="text-xs text-gray-500">{label}</p>
                    <p className="mt-1 font-semibold text-white">
                      {typeof value === "number" &&
                      label !== "Recorded cost value"
                        ? formatNumber(value)
                        : value}
                    </p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs text-gray-500">
                Recorded cost value covers {formatNumber(
                  dashboard.inventoryAnalytics.costCoveredUnits
                )} units with a current cost value above zero. Legacy stock is
                shown as unassigned.
              </p>
              <div className="mt-5 space-y-3">
                {dashboard.inventoryAnalytics.stockByWarehouse.map((row) => {
                  const total =
                    dashboard.inventoryAnalytics.availableStockUnits;
                  const share = total
                    ? (row.availableUnits / total) * 100
                    : 0;
                  return (
                    <div key={row.warehouseId ?? "legacy"}>
                      <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                        <span className="truncate text-gray-300">{row.name}</span>
                        <span className="shrink-0 text-gray-400">
                          {formatNumber(row.units)} on hand ·{" "}
                          {formatNumber(row.availableUnits)} available ·{" "}
                          {formatNumber(row.reservedUnits)} reserved
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-violet-500"
                          style={{ width: `${Math.min(share, 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              {!dashboard.inventoryAnalytics.stockByWarehouse.length ? (
                <p className="mt-4 text-sm text-gray-500">
                  No active warehouse inventory is recorded.
                </p>
              ) : null}
              {dashboard.inventoryAnalytics.adjustments.length ? (
                <div className="mt-5 border-t border-white/5 pt-4">
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">
                    Inventory adjustments in this period
                  </p>
                  <div className="space-y-2">
                    {dashboard.inventoryAnalytics.adjustments.map(
                      (adjustment) => (
                        <div
                          key={adjustment._id}
                          className="flex items-center justify-between gap-3 text-xs"
                        >
                          <span className="text-gray-300">
                            {titleCase(adjustment._id)}
                          </span>
                          <span className="text-gray-500">
                            {formatNumber(adjustment.adjustments)} changes ·{" "}
                            {formatNumber(adjustment.changedUnits)} units
                          </span>
                        </div>
                      )
                    )}
                  </div>
                </div>
              ) : null}
            </Panel>

            <Panel
              title="Payments and data availability"
              subtitle="Payment metrics count one order per payment outcome; attempts are not stored."
            >
              <div className="mb-5 rounded-xl bg-slate-950/70 p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-gray-300">
                    Recorded payment success rate
                  </span>
                  <span className="text-lg font-semibold text-white">
                    {dashboard.paymentAnalytics.successRate.toFixed(1)}%
                  </span>
                </div>
                <p className="mt-1 text-xs text-gray-500">
                  Paid or refunded orders divided by all orders in the selected
                  scope.
                </p>
              </div>
              <div className="space-y-2">
                {dashboard.paymentAnalytics.providers.length ? (
                  dashboard.paymentAnalytics.providers.map((provider) => (
                    <div
                      key={provider._id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/5 px-3 py-2 text-sm"
                    >
                      <span className="text-gray-200">{provider._id}</span>
                      <span className="text-gray-500">
                        {formatNumber(provider.paidOrders)} paid /{" "}
                        {formatNumber(provider.orderCount)} orders
                      </span>
                      <span className="font-medium text-white">
                        {formatCurrency(provider.paidVolume)}
                      </span>
                    </div>
                  ))
                ) : (
                  <EmptyState message="No payment records match these filters." />
                )}
              </div>
              <div className="mt-5 space-y-2 border-t border-white/5 pt-4">
                {dashboard.capabilities
                  .filter((capability) => !capability.available)
                  .map((capability) => (
                    <div
                      key={capability.key}
                      className="flex gap-2 text-xs leading-5 text-gray-400"
                    >
                      <FiInfo className="mt-0.5 shrink-0 text-amber-300" />
                      <span>
                        <strong className="font-medium text-gray-200">
                          {titleCase(capability.key)} unavailable:
                        </strong>{" "}
                        {capability.reason}
                      </span>
                    </div>
                  ))}
              </div>
            </Panel>
          </div>

          <Panel
            title="Coupon performance"
            subtitle="Recorded coupon discounts on currently paid, non-cancelled orders."
          >
            {dashboard.couponAnalytics.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="pb-3 font-medium">Coupon</th>
                      <th className="pb-3 text-right font-medium">Paid uses</th>
                      <th className="pb-3 text-right font-medium">Customers</th>
                      <th className="pb-3 text-right font-medium">Discounts</th>
                      <th className="pb-3 text-right font-medium">Order volume</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {dashboard.couponAnalytics.slice(0, 8).map((coupon) => (
                      <tr key={coupon._id} className="text-gray-300">
                        <td className="py-3 font-medium text-white">
                          {coupon.code}
                        </td>
                        <td className="py-3 text-right">
                          {formatNumber(coupon.paidUses)}
                        </td>
                        <td className="py-3 text-right">
                          {formatNumber(coupon.customerCount)}
                        </td>
                        <td className="py-3 text-right">
                          {formatCurrency(coupon.recordedCouponDiscounts)}
                        </td>
                        <td className="py-3 text-right font-medium text-white">
                          {formatCurrency(coupon.paidTransactionVolume)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState message="No coupon usage is recorded for paid orders in this period." />
            )}
          </Panel>

          {dashboard.insights.length ? (
            <Panel title="Data-backed highlights">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {dashboard.insights.map((insight) => (
                  <div
                    key={insight.title}
                    className={`rounded-xl border p-4 ${
                      insight.type === "positive"
                        ? "border-emerald-400/15 bg-emerald-400/5"
                        : insight.type === "warning"
                          ? "border-amber-400/15 bg-amber-400/5"
                          : "border-white/10 bg-slate-950/50"
                    }`}
                  >
                    <p className="text-sm font-medium text-white">
                      {insight.title}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-gray-400">
                      {insight.detail}
                    </p>
                  </div>
                ))}
              </div>
            </Panel>
          ) : null}
        </>
      ) : !pageError ? (
        <EmptyState message="No analytics data is available." />
      ) : null}

      <section className={`${panelClassName} overflow-hidden`}>
        <div className="flex flex-wrap gap-2 border-b border-white/5 px-4 pt-4 sm:px-6">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setActiveTab(tab.key);
                setPage(1);
              }}
              className={`rounded-t-lg border-b-2 px-3 py-2 text-sm transition ${
                activeTab === tab.key
                  ? "border-violet-400 text-white"
                  : "border-transparent text-gray-400 hover:text-gray-200"
              }`}
            >
              {tab.label} report
            </button>
          ))}
        </div>
        {activeTab === "overview" ? (
          <div className="p-5 text-sm text-gray-400 sm:px-6">
            Use the tabs to inspect paginated product, customer, and order
            reports. The current filters apply to each report and export.
          </div>
        ) : null}
        {activeTab === "products" ? (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
              <div>
                <h2 className="font-semibold text-white">Product report</h2>
                <p className="mt-1 text-xs text-gray-500">
                  Includes products with zero sales and variant-level units.
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs text-gray-400">
                Sort
                <select
                  value={filters.productSort ?? "revenueDesc"}
                  onChange={(event) =>
                    setFilter(
                      "productSort",
                      event.target.value as AnalyticsFilters["productSort"]
                    )
                  }
                  className={`${fieldClassName} w-auto`}
                >
                  <option value="revenueDesc">Highest sales</option>
                  <option value="unitsDesc">Most units</option>
                  <option value="unitsAsc">Fewest units</option>
                  <option value="nameAsc">Name A–Z</option>
                </select>
              </label>
            </div>
            {productsQuery.isLoading ? (
              <div className="px-4 pb-5 sm:px-6">
                <LoadingPanel />
              </div>
            ) : productsQuery.isError ? (
              <div role="alert" className="px-5 py-8 text-sm text-rose-300">
                Product report could not be loaded.{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => void productsQuery.refetch()}
                >
                  Retry
                </button>
              </div>
            ) : productsQuery.data?.data.length ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead className="bg-slate-950/60 text-xs uppercase tracking-wide text-gray-500">
                      <tr>
                        <th className="px-4 py-3 font-medium sm:px-6">Product</th>
                        <th className="px-4 py-3 font-medium">Category</th>
                        <th className="px-4 py-3 text-right font-medium">Units</th>
                        <th className="px-4 py-3 text-right font-medium">Orders</th>
                        <th className="px-4 py-3 text-right font-medium">Sales</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {productsQuery.data.data.map((product) => (
                        <tr key={product._id} className="text-gray-300">
                          <td className="px-4 py-3 sm:px-6">
                            <p className="font-medium text-white">
                              {product.title}
                            </p>
                            <p className="text-xs text-gray-500">
                              {product.sku}
                              {product.variantSales.length
                                ? ` · ${product.variantSales.length} sold variants`
                                : ""}
                            </p>
                          </td>
                          <td className="px-4 py-3">{product.categoryName}</td>
                          <td className="px-4 py-3 text-right">
                            {formatNumber(product.unitsSold)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {formatNumber(product.orderCount)}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-white">
                            {formatCurrency(product.netSales)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  page={page}
                  totalPages={productsQuery.data.pagination.totalPages}
                  total={productsQuery.data.pagination.total}
                  onChange={setPage}
                />
              </>
            ) : (
              <div className="px-4 pb-5 sm:px-6">
                <EmptyState message="No products match the selected period and filters." />
              </div>
            )}
          </div>
        ) : null}
        {activeTab === "customers" ? (
          <div>
            <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div>
                <h2 className="font-semibold text-white">Customer report</h2>
                <p className="mt-1 text-xs text-gray-500">
                  Paid order totals include recorded tax and shipping.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="sr-only" htmlFor="analytics-customer-status">
                  Customer status
                </label>
                <input
                  type="search"
                  aria-label="Search customers by name, email, or phone"
                  value={customerSearchInput}
                  onChange={(event) =>
                    setCustomerSearchInput(event.target.value)
                  }
                  placeholder="Search customers"
                  className={`${fieldClassName} w-auto min-w-40`}
                />
                <select
                  id="analytics-customer-status"
                  value={filters.customerStatus ?? "all"}
                  onChange={(event) =>
                    setFilter(
                      "customerStatus",
                      event.target.value as AnalyticsFilters["customerStatus"]
                    )
                  }
                  className={`${fieldClassName} w-auto`}
                >
                  <option value="all">All account statuses</option>
                  <option value="active">Active</option>
                  <option value="blocked">Blocked</option>
                </select>
                <label className="sr-only" htmlFor="analytics-customer-orders">
                  Customer order filter
                </label>
                <select
                  id="analytics-customer-orders"
                  value={filters.orderPresence ?? "all"}
                  onChange={(event) =>
                    setFilter(
                      "orderPresence",
                      event.target.value as AnalyticsFilters["orderPresence"]
                    )
                  }
                  className={`${fieldClassName} w-auto`}
                >
                  <option value="all">All customers</option>
                  <option value="withOrders">With paid orders</option>
                  <option value="withoutOrders">Without paid orders</option>
                </select>
                <label className="sr-only" htmlFor="analytics-customer-sort">
                  Sort customers
                </label>
                <select
                  id="analytics-customer-sort"
                  value={filters.customerSort ?? "newest"}
                  onChange={(event) =>
                    setFilter(
                      "customerSort",
                      event.target.value as AnalyticsFilters["customerSort"]
                    )
                  }
                  className={`${fieldClassName} w-auto`}
                >
                  <option value="highestSpend">Highest spend</option>
                  <option value="mostOrders">Most orders</option>
                  <option value="newest">Newest</option>
                  <option value="oldest">Oldest</option>
                  <option value="nameAsc">Name A–Z</option>
                  <option value="nameDesc">Name Z–A</option>
                </select>
              </div>
            </div>
            {customersQuery.isLoading ? (
              <div className="px-4 pb-5 sm:px-6">
                <LoadingPanel />
              </div>
            ) : customersQuery.isError ? (
              <div role="alert" className="px-5 py-8 text-sm text-rose-300">
                Customer report could not be loaded.{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => void customersQuery.refetch()}
                >
                  Retry
                </button>
              </div>
            ) : customersQuery.data?.data.length ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="bg-slate-950/60 text-xs uppercase tracking-wide text-gray-500">
                      <tr>
                        <th className="px-4 py-3 font-medium sm:px-6">Customer</th>
                        <th className="px-4 py-3 font-medium">Registered</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 text-right font-medium">Orders</th>
                        <th className="px-4 py-3 text-right font-medium">Paid order total</th>
                        <th className="px-4 py-3 font-medium">Last order</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {customersQuery.data.data.map((customer) => (
                        <tr key={customer._id} className="text-gray-300">
                          <td className="px-4 py-3 sm:px-6">
                            <p className="font-medium text-white">
                              {customer.fullName}
                            </p>
                            <p className="text-xs text-gray-500">
                              {customer.email}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            {formatDate(customer.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-full px-2 py-1 text-xs ${
                                customer.isBlocked
                                  ? "bg-rose-400/10 text-rose-300"
                                  : "bg-emerald-400/10 text-emerald-300"
                              }`}
                            >
                              {customer.isBlocked ? "Blocked" : "Active"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {formatNumber(customer.periodOrderCount)}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-white">
                            {formatCurrency(customer.periodSpend)}
                          </td>
                          <td className="px-4 py-3">
                            {formatDate(customer.lastOrderAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  page={page}
                  totalPages={customersQuery.data.pagination.totalPages}
                  total={customersQuery.data.pagination.total}
                  onChange={setPage}
                />
              </>
            ) : (
              <div className="px-4 pb-5 sm:px-6">
                <EmptyState message="No customers match the selected period and filters." />
              </div>
            )}
          </div>
        ) : null}
        {activeTab === "orders" ? (
          <div>
            <div className="px-4 py-4 sm:px-6">
              <h2 className="font-semibold text-white">Order report</h2>
              <p className="mt-1 text-xs text-gray-500">
                Dates use order creation time (UTC); payment settlement time is
                not stored.
              </p>
            </div>
            {ordersQuery.isLoading ? (
              <div className="px-4 pb-5 sm:px-6">
                <LoadingPanel />
              </div>
            ) : ordersQuery.isError ? (
              <div role="alert" className="px-5 py-8 text-sm text-rose-300">
                Order report could not be loaded.{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => void ordersQuery.refetch()}
                >
                  Retry
                </button>
              </div>
            ) : ordersQuery.data?.data.length ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <thead className="bg-slate-950/60 text-xs uppercase tracking-wide text-gray-500">
                      <tr>
                        <th className="px-4 py-3 font-medium sm:px-6">Order</th>
                        <th className="px-4 py-3 font-medium">Customer</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Payment</th>
                        <th className="px-4 py-3 text-right font-medium">Units</th>
                        <th className="px-4 py-3 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {ordersQuery.data.data.map((order) => (
                        <tr key={order._id} className="text-gray-300">
                          <td className="px-4 py-3 sm:px-6">
                            <p className="font-medium text-white">
                              {formatOrderReference(order._id)}
                            </p>
                            <p className="text-xs text-gray-500">
                              {formatDate(order.createdAt)}
                            </p>
                          </td>
                          <td className="px-4 py-3">{order.customerName}</td>
                          <td className="px-4 py-3">
                            {titleCase(order.orderStatus)}
                          </td>
                          <td className="px-4 py-3">
                            <p>{titleCase(order.paymentStatus)}</p>
                            <p className="text-xs text-gray-500">
                              {order.paymentProvider ?? "Provider unavailable"}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {formatNumber(order.matchedQuantity)}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-white">
                            {formatCurrency(order.totalAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  page={page}
                  totalPages={ordersQuery.data.pagination.totalPages}
                  total={ordersQuery.data.pagination.total}
                  onChange={setPage}
                />
              </>
            ) : (
              <div className="px-4 pb-5 sm:px-6">
                <EmptyState message="No orders match the selected period and filters." />
              </div>
            )}
          </div>
        ) : null}
      </section>

      {!dashboardQuery.isLoading && !dashboardQuery.isError && !dashboard ? (
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <FiArchive />
          <span>Analytics will appear when matching store data is available.</span>
        </div>
      ) : null}
      <span className="sr-only">
        <FiInfo />
      </span>
    </div>
  );
}

export default AdminAnalyticsPage;
