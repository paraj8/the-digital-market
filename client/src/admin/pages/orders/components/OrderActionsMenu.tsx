import { useState } from "react";
import useDismissibleDropdown from "../../../../shared/hooks/useDismissibleDropdown";

import type {
  AdminOrder,
  AdminOrderStatus,
} from "../../../api/adminOrderApi";

interface OrderActionsMenuProps {
  order: AdminOrder;
  updating: boolean;
  onUpdateStatus: (
    orderId: string,
    orderStatus: AdminOrderStatus
  ) => Promise<unknown>;
  onView: (orderId: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

const getErrorMessage = (error: unknown) => {
  if (
    typeof error === "object" &&
    error !== null &&
    "response" in error &&
    typeof error.response === "object" &&
    error.response !== null &&
    "data" in error.response &&
    typeof error.response.data === "object" &&
    error.response.data !== null &&
    "message" in error.response.data &&
    typeof error.response.data.message === "string"
  ) {
    return error.response.data.message;
  }
  return error instanceof Error
    ? error.message
    : "The order action could not be completed.";
};

function OrderActionsMenu({
  order,
  updating,
  onUpdateStatus,
  onView,
  open,
  onOpenChange,
}: OrderActionsMenuProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const menuOpen = open ?? internalOpen;
  const [confirmCancellation, setConfirmCancellation] = useState(false);
  const [actionError, setActionError] = useState("");
  const setMenuOpen = (nextOpen: boolean) => {
    if (open === undefined) {
      setInternalOpen(nextOpen);
    }
    onOpenChange?.(nextOpen);
  };
  const { triggerRef, dropdownRef } = useDismissibleDropdown<
    HTMLButtonElement,
    HTMLDivElement
  >(menuOpen, () => setMenuOpen(false));

  const updateStatus = async (status: AdminOrderStatus) => {
    setActionError("");
    try {
      await onUpdateStatus(order._id, status);
      setConfirmCancellation(false);
      setMenuOpen(false);
    } catch (error) {
      setActionError(getErrorMessage(error));
    }
  };

  return (
    <>
      <div className="relative">
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={menuOpen}
          aria-haspopup="true"
          onClick={() => setMenuOpen(!menuOpen)}
          className="list-none cursor-pointer rounded-lg border border-white/10 px-3 py-2 text-center text-xs text-gray-200 hover:bg-white/5 focus:outline-none focus:ring-2 focus:ring-violet-500"
          aria-label={`Actions for order ${order._id.slice(-8)}`}
        >
          Actions
        </button>
        {menuOpen && <div
          ref={dropdownRef}
          className="absolute right-0 z-20 mt-2 w-64 space-y-2 rounded-xl border border-white/10 bg-slate-950 p-3 text-left shadow-xl"
        >
          {order.orderStatus === "pending" && (
            <div className="space-y-1">
              <button
                type="button"
                disabled={
                  updating || !order.actionEligibility.confirmOrder.available
                }
                onClick={() => void updateStatus("confirmed")}
                className="w-full rounded-lg px-3 py-2 text-left text-sm text-gray-200 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Confirm order
              </button>
              {!order.actionEligibility.confirmOrder.available && (
                <p className="px-3 text-xs text-amber-200">
                  {order.actionEligibility.confirmOrder.reason}
                </p>
              )}
            </div>
          )}
          {order.orderStatus !== "cancelled" && (
            <div className="space-y-1">
              <button
                type="button"
                disabled={
                  updating || !order.actionEligibility.cancelOrder.available
                }
                onClick={() => {
                  setActionError("");
                  setMenuOpen(false);
                  setConfirmCancellation(true);
                }}
                className="w-full rounded-lg px-3 py-2 text-left text-sm text-red-300 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancel order
              </button>
              {!order.actionEligibility.cancelOrder.available && (
                <p className="px-3 text-xs text-amber-200">
                  {order.actionEligibility.cancelOrder.reason}
                </p>
              )}
            </div>
          )}
          {(order.orderStatus === "confirmed" ||
            order.orderStatus === "processing" ||
            order.orderStatus === "shipped") && (
            <p className="px-3 py-1 text-xs text-gray-400">
              Shipment actions are available in order details.
            </p>
          )}
          {order.orderStatus === "delivered" && (
            <p className="px-3 py-1 text-xs text-gray-400">
              Delivered orders are read-only.
            </p>
          )}
          {order.orderStatus === "cancelled" && (
            <p className="px-3 py-1 text-xs text-gray-400">
              This order cannot be reopened.
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              onView(order._id);
              setMenuOpen(false);
            }}
            className="w-full rounded-lg px-3 py-2 text-left text-sm text-violet-200 hover:bg-violet-500/10"
          >
            View order details
          </button>
          {actionError && !confirmCancellation && (
            <p role="alert" className="px-3 py-1 text-xs text-red-300">
              {actionError}
            </p>
          )}
        </div>}
      </div>

      {confirmCancellation && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={`cancel-order-title-${order._id}`}
          aria-describedby={`cancel-order-description-${order._id}`}
        >
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-950 p-5 shadow-2xl">
            <h2
              id={`cancel-order-title-${order._id}`}
              className="text-lg font-semibold text-white"
            >
              Cancel order?
            </h2>
            <p
              id={`cancel-order-description-${order._id}`}
              className="mt-3 text-sm leading-6 text-gray-300"
            >
              This action cannot be reversed. Inventory safeguards will be
              handled by the server. Cancelling an order does not issue a
              payment refund.
            </p>
            {actionError && (
              <p role="alert" className="mt-3 text-sm text-red-300">
                {actionError}
              </p>
            )}
            <div className="mt-5 flex flex-col-reverse justify-end gap-2 sm:flex-row">
              <button
                type="button"
                autoFocus
                disabled={updating}
                onClick={() => setConfirmCancellation(false)}
                className="rounded-lg border border-white/10 px-4 py-2 text-sm text-gray-200 disabled:opacity-50"
              >
                Keep order
              </button>
              <button
                type="button"
                disabled={updating}
                onClick={() => void updateStatus("cancelled")}
                className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-200 disabled:opacity-50"
              >
                {updating ? "Cancelling..." : "Confirm cancellation"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default OrderActionsMenu;
