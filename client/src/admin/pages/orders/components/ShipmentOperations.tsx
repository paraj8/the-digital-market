import { useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  cancelShipment,
  getCourierCapabilities,
  generateOrderShipments,
  getOrderShipments,
  getShipmentReadinessPreview,
  getShipmentTrackingHistory,
  reconcileShipment,
  refreshShipmentLabel,
  refreshShipmentTracking,
  retryShipment,
  retryShipmentTrackingEvent,
  type AdminOrder,
  type AdminShipment,
  type AdminCourierCapabilities,
  type AdminShipmentReadinessPreview,
} from "../../../api/adminOrderApi";
import ReturnReadinessPanel from "./ReturnReadinessPanel";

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
  | { type: "label"; shipmentId: string; pdfSize: "A4" | "4R" }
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

const RETURN_REVIEW_TRACKING_STATUSES = new Set([
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delivery_attempted",
  "delivered",
  "exception",
  "lost",
]);

function ShipmentReadinessPreview({
  preview,
  isLoading,
  error,
}: {
  preview?: AdminShipmentReadinessPreview;
  isLoading: boolean;
  error: boolean;
}) {
  if (isLoading) {
    return (
      <p className="text-sm text-gray-400">
        Loading read-only shipment readiness...
      </p>
    );
  }
  if (error || !preview) {
    return (
      <p role="alert" className="text-sm text-red-300">
        Shipment readiness preview could not be loaded.
      </p>
    );
  }

  const checks = [
    ["Payment", preview.paymentReady],
    ["Inventory", preview.inventoryReady],
    ["Delivery address", preview.addressReady],
    ["Warehouse / pickup location", preview.warehouseReady],
    ["Package measurements", preview.packageMeasurementsReady],
  ] as const;
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {checks.map(([label, ready]) => (
          <div
            key={label}
            className="rounded-lg border border-white/5 bg-slate-950/40 p-3"
          >
            <p className="text-xs text-gray-400">{label}</p>
            <p
              className={
                ready
                  ? "mt-1 text-sm text-emerald-300"
                  : "mt-1 text-sm text-amber-200"
              }
            >
              {ready ? "Ready" : "Blocked"}
            </p>
          </div>
        ))}
      </div>
      <p className="text-sm text-gray-300">
        {preview.packageCount} package(s) · {preview.shipmentCount} shipment
        group(s) · {formatStatus(preview.classification)}
      </p>
      {preview.groups.map((group) => (
        <article
          key={group.shipmentReference}
          className="rounded-lg border border-white/5 bg-slate-950/30 p-3"
        >
          <p className="break-all text-xs text-gray-300">
            Reference: {group.shipmentReference}
          </p>
          <p className="mt-1 text-xs text-gray-400">
            {group.warehouse.name} ({group.warehouse.code}) ·{" "}
            {group.packageCount} package(s) ·{" "}
            {formatStatus(group.classification)} · pickup{" "}
            {formatStatus(group.warehouse.pickupLocationStatus)}
          </p>
          {group.blockers.length > 0 && (
            <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-amber-200">
              {group.blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          )}
        </article>
      ))}
      {preview.blockers.length > 0 && (
        <ul className="list-inside list-disc space-y-1 text-xs text-amber-200">
          {preview.blockers.map((blocker) => (
            <li key={blocker}>{blocker}</li>
          ))}
        </ul>
      )}
      <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
        <p className="text-xs font-medium text-amber-200">
          Preview only · Shipment booking and AWB allocation are disabled.
        </p>
        {preview.bookingBlockers.map((blocker) => (
          <p key={blocker} className="mt-1 text-xs text-gray-400">
            {blocker}
          </p>
        ))}
      </div>
    </div>
  );
}

function PickupReadinessPanel({
  preview,
  isLoading,
  error,
}: {
  preview?: AdminShipmentReadinessPreview;
  isLoading: boolean;
  error: boolean;
}) {
  const [pickupDate, setPickupDate] = useState("");
  const [pickupTime, setPickupTime] = useState("");

  return (
    <section className="space-y-3 rounded-xl border border-white/10 bg-slate-900/60 p-4">
      <div>
        <h3 className="font-semibold text-white">Pickup readiness</h3>
        <p className="mt-1 text-xs text-gray-500">
          Counts are for this order only, grouped by warehouse. They are not a
          warehouse-wide pickup total.
        </p>
      </div>
      {isLoading && (
        <p className="text-sm text-gray-400">
          Loading warehouse pickup readiness...
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-300">
          Pickup readiness could not be loaded.
        </p>
      )}
      {preview && preview.pickupGroups.length === 0 && (
        <p className="text-sm text-gray-400">
          No Delhivery booked packages are available for pickup review.
        </p>
      )}
      {preview?.pickupGroups.map((group) => (
        <article
          key={group.warehouseId}
          className="rounded-lg border border-white/5 bg-slate-950/30 p-3"
        >
          <div className="flex flex-wrap justify-between gap-2">
            <p className="text-sm text-gray-200">
              {group.warehouseName} ({group.warehouseCode})
            </p>
            <p className="text-xs text-gray-400">
              Pickup location:{" "}
              {group.pickupLocationName || "Not configured"} ·{" "}
              {formatStatus(group.pickupLocationStatus)}
            </p>
          </div>
          <p className="mt-2 text-sm text-gray-300">
            {group.candidatePackageCount} status-qualified candidate package(s) ·{" "}
            {group.bookedPackageCount} booked package(s) in this order
          </p>
          {group.blockers.length > 0 && (
            <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-amber-200">
              {group.blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          )}
        </article>
      ))}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-gray-300">
          Proposed pickup date
          <input
            type="date"
            value={pickupDate}
            onChange={(event) => setPickupDate(event.target.value)}
            className="mt-1 block w-full rounded-md border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </label>
        <label className="text-xs text-gray-300">
          Proposed pickup time
          <input
            type="time"
            step="1"
            value={pickupTime}
            onChange={(event) => setPickupTime(event.target.value)}
            className="mt-1 block w-full rounded-md border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </label>
      </div>
      <button type="button" disabled className={buttonClass}>
        Schedule pickup
      </button>
      <p className="text-xs text-amber-200">
        Unavailable: duplicate requests are restricted per warehouse/day until
        the previous request is closed. Existing panel requests and account
        auto-pickup must be checked, and this system has no persisted pickup
        attempt/reconciliation record. No order status changes when a pickup is
        requested.
      </p>
      <p className="text-xs text-gray-500">
        The API documents YYYY-MM-DD and HH:mm:ss formats but does not publish
        date-window, timezone, or cutoff restrictions. A warehouse-wide count
        requires including eligible packages from other orders.
      </p>
    </section>
  );
}

function ShipmentCard({
  orderId,
  shipment,
  busy,
  currentCapabilities,
  onAction,
}: {
  orderId: string;
  shipment: AdminShipment;
  busy: boolean;
  currentCapabilities?: AdminCourierCapabilities;
  onAction: (action: ShipmentAction) => void;
}) {
  const [labelSize, setLabelSize] = useState<"A4" | "4R">("A4");
  const lastAttempt = shipment.attempts[shipment.attempts.length - 1];
  const isDelivered = shipment.tracking.status === "delivered";
  const returnReviewRequired =
    Boolean(shipment.tracking.handedOverAt) ||
    RETURN_REVIEW_TRACKING_STATUSES.has(shipment.tracking.status);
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
            {shipment.tracking.status !== "unknown"
              ? ` · Tracking: ${formatStatus(shipment.tracking.status)}`
              : " · Tracking: not yet available"}
          </p>
        </div>
        <div className="text-right text-xs text-gray-400">
          {shipment.awb && <p>AWB: {shipment.awb}</p>}
          {shipment.providerShipmentReference && (
            <p>Provider ref: {shipment.providerShipmentReference}</p>
          )}
          <p>
            Last successful tracking refresh:{" "}
            {shipment.tracking.lastFetchedAt
              ? new Date(shipment.tracking.lastFetchedAt).toLocaleString()
              : "Unavailable"}
          </p>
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
                Package {packageItem.packageNumber} · Qty{" "}
                {packageItem.contents?.reduce(
                  (total, content) => total + content.quantity,
                  0
                ) ?? packageItem.quantity ?? "unavailable"}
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
              {attempt.result ? ` · ${formatStatus(attempt.result)}` : ""}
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
      {shipment.providerId === "delhivery" && (
        <div className="space-y-1 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
          <p className="text-xs font-medium text-amber-100">
            Return / RTO review
          </p>
          <p className="text-xs text-gray-300">
            {isDelivered
              ? "Delivery is recorded; no return status is inferred."
              : returnReviewRequired
                ? "Courier handover or a terminal tracking status is recorded. Verify any return directly with Delhivery; this integration does not normalize or reconcile RTO statuses."
                : "No verified return status is available."}
          </p>
          <p className="text-xs text-gray-500">
            No return event automatically changes inventory or payment.
          </p>
        </div>
      )}
      {shipment.providerId === "delhivery" &&
        shipment.bookingState === "booked" &&
        !currentCapabilities?.trackingRefresh && (
          <p className="text-xs text-amber-200">
            Delhivery tracking refresh is unavailable until its response
            contract is verified.
          </p>
        )}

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

      {shipment.providerId !== "delhivery" && shipment.label?.url && (
        <a
          href={shipment.label.url}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-violet-300 underline"
        >
          Open shipping label
        </a>
      )}
      {shipment.providerId === "delhivery" &&
        shipment.bookingState === "booked" && (
          <div className="flex flex-wrap items-end gap-3 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
            <label className="text-xs text-gray-300">
              Label size
              <select
                className="mt-1 block rounded-md border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
                value={labelSize}
                onChange={(event) =>
                  setLabelSize(event.target.value === "4R" ? "4R" : "A4")
                }
              >
                <option value="A4">A4 (8 × 11)</option>
                <option value="4R">4R (4 × 6)</option>
              </select>
            </label>
            <button
              type="button"
              disabled
              className={buttonClass}
              onClick={() =>
                onAction({
                  type: "label",
                  shipmentId: shipment._id,
                  pdfSize: labelSize,
                })
              }
            >
              Generate / print label
            </button>
            <p className="basis-full text-xs text-amber-200">
              Unavailable: Delhivery documents do not specify the response
              schema or a verified document content-type/URL contract. Existing
              Delhivery label links are hidden because they may be temporary.
            </p>
          </div>
        )}

      <div className="flex flex-wrap gap-2">
        {shipment.bookingState === "booking_unknown" &&
          shipment.providerCapabilities.shipmentReconciliation &&
          currentCapabilities?.bookingReconciliation && (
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
          shipment.providerCapabilities.shipmentCreation &&
          currentCapabilities?.shipmentBooking && (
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
            {shipment.providerCapabilities.tracking &&
              currentCapabilities?.trackingRefresh && (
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
            {shipment.providerCapabilities.labelRetrieval &&
              currentCapabilities?.labelGeneration && (
              <button
                type="button"
                disabled={busy}
                className={buttonClass}
                onClick={() =>
                  onAction({
                    type: "label",
                    shipmentId: shipment._id,
                    pdfSize: "A4",
                  })
                }
              >
                Refresh label
              </button>
            )}
            {shipment.providerCapabilities.cancellation &&
              currentCapabilities?.shipmentCancellation &&
              !returnReviewRequired && (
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
        {shipment.bookingState === "booked" &&
          returnReviewRequired && (
            <p className="text-xs text-amber-200">
              {isDelivered
                ? "Shipment cancellation is blocked because delivery is recorded."
                : "Shipment cancellation is blocked after courier handover or a terminal tracking event. Review the return / RTO status instead."}
            </p>
          )}
        {shipment.bookingState === "booked" &&
          !returnReviewRequired &&
          (!shipment.providerCapabilities.cancellation ||
            !currentCapabilities?.shipmentCancellation) && (
            <p className="text-xs text-amber-200">
              Shipment cancellation is unavailable until the provider response
              and reconciliation contracts are verified.
            </p>
          )}
        {shipment.bookingState === "cancellation_unknown" &&
          (shipment.providerCapabilities.cancellationReconciliation &&
          currentCapabilities?.cancellationReconciliation ? (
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
  const readinessQuery = useQuery({
    queryKey: ["admin-order-shipment-readiness", order._id],
    queryFn: async () =>
      (await getShipmentReadinessPreview(order._id)).data,
  });
  const courierCapabilitiesQuery = useQuery({
    queryKey: ["admin-courier-capabilities"],
    queryFn: getCourierCapabilities,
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
        return refreshShipmentLabel(
          order._id,
          action.shipmentId,
          action.pdfSize
        );
      }
      return cancelShipment(order._id, action.shipmentId);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["admin-order-shipments", order._id],
        }),
        queryClient.invalidateQueries({
          queryKey: ["admin-order-shipment-readiness", order._id],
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
  const orderReadyForGeneration =
    order.paymentStatus === "paid" &&
    order.paymentCaptureStatus === "captured" &&
    order.reservationRequired === true &&
    order.inventoryStatus === "deducted" &&
    order.fulfilmentStatus === "ready" &&
    ["confirmed", "processing"].includes(order.orderStatus) &&
    shipments.length === 0;
  const courierCapabilities = courierCapabilitiesQuery.data?.data ?? [];
  const canGenerate =
    orderReadyForGeneration &&
    courierCapabilities.some(
      (provider) =>
        provider.serviceability &&
        provider.rateEstimation &&
        provider.shipmentBooking
    );

  const runAction = (action: ShipmentAction) => {
    mutation.mutate(action);
  };

  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
        <h3 className="font-semibold text-white">
          Shipment readiness preview
        </h3>
        <p className="mb-3 mt-1 text-xs text-gray-500">
          Uses saved order and package snapshots. Does not send consignee
          details to a courier or create a shipment.
        </p>
        <ShipmentReadinessPreview
          preview={readinessQuery.data}
          isLoading={readinessQuery.isLoading}
          error={readinessQuery.isError}
        />
      </div>

      <PickupReadinessPanel
        preview={readinessQuery.data}
        isLoading={readinessQuery.isLoading}
        error={readinessQuery.isError}
      />

      <ReturnReadinessPanel
        orderId={order._id}
        orderItems={order.items}
        shipments={shipments}
        isLoading={shipmentsQuery.isLoading}
        error={shipmentsQuery.isError}
      />

      <div className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
        <h3 className="font-semibold text-white">Courier capabilities</h3>
        <p className="mt-1 text-xs text-gray-500">
          Only operations backed by the verified provider contract are available.
        </p>
        {courierCapabilitiesQuery.isLoading && (
          <p className="mt-3 text-xs text-gray-400">
            Checking configured courier capabilities...
          </p>
        )}
        {courierCapabilitiesQuery.error && (
          <p role="alert" className="mt-3 text-xs text-red-300">
            Courier capability diagnostics could not be loaded. Shipment actions
            remain unavailable until configuration is verified.
          </p>
        )}
        {courierCapabilitiesQuery.data?.data.length === 0 && (
          <p className="mt-3 text-xs text-amber-200">
            No courier provider is registered. Shipment operations are
            unavailable.
          </p>
        )}
        {courierCapabilities.map((provider) => {
          const capabilities = [
            ["Serviceability", provider.serviceability],
            ["Rate estimation", provider.rateEstimation],
            ["Shipment booking", provider.shipmentBooking],
            ["Booking reconciliation", provider.bookingReconciliation],
            [
              "Cancellation reconciliation",
              provider.cancellationReconciliation,
            ],
            ["Label generation", provider.labelGeneration],
            ["Shipment cancellation", provider.shipmentCancellation],
            ["Tracking refresh", provider.trackingRefresh],
            ["Webhook verification", provider.webhooks],
            ["Pickup scheduling", provider.pickupScheduling],
          ] as const;
          return (
            <div
              key={provider.providerId}
              className="mt-3 border-t border-white/5 pt-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-gray-200">
                  {provider.providerId}
                </p>
                <p
                  className={`text-xs ${
                    provider.configurationStatus ===
                    "verified_contract_configured"
                      ? "text-green-300"
                      : "text-amber-200"
                  }`}
                >
                  {provider.configurationStatus ===
                  "verified_contract_configured"
                    ? "Provider operations configured"
                    : "Contract not configured"}
                </p>
              </div>
              <ul className="mt-2 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                {capabilities.map(([label, available]) => (
                  <li
                    key={label}
                    className={
                      available ? "text-green-300" : "text-amber-200"
                    }
                  >
                    {label}: {available ? "available" : "unavailable"}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-gray-500">
                Unavailable capabilities are not exposed as working shipment
                actions. Diagnostics do not make a live courier request.
              </p>
              {provider.configurationStatus !==
                "verified_contract_configured" && (
                <p className="mt-2 text-xs text-amber-200">
                  Courier operations stay disabled until a verified contract and
                  account configuration are supplied.
                </p>
              )}
            </div>
          );
        })}
      </div>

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
      {orderReadyForGeneration &&
        !courierCapabilitiesQuery.isLoading &&
        !courierCapabilitiesQuery.error &&
        !canGenerate && (
          <p className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-200">
            Shipment generation is unavailable because no configured courier
            supports verified shipment booking.
          </p>
        )}
      {!orderReadyForGeneration &&
        ["confirmed", "processing"].includes(order.orderStatus) &&
        shipments.length === 0 && (
          <p className="rounded-lg border border-white/10 bg-slate-900/60 p-3 text-xs text-gray-400">
            Shipment booking requires captured Razorpay payment, ready and
            deducted inventory, an eligible fulfilment state, and no existing
            shipment. The server verifies all requirements before booking.
          </p>
        )}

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
            currentCapabilities={courierCapabilities.find(
              (provider) => provider.providerId === shipment.providerId
            )}
            onAction={runAction}
          />
        ))}
      </div>
    </section>
  );
}

export default ShipmentOperations;
