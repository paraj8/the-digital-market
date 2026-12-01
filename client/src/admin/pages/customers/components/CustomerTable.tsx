import { FiEye, FiSlash, FiUnlock } from "react-icons/fi";

import type { AdminCustomer } from "../../../api/adminCustomerApi";
import CustomerAvatar from "./CustomerAvatar";
import {
  formatCustomerCurrency,
  formatCustomerDate,
} from "../customerUtils";

interface CustomerTableProps {
  customers: AdminCustomer[];
  currentAdminId: string | null;
  pendingCustomerId: string | null;
  onView: (customerId: string) => void;
  onChangeStatus: (customer: AdminCustomer) => void;
}

function AccountStatus({ isBlocked }: { isBlocked: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full border px-3 py-1 text-xs font-medium ${
        isBlocked
          ? "border-rose-500/20 bg-rose-500/10 text-rose-300"
          : "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
      }`}
    >
      {isBlocked ? "Blocked" : "Active"}
    </span>
  );
}

function CustomerActions({
  customer,
  currentAdminId,
  pending,
  onView,
  onChangeStatus,
}: {
  customer: AdminCustomer;
  currentAdminId: string | null;
  pending: boolean;
  onView: () => void;
  onChangeStatus: () => void;
}) {
  const isCurrentAdmin = currentAdminId === customer._id;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onView}
        aria-label={`View details for ${customer.fullName}`}
        className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-300 transition hover:border-violet-500/30 hover:bg-violet-500/10 hover:text-violet-200"
      >
        <FiEye size={16} aria-hidden="true" />
        <span className="sm:hidden lg:inline">View</span>
      </button>
      {!isCurrentAdmin && (
        <button
          type="button"
          onClick={onChangeStatus}
          disabled={pending}
          aria-label={`${customer.isBlocked ? "Unblock" : "Block"} ${customer.fullName}`}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition disabled:cursor-wait disabled:opacity-50 ${
            customer.isBlocked
              ? "border-emerald-500/20 text-emerald-300 hover:bg-emerald-500/10"
              : "border-rose-500/20 text-rose-300 hover:bg-rose-500/10"
          }`}
        >
          {customer.isBlocked ? (
            <FiUnlock size={15} aria-hidden="true" />
          ) : (
            <FiSlash size={15} aria-hidden="true" />
          )}
          {customer.isBlocked ? "Unblock" : "Block"}
        </button>
      )}
    </div>
  );
}

function CustomerTable({
  customers,
  currentAdminId,
  pendingCustomerId,
  onView,
  onChangeStatus,
}: CustomerTableProps) {
  if (!customers.length) {
    return (
      <div className="rounded-2xl border border-white/10 bg-slate-900/60 px-6 py-14 text-center">
        <h2 className="text-base font-semibold text-white">
          No customers found
        </h2>
        <p className="mt-2 text-sm text-gray-400">
          Try adjusting your search or filters.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900/60">
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[1050px]">
          <thead className="border-b border-white/10 bg-slate-800/40">
            <tr className="text-left text-xs uppercase tracking-wider text-gray-500">
              <th scope="col" className="px-5 py-4">Customer</th>
              <th scope="col" className="px-5 py-4">Phone</th>
              <th scope="col" className="px-5 py-4">Orders</th>
              <th
                scope="col"
                title="Sum of paid orders"
                className="px-5 py-4"
              >
                Total spent
              </th>
              <th scope="col" className="px-5 py-4">Status</th>
              <th scope="col" className="px-5 py-4">Registered</th>
              <th scope="col" className="px-5 py-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {customers.map((customer) => (
              <tr key={customer._id} className="transition hover:bg-white/[0.02]">
                <td className="px-5 py-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <CustomerAvatar
                      fullName={customer.fullName}
                      profileImage={customer.profileImage}
                    />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-white">
                        {customer.fullName}
                      </p>
                      <p className="mt-1 truncate text-sm text-gray-500">
                        {customer.email}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-5 py-4 text-sm text-gray-400">
                  {customer.phone || "—"}
                </td>
                <td className="px-5 py-4 text-sm font-medium text-gray-200">
                  {customer.totalOrders}
                </td>
                <td className="px-5 py-4 text-sm font-medium text-gray-200">
                  {formatCustomerCurrency(customer.totalSpent)}
                </td>
                <td className="px-5 py-4">
                  <AccountStatus isBlocked={customer.isBlocked} />
                </td>
                <td className="px-5 py-4 text-sm text-gray-400">
                  {formatCustomerDate(customer.createdAt)}
                </td>
                <td className="px-5 py-4">
                  <div className="flex justify-end">
                    <CustomerActions
                      customer={customer}
                      currentAdminId={currentAdminId}
                      pending={pendingCustomerId === customer._id}
                      onView={() => onView(customer._id)}
                      onChangeStatus={() => onChangeStatus(customer)}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="divide-y divide-white/5 md:hidden">
        {customers.map((customer) => (
          <article key={customer._id} className="space-y-4 p-4">
            <div className="flex min-w-0 items-center gap-3">
              <CustomerAvatar
                fullName={customer.fullName}
                profileImage={customer.profileImage}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-white">
                  {customer.fullName}
                </p>
                <p className="truncate text-sm text-gray-500">{customer.email}</p>
              </div>
              <AccountStatus isBlocked={customer.isBlocked} />
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-gray-500">Phone</p>
                <p className="mt-1 break-words text-gray-300">{customer.phone || "—"}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Registered</p>
                <p className="mt-1 text-gray-300">
                  {formatCustomerDate(customer.createdAt)}
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Orders</p>
                <p className="mt-1 text-gray-300">{customer.totalOrders}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500">Total spent (paid)</p>
                <p className="mt-1 text-gray-300">
                  {formatCustomerCurrency(customer.totalSpent)}
                </p>
              </div>
            </div>
            <CustomerActions
              customer={customer}
              currentAdminId={currentAdminId}
              pending={pendingCustomerId === customer._id}
              onView={() => onView(customer._id)}
              onChangeStatus={() => onChangeStatus(customer)}
            />
          </article>
        ))}
      </div>
    </div>
  );
}

export default CustomerTable;
