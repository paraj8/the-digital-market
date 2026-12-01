import { FiSearch } from "react-icons/fi";

import type {
  AdminCustomerOrderFilter,
  AdminCustomerSort,
  AdminCustomerStatus,
} from "../../../api/adminCustomerApi";

interface CustomerFiltersProps {
  search: string;
  status: AdminCustomerStatus;
  orders: AdminCustomerOrderFilter;
  registeredFrom: string;
  registeredTo: string;
  sort: AdminCustomerSort;
  onSearchChange: (value: string) => void;
  onStatusChange: (value: AdminCustomerStatus) => void;
  onOrdersChange: (value: AdminCustomerOrderFilter) => void;
  onRegisteredFromChange: (value: string) => void;
  onRegisteredToChange: (value: string) => void;
  onSortChange: (value: AdminCustomerSort) => void;
}

const fieldClassName =
  "w-full rounded-xl border border-white/10 bg-slate-800/70 px-3 py-2.5 text-sm text-gray-200 outline-none transition focus:border-violet-500";

function CustomerFilters({
  search,
  status,
  orders,
  registeredFrom,
  registeredTo,
  sort,
  onSearchChange,
  onStatusChange,
  onOrdersChange,
  onRegisteredFromChange,
  onRegisteredToChange,
  onSortChange,
}: CustomerFiltersProps) {
  return (
    <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-7">
        <label className="sm:col-span-2">
          <span className="sr-only">Search customers</span>
          <span className="relative block">
            <FiSearch
              size={17}
              aria-hidden="true"
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
            />
            <input
              type="search"
              value={search}
              maxLength={100}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search name, email or phone"
              className={`${fieldClassName} pl-10`}
            />
          </span>
        </label>

        <label>
          <span className="mb-1.5 block text-xs font-medium text-gray-500">
            Account status
          </span>
          <select
            value={status}
            onChange={(event) =>
              onStatusChange(event.target.value as AdminCustomerStatus)
            }
            className={fieldClassName}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="blocked">Blocked</option>
          </select>
        </label>

        <label>
          <span className="mb-1.5 block text-xs font-medium text-gray-500">
            Orders
          </span>
          <select
            value={orders}
            onChange={(event) =>
              onOrdersChange(event.target.value as AdminCustomerOrderFilter)
            }
            className={fieldClassName}
          >
            <option value="all">Any order count</option>
            <option value="with">Has orders</option>
            <option value="without">No orders</option>
          </select>
        </label>

        <label>
          <span className="mb-1.5 block text-xs font-medium text-gray-500">
            Registered from
          </span>
          <input
            type="date"
            value={registeredFrom}
            max={registeredTo || undefined}
            onChange={(event) => onRegisteredFromChange(event.target.value)}
            className={fieldClassName}
          />
        </label>

        <label>
          <span className="mb-1.5 block text-xs font-medium text-gray-500">
            Registered to
          </span>
          <input
            type="date"
            value={registeredTo}
            min={registeredFrom || undefined}
            onChange={(event) => onRegisteredToChange(event.target.value)}
            className={fieldClassName}
          />
        </label>

        <label className="sm:col-span-2 2xl:col-span-1">
          <span className="mb-1.5 block text-xs font-medium text-gray-500">
            Sort by
          </span>
          <select
            value={sort}
            onChange={(event) =>
              onSortChange(event.target.value as AdminCustomerSort)
            }
            className={fieldClassName}
          >
            <option value="newest">Newest registered</option>
            <option value="oldest">Oldest registered</option>
            <option value="nameAsc">Name: A to Z</option>
            <option value="nameDesc">Name: Z to A</option>
            <option value="highestSpending">Highest spending</option>
            <option value="mostOrders">Most orders</option>
          </select>
        </label>
      </div>
    </section>
  );
}

export default CustomerFilters;
