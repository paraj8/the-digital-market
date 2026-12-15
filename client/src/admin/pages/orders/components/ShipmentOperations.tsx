import { useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  cancelShipment,
  generateOrderShipments,
  getOrderShipments,
  getShipmentTrackingHistory,
  reconcileShipment,
  refreshShipmentLabel,
  refreshShipmentTracking,
  retryShipment,
  retryShipmentTrackingEvent,
  type AdminOrder,
  type AdminShipment,
} from "../../../api/adminOrderApi";

interface ShipmentOperationsProps {
  order: AdminOrder;
}

type ShipmentAction =
  | { type: "generate" }
  | { type: "generate-override"; providerId: string; reason: string }
  | { type: "retry"; shipmentId: string }
  | { type: "reconcile"; shipmentId: string }
  | { type: "tracking"; shipmentId: string }
  | { type: "retry-tracking-event"; shipmentId: string; eventId: string }
  | { type: "label"; shipmentId: string }
  | { type: "cancel"; shipmentId: string };

const getErrorMessage = (error: unknown) => {
  if (
    typeof error === "object" &&
    error !== null &&
    "response" in error
  ) {
    const response = error.response;
    if (
      typeof response === "object" &&
      response !== null &&
      "data" in response
    ) {
      const data = response.data;
      if (
        typeof data === "object" &&
        data !== null &&
        "message" in data &&
        typeof data.message === "string"
      ) {
        return data.message;
      }
    }
  }
  return error instanceof Error
    ? error.message
    : "The shipment operation could not be completed.";
};

const buttonClass =
  "rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-200 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40";

const formatStatus = (value: string) =>
  value.replace(/_/g, " ");

function ShipmentCard({
  orderId,
  shipment,
  busy,
  onAction,
}: {
  orderId: string;
  shipment: AdminShipment;
  busy: boolean;
  onAction: (action: ShipmentAction) => void;
}) {
  const lastAttempt = shipment.attempts[shipment.attempts.length - 1];
  const historyQuery = useQuery({
    queryKey: ["admin-shipment-tracking", orderId, shipment._id],
    queryFn: () => getShipmentTrackingHistory(orderId, shipment._id),
  });
  return (
    <article className="space-y-4 rounded-xl border border-white/10 bg-slate-900/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="font-medium text-white">
            {shipment.providerId} · {shipment.warehouse.warehouseName}
          </h4>
          <p className="mt-1 text-xs capitalize text-gray-400">
            Booking: {formatStatus(shipment.bookingState)}
            {shipment.tracking.status !== "unknown" &&
              ` · Tracking: ${formatStatus(shipment.tracking.status)}`}
          </p>
        </div>
        <div className="text-right text-xs text-gray-400">
          {shipment.awb && <p>AWB: {shipment.awb}</p>}
          {shipment.providerShipmentReference && (
            <p>Provider ref: {shipment.providerShipmentReference}</p>
          )}
        </div>
      </div>

      <div className="grid gap-3 text-xs text-gray-400 sm:grid-cols-3">
        <p>
          Quoted courier cost: {shipment.quotedCourierCost.currency}{" "}
          {shipment.quotedCourierCost.amount.toFixed(2)}
        </p>
        {shipment.actualCourierCost?.amount != null && (
          <p>
            Actual courier cost: {shipment.actualCourierCost.currency}{" "}
            {shipment.actualCourierCost.amount.toFixed(2)}
          </p>
        )}
        <p>
          Selection: {shipment.selection.mode.replace(/_/g, " ")}
          {shipment.selection.override?.reason
            ? ` — ${shipment.selection.override.reason}`
            : ""}
        </p>
      </div>

      <p className="text-xs text-gray-400">
        Destination: {shipment.destination.fullName} ·{" "}
        {shipment.destination.addressLine1}, {shipment.destination.city},{" "}
        {shipment.destination.state} {shipment.destination.postalCode}
      </p>

      {shipment.selection.comparisons.length > 0 && (
        <div className="space-y-1 text-xs text-gray-500">
          <p className="font-medium uppercase tracking-wide">
            Courier comparison
          </p>
          {shipment.selection.comparisons.map((comparison) => (
            <p key={comparison.providerId}>
              {comparison.providerId}:{" "}
              {comparison.serviceable ? "serviceable" : "not serviceable"}
              {comparison.estimatedCost != null &&
                ` · ${comparison.currency ?? ""} ${comparison.estimatedCost.toFixed(2)}`}
              {comparison.selected ? " · selected" : ""}
              {comparison.reason ? ` · ${comparison.reason}` : ""}
            </p>
          ))}
        </div>
      )}

      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">
          Packages
        </p>
        <div className="space-y-2">
          {shipment.packages.map((packageItem) => (
            <div
              key={`${packageItem.packageNumber}-${packageItem.orderItemIndex}`}
              className="rounded-lg border border-white/5 p-3 text-xs text-gray-400"
            >
              <p className="text-gray-200">
                Package {packageItem.packageNumber} · Qty {packageItem.quantity}
              </p>
              <p className="mt-1">
                {packageItem.lengthCm} × {packageItem.widthCm} ×{" "}
                {packageItem.heightCm} cm · {packageItem.actualWeightKg} kg
                actual · {packageItem.chargeableWeightKg} kg chargeable
              </p>
            </div>
          ))}
        </div>
      </div>

      {lastAttempt?.safeMessage && (
        <p className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-200">
          {lastAttempt.safeMessage}
        </p>
      )}

      {shipment.attempts.length > 0 && (
        <div className="space-y-1 text-xs text-gray-500">
          <p className="font-medium uppercase tracking-wide">Attempt history</p>
          {shipment.attempts.map((attempt, index) => (
            <p key={`${attempt.operation}-${attempt.requestedAt}-${index}`}>
              {new Date(attempt.requestedAt).toLocaleString()} ·{" "}
              {attempt.operation} · {formatStatus(attempt.status)}
              {attempt.errorCode ? ` · ${attempt.errorCode}` : ""}
              {attempt.safeMessage ? ` — ${attempt.safeMessage}` : ""}
            </p>
          ))}
        </div>
      )}

      {shipment.tracking.events.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
            Legacy tracking history
          </p>
          {shipment.tracking.events.map((event, index) => (
            <p
              key={`${event.occurredAt ?? "event"}-${index}`}
              className="text-xs text-gray-400"
            >
              {event.occurredAt
                ? new Date(event.occurredAt).toLocaleString()
                : "Time unavailable"}{" "}
              · {formatStatus(event.status)}
              {event.description ? ` — ${event.description}` : ""}
            </p>
          ))}
        </div>
      )}

      {shipment.tracking.status === "exception" ||
      shipment.tracking.status === "lost" ? (
        <p className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-200">
          Operational tracking exception: {formatStatus(shipment.tracking.status)}.
          Review the event history; the order and payment were not changed automatically.
        </p>
      ) : null}

      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
          Accepted tracking event history
        </p>
        {historyQuery.isLoading && (
          <p className="text-xs text-gray-500">Loading tracking events...</p>
        )}
        {historyQuery.error && (
          <p className="text-xs text-red-300">Failed to load tracking events.</p>
        )}
        {historyQuery.data?.events.map((event) => (
          <div
            key={event._id}
            className="rounded-lg border border-white/5 p-3 text-xs text-gray-400"
          >
            <p className="text-gray-200">
              {event.occurredAt
                ? new Date(event.occurredAt).toLocaleString()
                : event.timestampIssue === "invalid"
                  ? "Invalid provider timestamp"
                  : "Provider timestamp missing"}{" "}
              · {formatStatus(event.status)} · {formatStatus(event.processingStatus)}
            </p>
            <p className="mt-1">
              {event.description || event.eventCode}
              {event.location &&
                ` · ${[event.location.city, event.location.state, event.location.country]
                  .filter(Boolean)
                  .join(", ")}`}
            </p>
            {event.safeFailureMessage && (
              <p className="mt-1 text-amber-200">{event.safeFailureMessage}</p>
            )}
            {event.ignoredReason && (
              <p className="mt-1 text-gray-500">{event.ignoredReason}</p>
            )}
            {event.processingStatus === "failed" && (
              <button
                type="button"
                disabled={busy}
                className={`${buttonClass} mt-2`}
                onClick={() =>
                  onAction({
                    type: "retry-tracking-event",
                    shipmentId: shipment._id,
                    eventId: event._id,
                  })
                }
              >
                Retry event processing
              </button>
            )}
          </div>
        ))}
        {historyQuery.data?.receipts.some(
          (receipt) => receipt.outcome === "duplicate"
        ) && (
          <p className="text-[11px] text-gray-500">
            Duplicate provider deliveries were recorded and deduplicated.
          </p>
        )}
        {historyQuery.data?.receipts.some(
          (receipt) => receipt.outcome !== "duplicate"
        ) && (
          <div className="space-y-1">
            <p className="text-[11px] font-medium uppercase tracking-wide text-gray-600">
              Receipt outcomes
            </p>
            {historyQuery.data.receipts.map((receipt) => (
              <p
                key={receipt._id}
                className="text-[11px] text-gray-500"
              >
                {new Date(receipt.receivedAt).toLocaleString()} ·{" "}
                {formatStatus(receipt.source)} ·{" "}
                {formatStatus(receipt.outcome)}
                {receipt.failureCode ? ` · ${receipt.failureCode}` : ""}
                {receipt.safeMessage ? ` — ${receipt.safeMessage}` : ""}
                {receipt.actor ? ` · admin ${receipt.actor.slice(-6)}` : ""}
              </p>
            ))}
          </div>
        )}
      </div>

      {shipment.label?.url && (
        <a
          href={shipment.label.url}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-violet-300 underline"
        >
          Open shipping label
        </a>
      )}

      <div className="flex flex-wrap gap-2">
        {shipment.bookingState === "booking_unknown" &&
          shipment.providerCapabilities.shipmentReconciliation && (
            <button
              type="button"
              disabled={busy}
              className={buttonClass}
              onClick={() =>
                onAction({ type: "reconcile", shipmentId: shipment._id })
              }
            >
              Reconcile booking
            </button>
          )}
        {shipment.bookingState === "booking_failed" &&
          lastAttempt?.retryable &&
          shipment.providerCapabilities.shipmentCreation && (
            <button
              type="button"
              disabled={busy}
              className={buttonClass}
              onClick={() =>
                onAction({ type: "retry", shipmentId: shipment._id })
              }
            >
              Retry confirmed failure
            </button>
          )}
        {shipment.bookingState === "booked" && (
          <>
            {shipment.providerCapabilities.tracking && (
              <button
                type="button"
                disabled={busy}
                className={buttonClass}
                onClick={() =>
                  onAction({ type: "tracking", shipmentId: shipment._id })
                }
              >
                Refresh tracking
              </button>
            )}
            {shipment.providerCapabilities.labelRetrieval && (
              <button
                type="button"
                disabled={busy}
                className={buttonClass}
                onClick={() =>
                  onAction({ type: "label", shipmentId: shipment._id })
                }
              >
                Refresh label
              </button>
            )}
            {shipment.providerCapabilities.cancellation &&
              shipment.tracking.status !== "delivered" && (
              <button
                type="button"
                disabled={busy}
                className={buttonClass}
                onClick={() =>
                  onAction({ type: "cancel", shipmentId: shipment._id })
                }
              >
                Cancel shipment
              </button>
            )}
          </>
        )}
        {shipment.bookingState === "cancellation_unknown" &&
          (shipment.providerCapabilities.cancellationReconciliation ? (
            <button
              type="button"
              disabled={busy}
              className={buttonClass}
              onClick={() =>
                onAction({ type: "reconcile", shipmentId: shipment._id })
              }
            >
              Reconcile cancellation
            </button>
          ) : (
            <p className="text-xs text-amber-200">
              Cancellation outcome is unknown. Automatic reconciliation is
              unavailable for this courier; do not repeat cancellation.
            </p>
          ))}
      </div>
      <p className="text-[11px] text-gray-600">
        Order {orderId.slice(-8).toUpperCase()} ·{" "}
        {new Date(shipment.createdAt).toLocaleString()}
      </p>
    </article>
  );
}

function ShipmentOperations({ order }: ShipmentOperationsProps) {
  const queryClient = useQueryClient();
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [providerId, setProviderId] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const shipmentsQuery = useQuery({
    queryKey: ["admin-order-shipments", order._id],
    queryFn: async () => (await getOrderShipments(order._id)).data,
  });
  const mutation = useMutation({
    mutationFn: async (action: ShipmentAction) => {
      if (action.type === "generate") {
        return generateOrderShipments(order._id);
      }
      if (action.type === "generate-override") {
        return generateOrderShipments(order._id, {
          providerId: action.providerId,
          reason: action.reason,
        });
      }
      if (action.type === "retry") {
        return retryShipment(order._id, action.shipmentId);
      }
      if (action.type === "reconcile") {
        return reconcileShipment(order._id, action.shipmentId);
      }
      if (action.type === "tracking") {
        return refreshShipmentTracking(order._id, action.shipmentId);
      }
      if (action.type === "retry-tracking-event") {
        return retryShipmentTrackingEvent(
          order._id,
          action.shipmentId,
          action.eventId
        );
      }
      if (action.type === "label") {
        return refreshShipmentLabel(order._id, action.shipmentId);
      }
      return cancelShipment(order._id, action.shipmentId);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["admin-order-shipments", order._id],
        }),
        queryClient.invalidateQueries({
          queryKey: ["admin-shipment-tracking", order._id],
        }),
        queryClient.invalidateQueries({
          queryKey: ["admin-order", order._id],
        }),
        queryClient.invalidateQueries({ queryKey: ["admin-orders"] }),
      ]);
    },
  });

  const shipments = shipmentsQuery.data ?? [];
  const canGenerate =
    order.paymentStatus === "paid" &&
    order.paymentCaptureStatus === "captured" &&
    order.reservationRequired === true &&
    order.inventoryStatus === "deducted" &&
    order.fulfilmentStatus === "ready" &&
    ["confirmed", "processing"].includes(order.orderStatus) &&
    shipments.length === 0;

  const runAction = (action: ShipmentAction) => {
    mutation.mutate(action);
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-white">Courier shipments</h3>
          <p className="mt-1 text-xs text-gray-500">
            A booking with an unknown outcome must be reconciled before retry.
          </p>
        </div>
        {canGenerate && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={mutation.isPending}
              className={buttonClass}
              onClick={() => runAction({ type: "generate" })}
            >
              Generate shipments
            </button>
            <button
              type="button"
              disabled={mutation.isPending}
              className={buttonClass}
              onClick={() => setOverrideOpen((open) => !open)}
            >
              {overrideOpen ? "Close override" : "Override courier"}
            </button>
          </div>
        )}
      </div>

      {overrideOpen && canGenerate && (
        <form
          className="grid gap-3 rounded-xl border border-white/10 bg-slate-900/60 p-4 sm:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault();
            runAction({
              type: "generate-override",
              providerId,
              reason: overrideReason,
            });
          }}
        >
          <label className="text-xs text-gray-400">
            Courier provider ID
            <input
              required
              value={providerId}
              onChange={(event) => setProviderId(event.target.value)}
              className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </label>
          <label className="text-xs text-gray-400 sm:col-span-2">
            Required override reason
            <input
              required
              minLength={10}
              maxLength={500}
              value={overrideReason}
              onChange={(event) => setOverrideReason(event.target.value)}
              className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </label>
          <button
            type="submit"
            disabled={mutation.isPending}
            className={`${buttonClass} sm:col-span-3 sm:justify-self-end`}
          >
            Generate with audited override
          </button>
        </form>
      )}

      {mutation.error && (
        <p className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-300">
          {getErrorMessage(mutation.error)}
        </p>
      )}

      {shipmentsQuery.isLoading && (
        <p className="text-sm text-gray-500">Loading shipment details...</p>
      )}
      {shipmentsQuery.error && (
        <p className="text-sm text-red-300">Failed to load shipment details.</p>
      )}
      {!shipmentsQuery.isLoading &&
        !shipmentsQuery.error &&
        shipments.length === 0 && (
          <p className="rounded-xl border border-white/10 bg-slate-900/60 p-4 text-sm text-gray-500">
            No shipments have been generated for this order.
          </p>
        )}
      <div className="space-y-3">
        {shipments.map((shipment) => (
          <ShipmentCard
            key={shipment._id}
            orderId={order._id}
            shipment={shipment}
            busy={mutation.isPending}
            onAction={runAction}
          />
        ))}
      </div>
    </section>
  );
}

export default ShipmentOperations;
