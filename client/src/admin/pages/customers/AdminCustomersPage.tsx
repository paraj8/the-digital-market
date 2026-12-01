import { useEffect, useState } from "react";
import { isAxiosError } from "axios";

import {
  useAdminCustomerStatistics,
  useAdminCustomers,
  useSetAdminCustomerBlocked,
} from "../../hooks/useAdminCustomers";
import type {
  AdminCustomer,
  AdminCustomerFilters,
  AdminCustomerOrderFilter,
  AdminCustomerSort,
  AdminCustomerStatus,
} from "../../api/adminCustomerApi";

import CustomerStats from "./components/CustomerStats";
import CustomerFilters from "./components/CustomerFilters";
import CustomerTable from "./components/CustomerTable";
import CustomerDetailsDrawer from "./components/CustomerDetailsDrawer";
import CustomerStatusConfirmDialog from "./components/CustomerStatusConfirmDialog";
import OrderViewModal from "../orders/components/OrderViewModal";

const PAGE_LIMITS = [10, 20, 50, 100];

function readCurrentAdminId() {
  try {
    const user = JSON.parse(localStorage.getItem("user") ?? "null") as {
      id?: string;
      _id?: string;
    } | null;
    return user?.id ?? user?._id ?? null;
  } catch {
    return null;
  }
}

function getErrorMessage(error: unknown) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message ?? "Unable to update customer status.";
  }
  return error instanceof Error
    ? error.message
    : "Unable to update customer status.";
}

function CustomerTableSkeleton() {
  return (
    <div
      aria-label="Loading customers"
      className="space-y-3 rounded-2xl border border-white/10 bg-slate-900/60 p-4"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="h-16 animate-pulse rounded-xl bg-white/5"
        />
      ))}
    </div>
  );
}

function AdminCustomersPage() {
  const [currentAdminId] = useState(readCurrentAdminId);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState<AdminCustomerStatus>("all");
  const [orders, setOrders] = useState<AdminCustomerOrderFilter>("all");
  const [registeredFrom, setRegisteredFrom] = useState("");
  const [registeredTo, setRegisteredTo] = useState("");
  const [sort, setSort] = useState<AdminCustomerSort>("newest");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    null
  );
  const [customerToChange, setCustomerToChange] =
    useState<AdminCustomer | null>(null);
  const [statusChangeError, setStatusChangeError] = useState<string | null>(
    null
  );
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  useEffect(() => {
    const timeoutId = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      300
    );
    return () => window.clearTimeout(timeoutId);
  }, [search]);

  const filters: AdminCustomerFilters = {
    page,
    limit,
    search: debouncedSearch,
    status,
    orders,
    registeredFrom,
    registeredTo,
    sort,
  };
  const customerQuery = useAdminCustomers(filters);
  const statisticsQuery = useAdminCustomerStatistics();
  const statusMutation = useSetAdminCustomerBlocked();
  const customers = customerQuery.data?.data ?? [];
  const pagination = customerQuery.data?.pagination ?? {
    currentPage: page,
    limit,
    totalCustomers: 0,
    totalPages: 0,
  };
  const firstItem =
    pagination.totalCustomers === 0 ? 0 : (page - 1) * limit + 1;
  const lastItem = Math.min(page * limit, pagination.totalCustomers);

  const updateFilter = <T,>(
    setter: (value: T) => void,
    value: T
  ) => {
    setPage(1);
    setter(value);
  };

  const requestStatusChange = (customer: AdminCustomer) => {
    setStatusChangeError(null);
    setCustomerToChange(customer);
  };

  const confirmStatusChange = async () => {
    if (!customerToChange) {
      return;
    }

    try {
      await statusMutation.mutateAsync({
        customerId: customerToChange._id,
        isBlocked: !customerToChange.isBlocked,
      });
      setCustomerToChange(null);
      setStatusChangeError(null);
    } catch (error) {
      setStatusChangeError(getErrorMessage(error));
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-white">Customers</h1>
        <p className="mt-1 text-sm text-gray-400">
          Review customer accounts, activity and order history.
        </p>
      </header>

      <CustomerStats
        statistics={statisticsQuery.data?.data}
        isLoading={statisticsQuery.isLoading}
      />
      {statisticsQuery.isError && (
        <p role="alert" className="text-sm text-amber-300">
          Customer statistics are temporarily unavailable.
        </p>
      )}

      <CustomerFilters
        search={search}
        status={status}
        orders={orders}
        registeredFrom={registeredFrom}
        registeredTo={registeredTo}
        sort={sort}
        onSearchChange={(value) => updateFilter(setSearch, value)}
        onStatusChange={(value) => updateFilter(setStatus, value)}
        onOrdersChange={(value) => updateFilter(setOrders, value)}
        onRegisteredFromChange={(value) =>
          updateFilter(setRegisteredFrom, value)
        }
        onRegisteredToChange={(value) => updateFilter(setRegisteredTo, value)}
        onSortChange={(value) => updateFilter(setSort, value)}
      />

      {customerQuery.isLoading && <CustomerTableSkeleton />}

      {!customerQuery.isLoading && customerQuery.isError && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-7 text-center"
        >
          <p className="text-sm text-rose-300">
            Unable to load customers. Please try again.
          </p>
          <button
            type="button"
            onClick={() => void customerQuery.refetch()}
            className="mt-3 rounded-lg border border-white/10 px-4 py-2 text-sm text-gray-200 transition hover:bg-white/5"
          >
            Retry
          </button>
        </div>
      )}

      {!customerQuery.isLoading && !customerQuery.isError && (
        <>
          <CustomerTable
            customers={customers}
            currentAdminId={currentAdminId}
            pendingCustomerId={
              statusMutation.isPending
                ? statusMutation.variables?.customerId ?? null
                : null
            }
            onView={setSelectedCustomerId}
            onChangeStatus={requestStatusChange}
          />

          <section className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-slate-900/60 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <p className="text-sm text-gray-400">
              Showing{" "}
              <span className="font-medium text-gray-200">
                {firstItem}–{lastItem}
              </span>{" "}
              of{" "}
              <span className="font-medium text-gray-200">
                {pagination.totalCustomers}
              </span>{" "}
              customers
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-gray-500">
                Rows
                <select
                  value={limit}
                  onChange={(event) => {
                    setPage(1);
                    setLimit(Number(event.target.value));
                  }}
                  className="rounded-lg border border-white/10 bg-slate-800 px-2.5 py-2 text-sm text-gray-200 outline-none focus:border-violet-500"
                >
                  {PAGE_LIMITS.map((pageLimit) => (
                    <option key={pageLimit} value={pageLimit}>
                      {pageLimit}
                    </option>
                  ))}
                </select>
              </label>
              <span className="text-sm text-gray-500">
                Page {pagination.totalPages === 0 ? 0 : page} of{" "}
                {pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((current) => current - 1)}
                className="rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-300 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={
                  pagination.totalPages === 0 ||
                  page >= pagination.totalPages
                }
                onClick={() => setPage((current) => current + 1)}
                className="rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-300 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </section>
        </>
      )}

      <CustomerDetailsDrawer
        customerId={selectedCustomerId}
        currentAdminId={currentAdminId}
        pendingStatusChange={statusMutation.isPending}
        onClose={() => setSelectedCustomerId(null)}
        onChangeStatus={requestStatusChange}
        onViewOrder={setSelectedOrderId}
      />

      <CustomerStatusConfirmDialog
        customer={customerToChange}
        isPending={statusMutation.isPending}
        error={statusChangeError}
        onCancel={() => {
          setCustomerToChange(null);
          setStatusChangeError(null);
        }}
        onConfirm={() => void confirmStatusChange()}
      />

      <OrderViewModal
        isOpen={Boolean(selectedOrderId)}
        orderId={selectedOrderId}
        onClose={() => setSelectedOrderId(null)}
      />
    </div>
  );
}

export default AdminCustomersPage;
