import { useSearchParams } from "react-router-dom";

import { useAdminOrders } from "../../../admin/hooks/useAdminOrders";
import type {
  AdminOrderStatus,
  AdminPaymentStatus,
} from "../../api/adminOrderApi";

import OrderStats from "./components/OrderStats";
import OrderFilters from "./components/OrderFilters";
import OrdersTable from "./components/OrdersTable";
import OrderViewModal from "./components/OrderViewModal";

const ORDER_STATUSES: AdminOrderStatus[] = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
];
const PAYMENT_STATUSES: AdminPaymentStatus[] = [
  "pending",
  "paid",
  "failed",
  "refunded",
];

function AdminOrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const statusQuery = searchParams.get("status");
  const paymentStatusQuery = searchParams.get("paymentStatus");
  const {
    orders,
    pagination,

    page,
    setPage,

    limit,
    setLimit,

    status,
    setStatus,
    paymentStatus,
    setPaymentStatus,

    search,
    setSearch,

    loading,
    error,

    updateStatus,
    updating,
  } = useAdminOrders(
    searchParams.get("search") ?? "",
    ORDER_STATUSES.includes(statusQuery as AdminOrderStatus)
      ? (statusQuery as AdminOrderStatus)
      : "all",
    PAYMENT_STATUSES.includes(paymentStatusQuery as AdminPaymentStatus)
      ? (paymentStatusQuery as AdminPaymentStatus)
      : "all"
  );

  // =====================================
  // ORDER VIEW MODAL
  // =====================================

  const selectedOrderFromUrl = searchParams.get("orderId");
  const selectedOrderId = selectedOrderFromUrl;
  const isOrderModalOpen = Boolean(selectedOrderFromUrl);

  // =====================================
  // VIEW ORDER
  // =====================================

  const handleViewOrder = (
    orderId: string
  ) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set("orderId", orderId);
        return next;
      },
      { replace: true }
    );
  };

  // =====================================
  // CLOSE ORDER MODAL
  // =====================================

  const handleCloseOrderModal = () => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("orderId");
        return next;
      },
      { replace: true }
    );
  };

  const handleOrderStatusChange = (value: "all" | AdminOrderStatus) => {
    setPage(1);
    setStatus(value);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === "all") {
          next.delete("status");
        } else {
          next.set("status", value);
        }
        return next;
      },
      { replace: true }
    );
  };

  const handlePaymentStatusChange = (
    value: "all" | AdminPaymentStatus
  ) => {
    setPage(1);
    setPaymentStatus(value);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === "all") {
          next.delete("paymentStatus");
        } else {
          next.set("paymentStatus", value);
        }
        return next;
      },
      { replace: true }
    );
  };

  // =====================================
  // LIMIT CHANGE
  // =====================================

  const handleLimitChange = (
    value: number
  ) => {
    setPage(1);
    setLimit(value);
  };

  // =====================================
  // RENDER
  // =====================================

  return (
    <div className="space-y-6">

      {/* =====================================
          STATS
      ===================================== */}

      <OrderStats
        orders={orders}
      />

      {/* =====================================
          FILTERS
      ===================================== */}

      <OrderFilters
        search={search}
        status={status}
        paymentStatus={paymentStatus}
        onSearchChange={(value) => {
          setPage(1);
          setSearch(value);
        }}
        onStatusChange={handleOrderStatusChange}
        onPaymentStatusChange={handlePaymentStatusChange}
      />

      {/* =====================================
          LOADING
      ===================================== */}

      {loading && (
        <div
          className="
            rounded-2xl
            border
            border-white/10
            bg-slate-900/60
            p-10
            text-center
            text-sm
            text-gray-400
          "
        >
          Loading orders...
        </div>
      )}

      {/* =====================================
          ERROR
      ===================================== */}

      {!loading && error && (
        <div
          className="
            rounded-2xl
            border
            border-red-500/20
            bg-red-500/10
            p-6
            text-center
            text-sm
            text-red-400
          "
        >
          Failed to load orders.
        </div>
      )}

      {/* =====================================
          ORDERS TABLE
      ===================================== */}

      {!loading && !error && (
        <OrdersTable
          orders={orders}
          onView={handleViewOrder}
          onUpdateStatus={(
            orderId,
            orderStatus
          ) =>
            updateStatus({
              orderId,
              orderStatus,
            })
          }
          updating={updating}
        />
      )}

      {/* =====================================
          PAGINATION
      ===================================== */}

      {!loading &&
        !error &&
        pagination.totalOrders > 0 && (
          <div
            className="
              flex
              flex-col
              gap-4
              rounded-2xl
              border
              border-white/10
              bg-slate-900/60
              px-5
              py-4
              sm:flex-row
              sm:items-center
              sm:justify-between
            "
          >

            {/* LEFT */}

            <div className="flex items-center gap-4">

              <p className="text-sm text-gray-400">
                Page{" "}
                {pagination.currentPage}{" "}
                of{" "}
                {pagination.totalPages}
              </p>

              <p className="text-sm text-gray-500">
                {pagination.totalOrders} orders
              </p>

            </div>

            {/* RIGHT */}

            <div className="flex items-center gap-3">

              {/* LIMIT */}

              <div className="flex items-center gap-2">

                <span className="text-sm text-gray-500">
                  Show
                </span>

                <select
                  value={limit}
                  onChange={(e) =>
                    handleLimitChange(
                      Number(e.target.value)
                    )
                  }
                  className="
                    rounded-lg
                    border
                    border-white/10
                    bg-slate-800/70
                    px-3
                    py-2
                    text-sm
                    text-gray-300
                    outline-none
                    focus:border-violet-500
                  "
                >
                  <option value={10}>
                    10
                  </option>

                  <option value={20}>
                    20
                  </option>

                  <option value={50}>
                    50
                  </option>

                  <option value={100}>
                    100
                  </option>
                </select>

              </div>

              {/* PREVIOUS */}

              <button
                type="button"
                disabled={page === 1}
                onClick={() =>
                  setPage(page - 1)
                }
                className="
                  rounded-lg
                  border
                  border-white/10
                  px-4
                  py-2
                  text-sm
                  text-gray-300
                  transition
                  hover:bg-white/5
                  disabled:cursor-not-allowed
                  disabled:opacity-40
                "
              >
                Previous
              </button>

              {/* NEXT */}

              <button
                type="button"
                disabled={
                  page >=
                  pagination.totalPages
                }
                onClick={() =>
                  setPage(page + 1)
                }
                className="
                  rounded-lg
                  border
                  border-white/10
                  px-4
                  py-2
                  text-sm
                  text-gray-300
                  transition
                  hover:bg-white/5
                  disabled:cursor-not-allowed
                  disabled:opacity-40
                "
              >
                Next
              </button>

            </div>
          </div>
        )}

      {/* =====================================
          ORDER VIEW MODAL
      ===================================== */}

      <OrderViewModal
        isOpen={isOrderModalOpen}
        orderId={selectedOrderId}
        onClose={handleCloseOrderModal}
      />

    </div>
  );
}

export default AdminOrdersPage;