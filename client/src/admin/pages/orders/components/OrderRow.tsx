
import OrderStatusBadge from "./OrderStatusBadge";
import OrderActionsMenu from "./OrderActionsMenu";

import type {
  AdminOrder,
  AdminOrderStatus,
} from "../../../api/adminOrderApi";
import {
  formatInrAmount,
  formatOrderReference,
  formatStatusLabel,
} from "../orderFormatters";

interface OrderRowProps {
  order: AdminOrder;

  onUpdateStatus: (
    orderId: string,
    orderStatus: AdminOrderStatus
  ) => Promise<unknown>;

  updating: boolean;
  onView: (orderId: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

function OrderRow({
  order,
  onUpdateStatus,
  updating,
  onView,
  open,
  onOpenChange,
}: OrderRowProps) {
  const date = new Date(
    order.createdAt
  ).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  return (
    <tr
      tabIndex={0}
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
      className="
        cursor-pointer
        transition
        hover:bg-white/[0.02]
        focus:outline-none
        focus-visible:ring-2
        focus-visible:ring-inset
        focus-visible:ring-violet-500
      "
    >
      {/* Order */}

      <td className="px-6 py-4">
        <span className="font-medium text-violet-400">
          {formatOrderReference(order._id)}
        </span>
      </td>

      {/* Customer */}

      <td className="px-6 py-4">
        <div>
          <p className="font-medium text-white">
            {order.user?.fullName ??
              "Unknown Customer"}
          </p>

          <p className="mt-1 text-xs text-gray-500">
            {order.user?.email ?? "—"}
          </p>
        </div>
      </td>

      {/* Date */}

      <td className="px-6 py-4 text-sm text-gray-400">
        {date}
      </td>

      {/* Amount */}

      <td className="px-6 py-4 font-medium text-white">
        {formatInrAmount(order.totalAmount)}
      </td>

      {/* Payment */}

      <td className="px-6 py-4">
        <OrderStatusBadge status={order.paymentStatus} />
      </td>

      {/* Status */}

      <td className="px-6 py-4">
        <OrderStatusBadge status={order.orderStatus} />
      </td>

      {/* Fulfilment */}

      <td className="px-6 py-4">
        <OrderStatusBadge
          status={order.fulfilmentStatus ?? "not_started"}
        />
      </td>

      {/* Inventory */}

      <td className="px-6 py-4 text-xs capitalize text-gray-400">
        {formatStatusLabel(order.inventoryStatus ?? "not_deducted")}
      </td>

      {/* Actions */}

      <td className="px-6 py-4 text-right">
        <OrderActionsMenu
          order={order}
          updating={updating}
          onUpdateStatus={onUpdateStatus}
          onView={onView}
          open={open}
          onOpenChange={onOpenChange}
        />
      </td>
    </tr>
  );
}

export default OrderRow;

