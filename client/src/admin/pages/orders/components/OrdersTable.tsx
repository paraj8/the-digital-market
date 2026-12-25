
import { useState } from "react";
import OrderRow from "./OrderRow";
import OrderStatusBadge from "./OrderStatusBadge";
import OrderActionsMenu from "./OrderActionsMenu";
import {
  formatInrAmount,
  formatOrderReference,
  formatStatusLabel,
} from "../orderFormatters";

import type {
  AdminOrder,
  AdminOrderStatus,
} from "../../../api/adminOrderApi";

interface OrdersTableProps {
  orders: AdminOrder[];

  onView: (orderId: string) => void;

  onUpdateStatus: (
    orderId: string,
    orderStatus: AdminOrderStatus
  ) => Promise<unknown>;

  updating: boolean;
}

function OrdersTable({
  orders,
  onView,
  onUpdateStatus,
  updating,
}: OrdersTableProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const updateMenuState = (id: string, open: boolean) => {
    setOpenMenuId((current) =>
      open ? id : current === id ? null : current
    );
  };

  return (
    <>
      <div className="space-y-3 md:hidden">
        {orders.length > 0 ? (
          orders.map((order) => (
            <article
              key={order._id}
              onClick={(event) => {
                const target = event.target;
                if (target instanceof Element && target.closest("button, a")) return;
                onView(order._id);
              }}
              onKeyDown={(event) => {
                const target = event.target;
                if (target instanceof Element && target.closest("button, a")) return;
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onView(order._id);
                }
              }}
              tabIndex={0}
              role="button"
              className="space-y-4 rounded-2xl border border-white/10 bg-slate-900/60 p-4 transition hover:border-violet-500/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-violet-300">
                    {formatOrderReference(order._id)}
                  </p>
                  <p className="mt-1 truncate text-sm font-medium text-white">
                    {order.user?.fullName ?? "Unknown Customer"}
                  </p>
                  <p className="truncate text-xs text-gray-500">
                    {order.user?.email ?? "—"}
                  </p>
                </div>
                <OrderStatusBadge status={order.orderStatus} />
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-gray-500">Order date</p>
                  <p className="mt-1 text-gray-300">
                    {new Date(order.createdAt).toLocaleDateString("en-IN")}
                  </p>
                </div>
                <div>
                  <p className="text-gray-500">Total</p>
                  <p className="mt-1 text-gray-200">
                    {formatInrAmount(order.totalAmount)}
                  </p>
                </div>
                <div>
                  <p className="text-gray-500">Payment</p>
                  <div className="mt-1">
                    <OrderStatusBadge status={order.paymentStatus} />
                  </div>
                </div>
                <div>
                  <p className="text-gray-500">Fulfilment</p>
                  <div className="mt-1">
                    <OrderStatusBadge
                      status={order.fulfilmentStatus ?? "not_started"}
                    />
                  </div>
                </div>
                <div>
                  <p className="text-gray-500">Inventory</p>
                  <p className="mt-1 text-gray-300">
                    {formatStatusLabel(order.inventoryStatus ?? "not_deducted")}
                  </p>
                </div>
              </div>
              <div className="flex justify-end border-t border-white/5 pt-3">
                <OrderActionsMenu
                  order={order}
                  updating={updating}
                  onUpdateStatus={onUpdateStatus}
                  onView={onView}
                  open={openMenuId === `mobile:${order._id}`}
                  onOpenChange={(open) =>
                    updateMenuState(`mobile:${order._id}`, open)
                  }
                />
              </div>
            </article>
          ))
        ) : (
          <div className="rounded-2xl border border-white/10 bg-slate-900/60 px-6 py-12 text-center text-sm text-gray-500">
            No orders found.
          </div>
        )}
      </div>
      <div className="hidden overflow-hidden rounded-2xl border border-white/10 bg-slate-900/60 md:block">
        <div className="overflow-x-auto">
        <table className="w-full min-w-[1200px]">

          {/* Header */}

          <thead
            className="
              border-b
              border-white/10
              bg-slate-800/40
            "
          >
            <tr
              className="
                text-left
                text-xs
                uppercase
                tracking-wider
                text-gray-500
              "
            >
              <th className="px-6 py-4">
                Order
              </th>

              <th className="px-6 py-4">
                Customer
              </th>

              <th className="px-6 py-4">
                Date
              </th>

              <th className="px-6 py-4">
                Amount
              </th>

              <th className="px-6 py-4">
                Payment
              </th>

              <th className="px-6 py-4">
                Status
              </th>

              <th className="px-6 py-4">
                Fulfilment
              </th>

              <th className="px-6 py-4">
                Inventory
              </th>

              <th className="px-6 py-4 text-right">
                Action
              </th>
            </tr>
          </thead>

          {/* Body */}

          <tbody
            className="
              divide-y
              divide-white/5
            "
          >
            {orders.length > 0 ? (
              orders.map((order) => (
                <OrderRow
                  key={order._id}
                  order={order}
                  onUpdateStatus={
                    onUpdateStatus
                  }
                  updating={updating}
                  onView={onView}
                  open={openMenuId === `desktop:${order._id}`}
                  onOpenChange={(open) =>
                    updateMenuState(`desktop:${order._id}`, open)
                  }
                />
              ))
            ) : (
              <tr>
                <td
                  colSpan={9}
                  className="
                    px-6
                    py-12
                    text-center
                    text-sm
                    text-gray-500
                  "
                >
                  No orders found.
                </td>
              </tr>
            )}
          </tbody>

        </table>
        </div>
      </div>
    </>
  );
}

export default OrdersTable;

