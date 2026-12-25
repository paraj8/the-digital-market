import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Filter, Search, ShoppingBag, X } from "lucide-react";

import { useOrders } from "../../../features/orders/hooks/useOrders";
import type { OrderSummary } from "../../../features/orders/api/orderApi";
import OrderCard from "./components/OrderCard";

type OrderFilter = "all" | "active" | "delivered" | "cancelled";

const filters: { id: OrderFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "delivered", label: "Delivered" },
  { id: "cancelled", label: "Cancelled" },
];

const isInFilter = (order: OrderSummary, filter: OrderFilter) => {
  if (filter === "all") return true;
  if (filter === "active") {
    return ["pending", "confirmed", "processing", "shipped"].includes(
      order.orderStatus,
    );
  }
  return order.orderStatus === filter;
};

function OrdersPage() {
  const { data: orders, isLoading, isError } = useOrders();
  const [selectedFilter, setSelectedFilter] = useState<OrderFilter>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [search, setSearch] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const allOrders = useMemo(() => orders ?? [], [orders]);

  const visibleOrders = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase();
    return allOrders.filter((order) => {
      if (!isInFilter(order, selectedFilter)) return false;
      if (!normalizedSearch) return true;

      const searchableContent = [
        order._id,
        order.items.map((item) => item.title).join(" "),
        order.items
          .flatMap((item) => Object.values(item.attributes ?? {}))
          .join(" "),
      ]
        .join(" ")
        .toLocaleLowerCase();
      return searchableContent.includes(normalizedSearch);
    });
  }, [allOrders, search, selectedFilter]);

  const toggleSearch = () => {
    setSearchOpen((open) => {
      if (open) setSearch("");
      else window.setTimeout(() => searchInputRef.current?.focus(), 0);
      return !open;
    });
  };

  return (
    <section className="mx-auto w-full max-w-5xl px-3 py-5 sm:px-5 sm:py-8">
      <header>
        <div className="flex min-h-11 items-center gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-semibold tracking-tight text-white sm:text-2xl">
              My Orders
            </h1>
            <p className="mt-0.5 text-xs text-slate-400" aria-live="polite">
              {isLoading
                ? "Loading orders"
                : `${allOrders.length} ${allOrders.length === 1 ? "order" : "orders"}`}
            </p>
          </div>
          <button
            type="button"
            onClick={toggleSearch}
            aria-label={searchOpen ? "Close order search" : "Search orders"}
            aria-expanded={searchOpen}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/10 text-slate-300 transition hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400"
          >
            {searchOpen ? <X aria-hidden="true" size={18} /> : <Search aria-hidden="true" size={18} />}
          </button>
          <button
            type="button"
            onClick={() => setFilterOpen((open) => !open)}
            aria-label="Filter orders"
            aria-expanded={filterOpen}
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400 ${
              filterOpen || selectedFilter !== "all"
                ? "border-violet-400/40 bg-violet-500/10 text-violet-300"
                : "border-white/10 text-slate-300 hover:bg-white/5"
            }`}
          >
            <Filter aria-hidden="true" size={18} />
          </button>
        </div>

        {searchOpen && (
          <label className="mt-3 flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-[#111827] px-3 focus-within:border-violet-400/60">
            <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500" />
            <input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by order reference or product"
              className="min-w-0 flex-1 bg-transparent py-2 text-sm text-white outline-none placeholder:text-slate-500"
              aria-label="Search order history"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear order search"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-white/5"
              >
                <X aria-hidden="true" size={15} />
              </button>
            )}
          </label>
        )}

        {filterOpen && (
          <div
            id="orders-status-filters"
            className="mt-3 flex gap-2 overflow-x-auto pb-1"
            role="group"
            aria-label="Filter by order status"
          >
            {filters.map((filter) => (
              <button
                key={filter.id}
                type="button"
                onClick={() => setSelectedFilter(filter.id)}
                aria-pressed={selectedFilter === filter.id}
                className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400 ${
                  selectedFilter === filter.id
                    ? "border-violet-400/40 bg-violet-500/15 text-violet-200"
                    : "border-white/10 text-slate-400 hover:bg-white/5 hover:text-white"
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>
        )}
      </header>

      {isLoading ? (
        <div className="mt-5 space-y-3" aria-label="Loading orders">
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="h-48 animate-pulse rounded-2xl bg-[#151B2B]"
            />
          ))}
        </div>
      ) : isError ? (
        <div className="mt-5 rounded-2xl border border-red-500/20 bg-red-500/10 p-5">
          <p className="text-sm text-red-300">Your orders couldn’t be loaded.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-3 min-h-11 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-500"
          >
            Try again
          </button>
        </div>
      ) : allOrders.length === 0 ? (
        <div className="mt-5 flex flex-col items-center rounded-2xl border border-white/10 bg-[#111827] px-5 py-12 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/5 text-violet-300">
            <ShoppingBag aria-hidden="true" size={24} />
          </span>
          <h2 className="mt-4 text-lg font-semibold text-white">No orders yet</h2>
          <p className="mt-1 max-w-xs text-sm leading-5 text-slate-400">
            When you place an order, its updates will show up here.
          </p>
          <Link
            to="/products"
            className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white transition hover:bg-violet-500"
          >
            Start shopping
          </Link>
        </div>
      ) : visibleOrders.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-white/10 bg-[#111827] px-5 py-10 text-center">
          <h2 className="font-semibold text-white">No matching orders</h2>
          <p className="mt-1 text-sm text-slate-400">
            Try another status or search term.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setSelectedFilter("all");
            }}
            className="mt-3 min-h-11 rounded-xl px-4 text-sm font-medium text-violet-300 hover:bg-white/5"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="mt-4 grid min-w-0 gap-3 sm:mt-5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-1">
          {visibleOrders.map((order) => (
            <OrderCard key={order._id} order={order} />
          ))}
        </div>
      )}
    </section>
  );
}

export default OrdersPage;
