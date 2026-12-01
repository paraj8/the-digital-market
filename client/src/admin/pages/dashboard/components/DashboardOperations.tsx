import { Link } from "react-router-dom";
import {
  FiArchive,
  FiBarChart2,
  FiBox,
  FiLayers,
  FiMapPin,
  FiShoppingBag,
  FiUsers,
} from "react-icons/fi";
import type { AdminDashboardData } from "../../../api/adminDashboardApi";
import DashboardPanel from "./DashboardPanel";
import { formatCount, formatInr } from "./dashboardUtils";

const QUICK_ACTIONS = [
  {
    label: "Add product",
    description: "Create a product listing",
    href: "/admin/products?create=true",
    icon: FiBox,
    adminOnly: false,
  },
  {
    label: "Add category",
    description: "Organize your catalogue",
    href: "/admin/categories?create=true",
    icon: FiLayers,
    adminOnly: true,
  },
  {
    label: "Add warehouse",
    description: "Manage fulfilment locations",
    href: "/admin/warehouses?create=true",
    icon: FiMapPin,
    adminOnly: false,
  },
  {
    label: "View orders",
    description: "Review and process orders",
    href: "/admin/orders",
    icon: FiShoppingBag,
    adminOnly: true,
  },
  {
    label: "Manage customers",
    description: "Review customer accounts",
    href: "/admin/customers",
    icon: FiUsers,
    adminOnly: true,
  },
  {
    label: "Manage inventory",
    description: "Check stock and adjustments",
    href: "/admin/inventory",
    icon: FiArchive,
    adminOnly: false,
  },
  {
    label: "View analytics",
    description: "Explore historical performance",
    href: "/admin/analytics",
    icon: FiBarChart2,
    adminOnly: false,
  },
];

function TodayActivity({
  orders,
  customers,
  revenue,
  isAdmin,
}: {
  orders: AdminDashboardData["overview"]["orders"];
  customers: AdminDashboardData["overview"]["customers"];
  revenue: AdminDashboardData["overview"]["revenue"];
  isAdmin: boolean;
}) {
  const items: Array<{ label: string; value: string; href?: string }> = [
    { label: "Orders received", value: formatCount(orders.today) },
    { label: "Paid orders created today", value: formatCount(orders.paidToday) },
    {
      label: "Paid revenue · orders created today",
      value: formatInr(revenue.today),
    },
    {
      label: "Pending payments",
      value: formatCount(orders.pendingPaymentToday),
      href: isAdmin ? "/admin/orders?paymentStatus=pending" : undefined,
    },
    {
      label: "Cancelled orders",
      value: formatCount(orders.cancelledToday),
      href: isAdmin ? "/admin/orders?status=cancelled" : undefined,
    },
    { label: "New customers", value: formatCount(customers.newToday) },
  ];

  return (
    <DashboardPanel
      title="Today's business"
      description="Orders created today (UTC); payment figures use each order's current payment status."
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((item) => {
          const content = (
            <>
              <span className="text-sm text-gray-400">{item.label}</span>
              <span className="mt-2 block text-xl font-semibold text-white">
                {item.value}
              </span>
            </>
          );
          const className =
            "rounded-xl border border-white/5 bg-slate-950/60 p-4";
          return item.href ? (
            <Link
              key={item.label}
              to={item.href}
              className={`${className} transition hover:border-violet-500/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400`}
            >
              {content}
            </Link>
          ) : (
            <div key={item.label} className={className}>
              {content}
            </div>
          );
        })}
      </div>
    </DashboardPanel>
  );
}

function DashboardQuickActions({ isAdmin }: { isAdmin: boolean }) {
  return (
    <DashboardPanel
      title="Quick actions"
      description="Shortcuts to everyday admin tasks."
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {QUICK_ACTIONS.filter(
          (action) => isAdmin || !action.adminOnly
        ).map(({ label, description, href, icon: Icon }) => (
          <Link
            key={label}
            to={href}
            className="flex items-start gap-3 rounded-xl border border-white/5 bg-slate-950/60 p-4 transition hover:border-violet-500/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
          >
            <span className="rounded-lg bg-violet-500/10 p-2 text-violet-300">
              <Icon aria-hidden="true" size={18} />
            </span>
            <span>
              <span className="block text-sm font-medium text-white">
                {label}
              </span>
              <span className="mt-1 block text-xs text-gray-500">
                {description}
              </span>
            </span>
          </Link>
        ))}
      </div>
    </DashboardPanel>
  );
}

export { DashboardQuickActions, TodayActivity };
