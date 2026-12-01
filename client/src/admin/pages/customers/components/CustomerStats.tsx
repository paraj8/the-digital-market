import {
  FiUser,
  FiUserCheck,
  FiUserX,
  FiUserPlus,
} from "react-icons/fi";

import type { AdminCustomerStatistics } from "../../../api/adminCustomerApi";

interface CustomerStatsProps {
  statistics?: AdminCustomerStatistics;
  isLoading: boolean;
}

const cards = [
  {
    key: "totalCustomers",
    label: "Total Customers",
    icon: FiUser,
    color: "text-violet-300",
    background: "bg-violet-500/10",
  },
  {
    key: "activeCustomers",
    label: "Active Customers",
    icon: FiUserCheck,
    color: "text-emerald-300",
    background: "bg-emerald-500/10",
  },
  {
    key: "blockedCustomers",
    label: "Blocked Customers",
    icon: FiUserX,
    color: "text-rose-300",
    background: "bg-rose-500/10",
  },
  {
    key: "newCustomers",
    label: "New This Month",
    icon: FiUserPlus,
    color: "text-sky-300",
    background: "bg-sky-500/10",
  },
] as const;

function CustomerStats({ statistics, isLoading }: CustomerStatsProps) {
  return (
    <section
      aria-label="Customer statistics"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {cards.map(({ key, label, icon: Icon, color, background }) => (
        <div
          key={key}
          className="rounded-2xl border border-white/10 bg-slate-900/60 p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-gray-400">{label}</p>
              {isLoading ? (
                <div className="mt-3 h-8 w-20 animate-pulse rounded bg-white/10" />
              ) : (
                <p className={`mt-2 text-2xl font-bold ${color}`}>
                  {statistics?.[key] ?? "—"}
                </p>
              )}
            </div>
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${background} ${color}`}>
              <Icon size={19} aria-hidden="true" />
            </span>
          </div>
        </div>
      ))}
    </section>
  );
}

export default CustomerStats;
