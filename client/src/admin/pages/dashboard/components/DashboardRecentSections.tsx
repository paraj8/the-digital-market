import { Link } from "react-router-dom";
import {
  FiArchive,
  FiMapPin,
  FiShoppingBag,
  FiUsers,
} from "react-icons/fi";
import type {
  AdminDashboardData,
  DashboardActivity,
} from "../../../api/adminDashboardApi";
import DashboardPanel from "./DashboardPanel";
import {
  formatDashboardDate,
  formatInr,
  formatRelativeTime,
  statusBadgeClass,
} from "./dashboardUtils";

function StatusBadge({ value }: { value: string }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium capitalize ${statusBadgeClass(value)}`}
    >
      {value}
    </span>
  );
}

function RecentOrders({
  orders,
  isAdmin,
}: {
  orders: AdminDashboardData["recentOrders"];
  isAdmin: boolean;
}) {
  return (
    <DashboardPanel
      title="Recent orders"
      description="Latest orders received."
      href={isAdmin ? "/admin/orders" : undefined}
      actionLabel={isAdmin ? "View all orders" : undefined}
    >
      {orders.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-gray-400">
          No orders have been placed yet.
        </p>
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {orders.map((order) => (
              <article
                key={order._id}
                className="rounded-xl border border-white/5 bg-slate-950/60 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    {isAdmin ? (
                      <Link
                        to={`/admin/orders?orderId=${order._id}`}
                        className="font-medium text-violet-300 hover:text-violet-200"
                      >
                      #{order._id.slice(-8).toUpperCase()}
                      </Link>
                    ) : (
                      <span className="font-medium text-gray-300">
                        #{order._id.slice(-8).toUpperCase()}
                      </span>
                    )}
                    <p className="mt-1 text-sm text-gray-300">
                      {order.customerName}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-white">
                    {formatInr(order.totalAmount)}
                  </span>
                </div>
                <p className="mt-3 text-xs text-gray-500">
                  {formatDashboardDate(order.createdAt)}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <StatusBadge value={order.paymentStatus} />
                  <StatusBadge value={order.orderStatus} />
                </div>
              </article>
            ))}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-3 py-3 font-medium">Order</th>
                  <th className="px-3 py-3 font-medium">Customer</th>
                  <th className="px-3 py-3 font-medium">Date</th>
                  <th className="px-3 py-3 font-medium">Total</th>
                  <th className="px-3 py-3 font-medium">Payment</th>
                  <th className="px-3 py-3 font-medium">Order status</th>
                  <th className="px-3 py-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order._id} className="border-t border-white/5">
                    <td className="px-3 py-3 font-medium text-gray-200">
                      {isAdmin ? (
                        <Link
                          to={`/admin/orders?orderId=${order._id}`}
                          className="text-violet-300 hover:text-violet-200"
                        >
                          #{order._id.slice(-8).toUpperCase()}
                        </Link>
                      ) : (
                        `#${order._id.slice(-8).toUpperCase()}`
                      )}
                    </td>
                    <td className="px-3 py-3 text-gray-200">
                      {order.customerName}
                    </td>
                    <td className="px-3 py-3 text-gray-400">
                      {formatDashboardDate(order.createdAt)}
                    </td>
                    <td className="px-3 py-3 font-medium text-white">
                      {formatInr(order.totalAmount)}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge value={order.paymentStatus} />
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge value={order.orderStatus} />
                    </td>
                    <td className="px-3 py-3">
                      {isAdmin ? (
                        <Link
                          to={`/admin/orders?orderId=${order._id}`}
                          className="font-medium text-violet-300 hover:text-violet-200"
                        >
                          View
                        </Link>
                      ) : (
                        <span className="text-gray-600">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </DashboardPanel>
  );
}

function RecentCustomers({
  customers,
  isAdmin,
}: {
  customers: AdminDashboardData["overview"]["customers"]["recent"];
  isAdmin: boolean;
}) {
  return (
    <DashboardPanel
      title="New customers"
      description="Recently registered customer accounts."
      href={isAdmin ? "/admin/customers" : undefined}
      actionLabel={isAdmin ? "View all customers" : undefined}
    >
      {customers.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-gray-400">
          No customer registrations to show yet.
        </p>
      ) : (
        <div className="space-y-3">
          {customers.map((customer) => (
            <div
              key={customer._id}
              className="flex items-center justify-between gap-3 rounded-xl bg-slate-950/60 p-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                {customer.profileImage ? (
                  <img
                    src={customer.profileImage}
                    alt=""
                    className="h-10 w-10 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-violet-500/15 text-sm font-semibold text-violet-200">
                    {(customer.fullName || customer.email)
                      .slice(0, 1)
                      .toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">
                    {customer.fullName}
                  </p>
                  <p className="truncate text-xs text-gray-500">
                    {customer.email}
                  </p>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs text-gray-400">
                  {formatDashboardDate(customer.createdAt)}
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  {customer.totalOrders} orders
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </DashboardPanel>
  );
}

const ACTIVITY_ICONS = {
  order: FiShoppingBag,
  customer: FiUsers,
  inventory: FiArchive,
  warehouse: FiMapPin,
};

function RecentActivity({
  activities,
  isAdmin,
}: {
  activities: DashboardActivity[];
  isAdmin: boolean;
}) {
  return (
    <DashboardPanel
      title="Recent activity"
      description="Recorded order, customer, inventory and warehouse events."
    >
      {activities.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/10 p-8 text-center text-sm text-gray-400">
          No recent activity has been recorded.
        </p>
      ) : (
        <ol className="space-y-1">
          {activities.map((activity) => {
            const Icon = ACTIVITY_ICONS[activity.type];
            const canNavigate =
              isAdmin ||
              (activity.type !== "order" && activity.type !== "customer");
            const content = (
              <>
                <span className="mt-0.5 rounded-lg bg-violet-500/10 p-2 text-violet-300">
                  <Icon aria-hidden="true" size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-white">
                    {activity.title}
                  </span>
                  <span className="mt-1 block truncate text-xs text-gray-400">
                    {activity.description}
                  </span>
                </span>
                <time
                  dateTime={activity.createdAt}
                  title={formatDashboardDate(activity.createdAt)}
                  className="shrink-0 pt-1 text-xs text-gray-500"
                >
                  {formatRelativeTime(activity.createdAt)}
                </time>
              </>
            );
            return (
              <li key={activity.id}>
                {canNavigate ? (
                  <Link
                    to={activity.href}
                    className="flex gap-3 rounded-xl p-3 transition hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                  >
                    {content}
                  </Link>
                ) : (
                  <div className="flex gap-3 rounded-xl p-3">{content}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </DashboardPanel>
  );
}

export { RecentOrders, RecentCustomers, RecentActivity };
