
import OrderStatusBadge from "./OrderStatusBadge";
import OrderActionsMenu from "./OrderActionsMenu";

import type {
  AdminOrder,
  AdminOrderStatus,
} from "../../../api/adminOrderApi";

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

  const paymentLabel =
    order.paymentStatus
      .charAt(0)
      .toUpperCase() +
    order.paymentStatus.slice(1);

  return (
    <tr
      className="
        transition
        hover:bg-white/[0.02]
      "
    >
      {/* Order */}

      <td className="px-6 py-4">
        <span className="font-medium text-violet-400">
          #{order._id.slice(-8).toUpperCase()}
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
        ₹
        {order.totalAmount.toLocaleString(
          "en-IN"
        )}
      </td>

      {/* Payment */}

      <td className="px-6 py-4">
        <span
          className={`
            text-sm
            ${
              order.paymentStatus ===
              "paid"
                ? "text-green-400"
                : order.paymentStatus ===
                  "failed"
                ? "text-red-400"
                : "text-gray-300"
            }
          `}
        >
          {paymentLabel}
        </span>
      </td>

      {/* Status */}

      <td className="px-6 py-4">
        <OrderStatusBadge status={order.orderStatus} />
      </td>

      {/* Fulfilment */}

      <td className="px-6 py-4 text-xs capitalize text-gray-400">
        {(order.fulfilmentStatus ?? "not_started").replace(/_/g, " ")}
      </td>

      {/* Inventory */}

      <td className="px-6 py-4 text-xs capitalize text-gray-400">
        {(order.inventoryStatus ?? "not_deducted").replace(/_/g, " ")}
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

