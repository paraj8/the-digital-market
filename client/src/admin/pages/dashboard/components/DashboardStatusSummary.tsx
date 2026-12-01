import { Link } from "react-router-dom";
import {
  FiCheckCircle,
  FiClock,
  FiPackage,
  FiTruck,
  FiXCircle,
} from "react-icons/fi";
import type { IconType } from "react-icons";
import type {
  AdminDashboardData,
  DashboardOrderStatus,
} from "../../../api/adminDashboardApi";
import DashboardPanel from "./DashboardPanel";
import { formatCount } from "./dashboardUtils";

const STATUS_CARDS: Array<{
  status: DashboardOrderStatus;
  title: string;
  icon: IconType;
}> = [
  { status: "pending", title: "New orders", icon: FiClock },
  { status: "confirmed", title: "Awaiting processing", icon: FiPackage },
  { status: "processing", title: "Processing", icon: FiPackage },
  { status: "shipped", title: "Shipped", icon: FiTruck },
  { status: "delivered", title: "Delivered", icon: FiCheckCircle },
  { status: "cancelled", title: "Cancelled", icon: FiXCircle },
];

function DashboardStatusSummary({
  orders,
  isAdmin,
}: {
  orders: AdminDashboardData["overview"]["orders"];
  isAdmin: boolean;
}) {
  return (
    <DashboardPanel
      title="Order management"
      description="Current fulfilment status and failed payment count."
      href={isAdmin ? "/admin/orders" : undefined}
      actionLabel={isAdmin ? "View all orders" : undefined}
    >
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-7">
        {STATUS_CARDS.map(({ status, title, icon: Icon }) => {
          const count =
            orders.statuses.find((entry) => entry.status === status)?.count ?? 0;
          const content = (
            <>
              <span className="flex items-center justify-between gap-2 text-gray-400">
                <span className="text-xs sm:text-sm">{title}</span>
                <Icon aria-hidden="true" size={17} />
              </span>
              <span className="mt-3 block text-2xl font-semibold text-white">
                {formatCount(count)}
              </span>
            </>
          );
          const className =
            "rounded-xl border border-white/5 bg-slate-950/60 p-4";
          return isAdmin ? (
            <Link
              key={status}
              to={`/admin/orders?status=${status}`}
              className={`${className} transition hover:border-violet-500/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400`}
            >
              {content}
            </Link>
          ) : (
            <div key={status} className={className}>
              {content}
            </div>
          );
        })}
        {isAdmin ? (
          <Link
            to="/admin/orders?paymentStatus=failed"
            className="rounded-xl border border-red-500/15 bg-red-500/5 p-4 transition hover:border-red-400/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
          >
            <span className="flex items-center justify-between gap-2 text-red-200">
              <span className="text-xs sm:text-sm">Failed payments</span>
              <FiXCircle aria-hidden="true" size={17} />
            </span>
            <span className="mt-3 block text-2xl font-semibold text-white">
              {formatCount(
                orders.paymentStatuses.find(
                  (entry) => entry.status === "failed"
                )?.count ?? 0
              )}
            </span>
          </Link>
        ) : (
          <div className="rounded-xl border border-red-500/15 bg-red-500/5 p-4">
          <span className="flex items-center justify-between gap-2 text-red-200">
            <span className="text-xs sm:text-sm">Failed payments</span>
            <FiXCircle aria-hidden="true" size={17} />
          </span>
          <span className="mt-3 block text-2xl font-semibold text-white">
            {formatCount(
              orders.paymentStatuses.find((entry) => entry.status === "failed")
                ?.count ?? 0
            )}
          </span>
          </div>
        )}
      </div>
      <p className="mt-4 text-xs text-gray-500">
        Payment status is tracked separately from order fulfilment status.
      </p>
    </DashboardPanel>
  );
}

export default DashboardStatusSummary;
