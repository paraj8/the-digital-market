import { useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  cancelShipment,
  downloadShipmentLabelDocument,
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

type ShipmentBookingAction = Extract<
  ShipmentAction,
  { type: "generate" | "generate-override" }
>;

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
  "return_to_origin",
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
    ["Order snapshots", preview.snapshotsReady],
    ["Delivery address", preview.addressReady],
    ["Warehouse / pickup location", preview.warehouseReady],
    ["Package measurements", preview.packageMeasurementsReady],
  ] as const;
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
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
      {preview.diagnostics.length > 0 && (
        <section
          aria-label="Shipment technical diagnostics"
          className="rounded-lg border border-white/5 bg-slate-950/40 p-3"
        >
          <p className="text-xs font-medium text-gray-300">
            Technical diagnostics
          </p>
          <ul className="mt-2 space-y-2">
            {preview.diagnostics.map((diagnostic, index) => (
              <li
                key={`${diagnostic.code}-${index}`}
                className="text-xs text-gray-400"
              >
                <span className="font-mono text-amber-200">
                  {diagnostic.code}
                </span>
                <span className="ml-2">{diagnostic.message}</span>
                {(diagnostic.expected !== undefined ||
                  diagnostic.actual !== undefined) && (
                  <span className="ml-2">
                    Expected: {String(diagnostic.expected ?? "—")} · Actual:{" "}
                    {String(diagnostic.actual ?? "—")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
        <p className="text-xs font-medium text-amber-200">
          {preview.bookingEnabled
            ? "Shipment creation is available after administrator confirmation."
            : "Shipment creation is unavailable under the current operation and order readiness."}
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
  const [labelDownloadBusy, setLabelDownloadBusy] = useState(false);
  const [labelDownloadError, setLabelDownloadError] = useState<string | null>(
    null
  );
  const lastAttempt = shipment.attempts[shipment.attempts.length - 1];
  const isDelivered = shipment.tracking.status === "delivered";
  const returnReviewRequired =
    Boolean(shipment.tracking.handedOverAt) ||
    RETURN_REVIEW_TRACKING_STATUSES.has(shipment.tracking.status);
  const historyQuery = useQuery({
    queryKey: ["admin-shipment-tracking", orderId, shipment._id],
    queryFn: () => getShipmentTrackingHistory(orderId, shipment._id),
  });
  const labelReady =
    shipment.label?.contentType === "application/pdf" &&
    Boolean(shipment.label.retrievedAt);

  const openSavedLabel = async (openForPrinting: boolean) => {
    const printWindow = openForPrinting
      ? window.open("about:blank", "_blank")
      : null;
    if (printWindow) printWindow.opener = null;
    setLabelDownloadBusy(true);
    setLabelDownloadError(null);
    try {
      const blob = await downloadShipmentLabelDocument(
        orderId,
        shipment._id
      );
      const objectUrl = URL.createObjectURL(blob);
      if (openForPrinting && printWindow) {
        printWindow.location.href = objectUrl;
      } else {
        printWindow?.close();
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        const safeAwb = (shipment.awb || "")
          .replace(/[^A-Za-z0-9_-]/g, "")
          .slice(0, 80);
        anchor.download = `shipping-label-${safeAwb || "shipment"}.pdf`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        if (openForPrinting) {
          setLabelDownloadError(
            "The print tab was blocked; the PDF was downloaded instead."
          );
        }
      }
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    } catch (error) {
      printWindow?.close();
      setLabelDownloadError(getErrorMessage(error));
    } finally {
      setLabelDownloadBusy(false);
    }
  };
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
            <div key={`${attempt.operation}-${attempt.requestedAt}-${index}`}>
              <p>
                {new Date(attempt.requestedAt).toLocaleString()} ·{" "}
                {attempt.operation} · {formatStatus(attempt.status)}
                {attempt.result ? ` · ${formatStatus(attempt.result)}` : ""}
                {attempt.errorCode ? ` · ${attempt.errorCode}` : ""}
                {attempt.safeMessage ? ` — ${attempt.safeMessage}` : ""}
              </p>
              {attempt.providerDiagnostic && (
                <details className="mt-1 rounded border border-white/5 bg-slate-950/40 p-2">
                  <summary className="cursor-pointer text-gray-400">
                    Sanitized provider diagnostic · HTTP{" "}
                    {attempt.providerDiagnostic.httpStatus ?? "unavailable"}
                  </summary>
                  <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words text-[10px] text-gray-500">
                    {JSON.stringify(attempt.providerDiagnostic.response, null, 2)}
                  </pre>
                </details>
              )}
            </div>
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
      shipment.tracking.status === "lost" ||
      shipment.tracking.status === "return_to_origin" ? (
        <p className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-200">
          Operational tracking exception: {formatStatus(shipment.tracking.status)}.
          Review the event history; no refund or inventory restoration is automatic.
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
                ? shipment.tracking.status === "return_to_origin"
                  ? "Delhivery has reported return-to-origin movement. Review the shipment manually; refunds and inventory restoration are not automatic."
                  : "Courier handover or a terminal tracking status is recorded. Verify any return directly with Delhivery; refunds and inventory restoration are not automatic."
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
            Delhivery tracking refresh is unavailable in the current production
            capability configuration.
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
              disabled={busy || !currentCapabilities?.labelGeneration}
              className={buttonClass}
              onClick={() =>
                onAction({
                  type: "label",
                  shipmentId: shipment._id,
                  pdfSize: labelSize,
                })
              }
            >
              Retrieve {labelSize} label
            </button>
            {labelReady && (
              <>
                <button
                  type="button"
                  disabled={busy || labelDownloadBusy}
                  onClick={() => void openSavedLabel(false)}
                  className={buttonClass}
                >
                  {labelDownloadBusy ? "Downloading PDF..." : "Download PDF"}
                </button>
                <button
                  type="button"
                  disabled={busy || labelDownloadBusy}
                  onClick={() => void openSavedLabel(true)}
                  className={buttonClass}
                >
                  Open PDF to print
                </button>
              </>
            )}
            {labelDownloadError && (
              <p role="alert" className="basis-full text-xs text-red-300">
                {labelDownloadError}
              </p>
            )}
            {!currentCapabilities?.labelGeneration && (
              <p className="basis-full text-xs text-amber-200">
                Label retrieval is unavailable in the current production
                capability configuration.
              </p>
            )}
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
            {shipment.providerCapabilities.cancellationReconciliation &&
              currentCapabilities?.cancellationReconciliation &&
              !returnReviewRequired && (
                <button
                  type="button"
                  disabled={busy}
                  className={buttonClass}
                  onClick={() =>
                    onAction({ type: "reconcile", shipmentId: shipment._id })
                  }
                >
                  Reconcile external cancellation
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
              Shipment cancellation is unavailable because its production
              capability is not enabled or its response could not be verified.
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
  const [bookingConfirmation, setBookingConfirmation] =
    useState<ShipmentBookingAction | null>(null);
  const [cancelConfirmation, setCancelConfirmation] = useState<
    Extract<ShipmentAction, { type: "cancel" }> | null
  >(null);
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
      setBookingConfirmation(null);
      setCancelConfirmation(null);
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
    readinessQuery.data?.bookingEnabled === true &&
    readinessQuery.data?.payloadReady === true &&
    courierCapabilities.some(
      (provider) =>
        provider.serviceability &&
        provider.rateEstimation &&
        provider.shipmentBooking
    );

  const runAction = (action: ShipmentAction) => {
    if (action.type === "cancel") {
      setCancelConfirmation(action);
      return;
    }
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

      <details className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
        <summary className="cursor-pointer font-semibold text-white">
          Technical courier diagnostics
        </summary>
        <p className="mt-2 text-xs text-gray-500">
          Status distinguishes live-verified operations from operations available
          for administrator production testing. Unimplemented operations remain
          unavailable.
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
            ["Serviceability", provider.serviceability, "serviceability"],
            ["Rate estimation", provider.rateEstimation, "rateEstimate"],
            ["Expected delivery time", provider.expectedTat, "expectedTat"],
            ["Shipment booking", provider.shipmentBooking, "createShipment"],
            [
              "Booking reconciliation",
              provider.bookingReconciliation,
              "reconcileShipment",
            ],
            [
              "Cancellation reconciliation",
              provider.cancellationReconciliation,
              "reconcileShipment",
            ],
            ["Label generation", provider.labelGeneration, "retrieveLabel"],
            ["Shipment cancellation", provider.shipmentCancellation, "cancelShipment"],
            ["Tracking refresh", provider.trackingRefresh, "trackShipment"],
            ["Webhook verification", provider.webhooks, "trackingWebhookVerification"],
            ["Pickup scheduling", provider.pickupScheduling, "pickupScheduling"],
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
                    : provider.configurationStatus === "manual_testing_enabled"
                      ? "Production manual testing enabled"
                      : "Contract not configured"}
                </p>
              </div>
              <ul className="mt-2 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                {capabilities.map(([label, available, operation]) => {
                  const status = available
                    ? provider.operationStatuses[operation] ?? "incomplete"
                    : "incomplete";
                  return (
                  <li
                    key={label}
                    className={
                      status === "live_verified"
                        ? "text-green-300"
                        : status === "manual_testing"
                          ? "text-amber-200"
                          : "text-gray-500"
                    }
                  >
                    {label}: {formatStatus(status)}
                  </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-xs text-gray-500">
                Unavailable capabilities are not exposed as working shipment
                actions. Diagnostics do not make a live courier request.
              </p>
              {provider.configurationStatus !==
                "verified_contract_configured" &&
                provider.configurationStatus !== "manual_testing_enabled" && (
                <p className="mt-2 text-xs text-amber-200">
                  Courier operations stay disabled until their implementation
                  and account configuration are available.
                </p>
              )}
            </div>
          );
        })}
      </details>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-white">Courier shipments</h3>
            {courierCapabilities.some(
              (provider) => provider.manualTestingEnabled
            ) && (
              <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-1 text-[10px] font-medium uppercase tracking-wide text-amber-200">
                Production Testing
              </span>
            )}
          </div>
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
              onClick={() => setBookingConfirmation({ type: "generate" })}
            >
              Create shipment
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
          <>
            <p className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-200">
              Shipment creation is unavailable until the provider booking
              contract and this order&apos;s shipment preparation are verified.
            </p>
            {readinessQuery.data?.bookingBlockers.map((blocker) => (
              <p key={blocker} className="text-xs text-gray-400">
                {blocker}
              </p>
            ))}
          </>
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
            setBookingConfirmation({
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
      {bookingConfirmation && readinessQuery.data && (
        <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !mutation.isPending) {
            setBookingConfirmation(null);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !mutation.isPending) {
            setBookingConfirmation(null);
          }
        }}
        >
        <section
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="shipment-create-confirm-title"
          aria-describedby="shipment-create-confirm-description"
          className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 p-5 shadow-2xl sm:p-6"
        >
          <h2
            id="shipment-create-confirm-title"
            className="text-lg font-semibold text-white"
          >
            Create a real Delhivery shipment?
          </h2>
          <p
            id="shipment-create-confirm-description"
            className="mt-2 text-sm leading-6 text-amber-200"
          >
            Confirmation sends a live carrier request and may allocate an AWB
            or incur courier charges. If the result is uncertain, reconcile
            the booking before attempting anything again. This will not
            change the historical payment amount or charge the customer again.
          </p>
          <dl className="mt-4 grid gap-3 rounded-xl border border-white/10 bg-slate-900/60 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-gray-500">Order reference</dt>
              <dd className="mt-1 break-all text-gray-200">{order._id}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">Payment mode</dt>
              <dd className="mt-1 text-gray-200">Prepaid</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">
                Estimated courier cost
              </dt>
              <dd className="mt-1 text-gray-200">
                {readinessQuery.data.quotedCourierCost?.amount != null &&
                readinessQuery.data.quotedCourierCost.currency
                  ? `${readinessQuery.data.quotedCourierCost.currency} ${readinessQuery.data.quotedCourierCost.amount.toFixed(2)}`
                  : "No courier estimate is saved on this quote"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">Package count</dt>
              <dd className="mt-1 text-gray-200">
                {readinessQuery.data.packageCount}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-gray-500">Delivery address</dt>
              <dd className="mt-1 break-words text-gray-200">
                {[
                  order.shippingDestination?.fullName ??
                    order.shippingAddress.fullName,
                  order.shippingDestination?.phone ??
                    order.shippingAddress.phone,
                  order.shippingDestination?.addressLine1 ??
                    order.shippingAddress.addressLine1,
                  order.shippingDestination?.addressLine2 ??
                    order.shippingAddress.addressLine2,
                  order.shippingDestination?.city ?? order.shippingAddress.city,
                  order.shippingDestination?.state ?? order.shippingAddress.state,
                  order.shippingDestination?.postalCode ??
                    order.shippingAddress.postalCode,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </dd>
            </div>
          </dl>
          <div className="mt-4 space-y-3">
            {readinessQuery.data.groups.map((group) => (
              <article
                key={group.shipmentReference}
                className="rounded-xl border border-white/10 bg-slate-900/60 p-4"
              >
                <h3 className="text-sm font-semibold text-white">
                  {group.warehouse.name} ({group.warehouse.code})
                </h3>
                <p className="mt-1 text-xs text-gray-400">
                  Registered Delhivery pickup:{" "}
                  {group.warehouse.pickupLocationName || "not available"}
                </p>
                <div className="mt-3 space-y-2">
                  {group.packages.map((packageItem) => (
                    <div
                      key={`${group.shipmentReference}-${packageItem.packageNumber}`}
                      className="rounded-lg border border-white/5 p-3 text-xs text-gray-300"
                    >
                      <p className="font-medium text-gray-100">
                        Package {packageItem.packageNumber} · Qty{" "}
                        {packageItem.quantity}
                      </p>
                      {packageItem.contents.map((content, index) => (
                        <p key={`${content.sku}-${index}`} className="mt-1">
                          {content.title || content.sku || "Order item"} · Qty{" "}
                          {content.quantity}
                        </p>
                      ))}
                      <p className="mt-1 text-gray-400">
                        {packageItem.lengthCm} × {packageItem.widthCm} ×{" "}
                        {packageItem.heightCm} cm ·{" "}
                        {packageItem.actualWeightKg} kg gross ·{" "}
                        {packageItem.chargeableWeightKg} kg chargeable
                      </p>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
          {mutation.error && (
            <p role="alert" className="mt-4 text-sm text-red-300">
              {getErrorMessage(mutation.error)}
            </p>
          )}
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={mutation.isPending}
              onClick={() => setBookingConfirmation(null)}
              className={buttonClass}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={mutation.isPending || !canGenerate}
              onClick={() => mutation.mutate(bookingConfirmation)}
              className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mutation.isPending ? "Creating shipment..." : "Confirm create shipment"}
            </button>
          </div>
        </section>
        </div>
      )}
      {cancelConfirmation && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="shipment-cancel-confirm-title"
            aria-describedby="shipment-cancel-confirm-description"
            className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-950 p-5 shadow-2xl sm:p-6"
          >
            <h2
              id="shipment-cancel-confirm-title"
              className="text-lg font-semibold text-white"
            >
              Cancel the real Delhivery shipment?
            </h2>
            <p
              id="shipment-cancel-confirm-description"
              className="mt-2 text-sm leading-6 text-amber-200"
            >
              This sends a live cancellation request to Delhivery. Courier
              charges or return movement may apply. It will not refund the
              customer or restore inventory. If the result is uncertain, use
              reconciliation and do not submit cancellation again.
            </p>
            {mutation.error && (
              <p role="alert" className="mt-4 text-sm text-red-300">
                {getErrorMessage(mutation.error)}
              </p>
            )}
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={mutation.isPending}
                onClick={() => setCancelConfirmation(null)}
                className={buttonClass}
              >
                Keep shipment
              </button>
              <button
                type="button"
                disabled={mutation.isPending}
                onClick={() => mutation.mutate(cancelConfirmation)}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {mutation.isPending
                  ? "Submitting cancellation..."
                  : "Confirm cancellation"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

export default ShipmentOperations;
