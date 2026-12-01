import { FiX, FiMapPin, FiPackage, FiCalendar, FiMail, FiPhone } from "react-icons/fi";
import { Link } from "react-router-dom";

import { useAdminCustomer } from "../../../hooks/useAdminCustomers";
import type { AdminCustomer } from "../../../api/adminCustomerApi";
import CustomerAvatar from "./CustomerAvatar";
import {
  formatCustomerCurrency,
  formatCustomerDate,
} from "../customerUtils";

interface CustomerDetailsDrawerProps {
  customerId: string | null;
  currentAdminId: string | null;
  pendingStatusChange: boolean;
  onClose: () => void;
  onChangeStatus: (customer: AdminCustomer) => void;
  onViewOrder: (orderId: string) => void;
}

function CustomerDetailsDrawer({
  customerId,
  currentAdminId,
  pendingStatusChange,
  onClose,
  onChangeStatus,
  onViewOrder,
}: CustomerDetailsDrawerProps) {
  const { data: customer, isLoading, error, refetch } =
    useAdminCustomer(customerId);

  if (!customerId) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="customer-details-title"
        className="flex h-full w-full max-w-3xl flex-col border-l border-white/10 bg-slate-950 shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 px-5 py-4 sm:px-7">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.16em] text-violet-300">
              Customer profile
            </p>
            <h2
              id="customer-details-title"
              className="mt-1 truncate text-xl font-semibold text-white"
            >
              {customer?.fullName ?? "Customer details"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer details"
            className="rounded-lg border border-white/10 p-2 text-gray-400 transition hover:bg-white/5 hover:text-white"
          >
            <FiX size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 sm:p-7">
          {isLoading && (
            <div className="space-y-5" aria-label="Loading customer details">
              <div className="h-28 animate-pulse rounded-2xl bg-white/5" />
              <div className="h-40 animate-pulse rounded-2xl bg-white/5" />
              <div className="h-56 animate-pulse rounded-2xl bg-white/5" />
            </div>
          )}

          {!isLoading && error && (
            <div className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-6 text-center">
              <p className="text-sm text-rose-300">
                Unable to load this customer.
              </p>
              <button
                type="button"
                onClick={() => void refetch()}
                className="mt-3 rounded-lg border border-white/10 px-4 py-2 text-sm text-gray-200 hover:bg-white/5"
              >
                Try again
              </button>
            </div>
          )}

          {!isLoading && !error && customer && (
            <div className="space-y-5">
              <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <CustomerAvatar
                    fullName={customer.fullName}
                    profileImage={customer.profileImage}
                    size="large"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-words text-lg font-semibold text-white">
                        {customer.fullName}
                      </h3>
                      <span
                        className={`rounded-full border px-3 py-1 text-xs font-medium ${
                          customer.isBlocked
                            ? "border-rose-500/20 bg-rose-500/10 text-rose-300"
                            : "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
                        }`}
                      >
                        {customer.isBlocked ? "Blocked" : "Active"}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-col gap-1 text-sm text-gray-400 sm:flex-row sm:flex-wrap sm:gap-x-5">
                      <span className="inline-flex min-w-0 items-center gap-2">
                        <FiMail size={14} aria-hidden="true" />
                        <span className="break-all">{customer.email}</span>
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <FiPhone size={14} aria-hidden="true" />
                        {customer.phone || "No phone number"}
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <FiCalendar size={14} aria-hidden="true" />
                        Joined {formatCustomerDate(customer.createdAt)}
                      </span>
                    </div>
                  </div>
                  {currentAdminId !== customer._id && (
                    <button
                      type="button"
                      onClick={() => onChangeStatus(customer)}
                      disabled={pendingStatusChange}
                      className={`shrink-0 rounded-xl border px-4 py-2.5 text-sm font-medium transition disabled:cursor-wait disabled:opacity-50 ${
                        customer.isBlocked
                          ? "border-emerald-500/20 text-emerald-300 hover:bg-emerald-500/10"
                          : "border-rose-500/20 text-rose-300 hover:bg-rose-500/10"
                      }`}
                    >
                      {customer.isBlocked ? "Unblock customer" : "Block customer"}
                    </button>
                  )}
                </div>
              </section>

              <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
                  <p className="text-xs text-gray-500">Total orders</p>
                  <p className="mt-2 text-xl font-semibold text-white">
                    {customer.totalOrders}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
                  <p className="text-xs text-gray-500">Total spent</p>
                  <p className="mt-2 break-words text-lg font-semibold text-white">
                    {formatCustomerCurrency(customer.totalSpent)}
                  </p>
                  <p className="mt-1 text-[11px] text-gray-500">
                    Paid orders only
                  </p>
                </div>
                <div className="col-span-2 rounded-xl border border-white/10 bg-slate-900/60 p-4 sm:col-span-1">
                  <p className="text-xs text-gray-500">Most recent order</p>
                  {customer.mostRecentOrder ? (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white">
                      <span>
                        #{customer.mostRecentOrder._id.slice(-8).toUpperCase()}
                      </span>
                      <span className="text-gray-500">
                        {formatCustomerDate(customer.mostRecentOrder.createdAt)}
                      </span>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-gray-400">No orders yet</p>
                  )}
                </div>
              </section>

              <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-5">
                <div className="mb-4 flex items-center gap-2">
                  <FiMapPin size={17} className="text-violet-300" aria-hidden="true" />
                  <h3 className="font-semibold text-white">Saved addresses</h3>
                </div>
                {customer.addresses.length ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {customer.addresses.map((address) => (
                      <article
                        key={address._id}
                        className="rounded-xl border border-white/10 bg-slate-950/60 p-4"
                      >
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium capitalize text-gray-200">
                            {address.addressType}
                          </span>
                          {address.isDefault && (
                            <span className="rounded-full bg-violet-500/10 px-2 py-0.5 text-[11px] text-violet-200">
                              Default
                            </span>
                          )}
                        </div>
                        <p className="break-words text-sm text-gray-300">
                          {address.addressLine1}
                          {address.addressLine2 && `, ${address.addressLine2}`}
                          {address.landmark && `, ${address.landmark}`}
                        </p>
                        <p className="mt-1 text-sm text-gray-400">
                          {[
                            address.city,
                            address.state,
                            address.postalCode,
                            address.country,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </p>
                        <p className="mt-2 text-xs text-gray-500">
                          {address.fullName} · {address.phone}
                        </p>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-gray-400">
                    No saved addresses.
                  </p>
                )}
              </section>

              <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FiPackage size={17} className="text-violet-300" aria-hidden="true" />
                    <h3 className="font-semibold text-white">Recent orders</h3>
                    <span className="text-xs text-gray-500">
                      Showing up to 20
                    </span>
                  </div>
                  <Link
                    to={`/admin/orders?search=${encodeURIComponent(customer.email)}`}
                    className="rounded-lg border border-white/10 px-3 py-2 text-sm text-violet-200 transition hover:border-violet-500/30 hover:bg-violet-500/10"
                  >
                    View all orders
                  </Link>
                </div>
                {customer.orders.length ? (
                  <div className="space-y-2">
                    {customer.orders.map((order) => (
                      <article
                        key={order._id}
                        className="flex flex-col gap-3 rounded-xl border border-white/10 bg-slate-950/60 p-4 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-white">
                            Order #{order._id.slice(-8).toUpperCase()}
                          </p>
                          <p className="mt-1 text-xs text-gray-500">
                            {formatCustomerDate(order.createdAt)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                          <span className="font-medium text-gray-200">
                            {formatCustomerCurrency(order.totalAmount)}
                          </span>
                          <span className="capitalize text-gray-400">
                            {order.orderStatus}
                          </span>
                          <span className="capitalize text-gray-400">
                            Payment: {order.paymentStatus}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onViewOrder(order._id)}
                          className="rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-300 transition hover:border-violet-500/30 hover:bg-violet-500/10 hover:text-violet-200"
                        >
                          View order
                        </button>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-gray-400">
                    This customer has no orders.
                  </p>
                )}
              </section>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default CustomerDetailsDrawer;
