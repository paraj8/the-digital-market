import { lazy, Suspense, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Check,
  CircleCheck,
  IndianRupee,
  MapPin,
  Package,
  PackageCheck,
  PackagePlus,
  RefreshCw,
  Truck,
  XCircle,
} from "lucide-react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  cancelShipment,
  confirmShipmentRejection,
  downloadShipmentLabelDocument,
  getAdminRefundSummary,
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
  type AdminShipmentRejectionEvidenceInput,
} from "../../../api/adminOrderApi";
import ReturnReadinessPanel from "./ReturnReadinessPanel";
import CopyTextButton from "./CopyTextButton";
import {
  formatCentimeters,
  formatCurrencyAmount,
  formatPackageWeight,
  formatStatusLabel,
  formatOrderReference,
} from "../orderFormatters";

const Package3DViewer = lazy(() =>
  import("../../../components/Package3DViewer")
);

interface ShipmentOperationsProps {
  order: AdminOrder;
  showReturns?: boolean;
  onReviewShipment?: (shipmentId: string) => void;
}

type ShipmentAction =
  | { type: "generate" }
  | { type: "generate-override"; providerId: string; reason: string }
  | { type: "retry"; shipmentId: string }
  | { type: "reconcile"; shipmentId: string }
  | {
      type: "confirm-rejection";
      shipmentId: string;
      evidence: AdminShipmentRejectionEvidenceInput;
    }
  | { type: "tracking"; shipmentId: string }
  | { type: "retry-tracking-event"; shipmentId: string; eventId: string }
  | { type: "label"; shipmentId: string; pdfSize: "A4" | "4R" }
  | { type: "cancel"; shipmentId: string };

type ShipmentBookingAction = Extract<
  ShipmentAction,
  { type: "generate" | "generate-override" | "retry" }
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
  "min-h-11 rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-200 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40";

const formatStatus = formatStatusLabel;

const pickupVerificationLabel = (
  status: "verified" | "unverified" | "missing" | "review_required"
) => {
  if (status === "verified") {
    return "administrator-attested; not live provider-verified";
  }
  if (status === "review_required") return "administrator review required";
  return status === "missing" ? "missing" : "not administrator-attested";
};

const latestBookingAttempt = (shipment: AdminShipment) =>
  (Array.isArray(shipment.attempts) ? [...shipment.attempts] : [])
    .reverse()
    .find((attempt) => attempt.operation === "book");

const canRecordVerifiedRejection = (shipment: AdminShipment) => {
  const attempt = latestBookingAttempt(shipment);
  return Boolean(
    shipment.providerId === "delhivery" &&
      shipment.bookingState === "booking_unknown" &&
      !shipment.awb &&
      !shipment.providerShipmentReference &&
      shipment.providerOrderReference &&
      attempt?.status === "unknown" &&
      attempt.requestedAt &&
      !(Array.isArray(shipment.attempts)
        ? shipment.attempts.some((item) => item.status === "started")
        : false)
  );
};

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

const shipmentProgressStages = [
  { status: "shipment_created", label: "Shipment booked", Icon: PackageCheck },
  { status: "picked_up", label: "Picked up", Icon: PackagePlus },
  { status: "in_transit", label: "In transit", Icon: Truck },
  { status: "out_for_delivery", label: "Out for delivery", Icon: MapPin },
  { status: "delivered", label: "Delivered", Icon: Check },
] as const;

function ShipmentProgress({ shipment }: { shipment: AdminShipment }) {
  const tracking =
    shipment.tracking ?? {
      status: "unknown",
      lastFetchedAt: null,
      handedOverAt: null,
      events: [],
    };
  const attempts = Array.isArray(shipment.attempts) ? shipment.attempts : [];
  const recordedStatuses = new Set([
    tracking.status,
    ...(Array.isArray(tracking.events)
      ? tracking.events.map((event) => event.status)
      : []),
  ]);
  if (tracking.handedOverAt) recordedStatuses.add("picked_up");

  const bookingRecorded = [
    "booked",
    "cancellation_unknown",
    "cancelled",
  ].includes(shipment.bookingState);
  if (bookingRecorded) recordedStatuses.add("shipment_created");

  const currentIndex = shipmentProgressStages.reduce(
    (current, stage, index) =>
      recordedStatuses.has(stage.status) &&
      !(index === 0 &&
        ["cancellation_unknown", "cancelled"].includes(shipment.bookingState))
        ? index
        : current,
    -1
  );
  const trackingException = [
    "exception",
    "lost",
    "return_to_origin",
  ].includes(tracking.status);

  if (shipment.bookingState === "cancelled") {
    const recordedStages = shipmentProgressStages.filter(({ status }) =>
      status === "shipment_created"
        ? bookingRecorded
        : recordedStatuses.has(status)
    );
    const cancellationAttempt = [...attempts]
      .reverse()
      .find(
        (attempt) =>
          attempt.result === "cancellation_confirmed" &&
          attempt.status === "succeeded"
      );
    return (
      <div className="rounded-xl bg-slate-950/45 p-4">
        <p className="mb-4 flex items-center gap-2 text-sm font-medium text-red-200">
          <XCircle size={16} aria-hidden="true" />
          Shipment cancelled
          {cancellationAttempt?.finishedAt && (
            <time
              className="font-normal text-gray-400"
              dateTime={cancellationAttempt.finishedAt}
            >
              · {new Date(cancellationAttempt.finishedAt).toLocaleString()}
            </time>
          )}
        </p>
        <ol
          aria-label="Shipment cancellation timeline"
          className="flex min-w-0 items-start overflow-x-auto pb-2 [scrollbar-width:thin]"
        >
          {recordedStages.map(({ status, label, Icon }, index) => (
            <li
              key={status}
              aria-label={`${label}: completed`}
              className="flex min-w-[92px] flex-1 items-start last:flex-none"
            >
              <div className="flex min-w-0 flex-col items-center text-center">
                <span className="flex size-9 items-center justify-center rounded-full border border-emerald-400/40 bg-emerald-400/10 text-emerald-300">
                  <Icon size={17} aria-hidden="true" />
                </span>
                <span className="mt-2 text-[11px] leading-4 text-gray-200">
                  {label}
                </span>
              </div>
              <span
                aria-hidden="true"
                className="mt-[17px] h-px min-w-4 flex-1 bg-emerald-400/50"
              />
              {index === recordedStages.length - 1 && (
                <div className="ml-1 flex min-w-[92px] flex-col items-center text-center">
                  <span className="flex size-9 items-center justify-center rounded-full border border-red-400/40 bg-red-400/10 text-red-300">
                    <XCircle size={17} aria-hidden="true" />
                  </span>
                  <span className="mt-2 text-[11px] font-medium leading-4 text-red-200">
                    Cancelled
                  </span>
                </div>
              )}
            </li>
          ))}
          {recordedStages.length === 0 && (
            <li className="flex min-w-[92px] flex-1 items-start">
              <div className="flex min-w-0 flex-col items-center text-center">
                <span className="flex size-9 items-center justify-center rounded-full border border-red-400/40 bg-red-400/10 text-red-300">
                  <XCircle size={17} aria-hidden="true" />
                </span>
                <span className="mt-2 text-[11px] font-medium leading-4 text-red-200">
                  Cancelled
                </span>
              </div>
            </li>
          )}
        </ol>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-slate-950/45 p-4">
      {trackingException && (
        <p
          className="mb-4 flex items-center gap-2 text-sm text-amber-200"
        >
          <AlertTriangle size={16} aria-hidden="true" />
          Tracking exception · {formatStatus(tracking.status)}
        </p>
      )}
      <ol
        aria-label="Shipment progress"
        className="grid grid-cols-1 md:grid-cols-5"
      >
        {shipmentProgressStages.map(({ status, label, Icon }, index) => {
          const recorded =
            status === "shipment_created"
              ? bookingRecorded
              : recordedStatuses.has(status);
          const isCurrent = currentIndex === index;
          const state = recorded
            ? isCurrent
              ? "current"
              : "completed"
            : "pending";
          return (
            <li
              key={status}
              aria-label={`${label}: ${state}`}
              aria-current={isCurrent ? "step" : undefined}
              className="relative flex min-h-11 items-center gap-3 md:min-h-0 md:flex-col md:gap-2 md:py-1 md:text-center"
            >
              {index < shipmentProgressStages.length - 1 && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-[11px] top-8 w-px bg-white/10 md:bottom-auto md:left-[calc(50%+1rem)] md:right-0 md:top-4 md:h-px md:w-auto"
                />
              )}
              <span
                className={`relative z-10 grid size-6 shrink-0 place-items-center rounded-full border ${
                  state === "completed"
                    ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
                    : state === "current"
                      ? "border-violet-400/50 bg-violet-400/15 text-violet-200 ring-2 ring-violet-400/10"
                      : "border-white/10 bg-slate-900 text-gray-500"
                }`}
              >
                <Icon size={13} aria-hidden="true" />
              </span>
              <span
                className={`text-xs ${
                  state === "pending"
                    ? "text-gray-500"
                    : state === "current"
                      ? "font-medium text-violet-200"
                      : "text-emerald-200"
                }`}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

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
      {(Array.isArray(preview.groups) ? preview.groups : []).map((group) => (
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
            {formatStatus(group.classification)} · pickup mapping:{" "}
            {pickupVerificationLabel(group.warehouse.pickupLocationStatus)}
          </p>
          {group.warehouse.pickupLocationStatus === "review_required" && (
            <p
              role="alert"
              className="mt-2 text-xs text-amber-200"
            >
              Delhivery rejected this pickup mapping. An administrator must
              review and re-verify it before shipment retry.
            </p>
          )}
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
        <details
          aria-label="Shipment technical diagnostics"
          className="rounded-lg border border-white/5 bg-slate-950/40 p-3"
        >
          <summary className="cursor-pointer text-xs font-medium text-gray-300">
            Technical diagnostics
          </summary>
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
        </details>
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
  if (!isLoading && !error && !preview?.pickupGroups.length) return null;

  return (
    <details className="rounded-xl border border-white/10 bg-slate-900/50 p-4">
      <summary className="min-h-8 cursor-pointer py-1 text-sm font-medium text-gray-300">
        Pickup availability
      </summary>
      {isLoading && (
        <p role="status" className="mt-3 text-sm text-gray-400">
          Checking pickup availability...
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-300">
          Pickup availability could not be loaded.
        </p>
      )}
      {preview?.pickupGroups.map((group) => (
        <article
          key={group.warehouseId}
          className="mt-3 rounded-lg border border-white/5 bg-slate-950/30 p-3"
        >
          <p className="text-sm text-gray-200">
            {group.warehouseName} ({group.warehouseCode}) ·{" "}
            {group.bookedPackageCount} booked package(s)
          </p>
          <p className="mt-1 text-xs text-gray-400">
            Pickup location: {group.pickupLocationName || "Not configured"} ·{" "}
            {pickupVerificationLabel(group.pickupLocationStatus)}
          </p>
          {group.pickupLocationStatus === "review_required" && (
            <p role="alert" className="mt-2 text-xs text-amber-200">
              Verify and re-attest the pickup location before shipment retry.
            </p>
          )}
          {group.blockers.length > 0 && (
            <ul className="mt-2 list-inside list-disc space-y-1 text-xs text-amber-200">
              {group.blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          )}
        </article>
      ))}
      <p className="mt-3 text-xs text-gray-400">
        Pickup scheduling is not supported here. No pickups are scheduled
        automatically.
      </p>
    </details>
  );
}

function CourierCapabilityDiagnostics({
  providers,
  isLoading,
  error,
}: {
  providers: AdminCourierCapabilities[];
  isLoading: boolean;
  error: boolean;
}) {
  const operations = [
    ["Serviceability", "serviceability", "serviceability"],
    ["Rate estimation", "rateEstimation", "rateEstimate"],
    ["Expected delivery time", "expectedTat", "expectedTat"],
    ["Shipment booking", "shipmentBooking", "createShipment"],
    ["Booking reconciliation", "bookingReconciliation", "reconcileShipment"],
    [
      "Cancellation reconciliation",
      "cancellationReconciliation",
      "reconcileShipment",
    ],
    ["Label generation", "labelGeneration", "retrieveLabel"],
    ["Shipment cancellation", "shipmentCancellation", "cancelShipment"],
    ["Tracking refresh", "trackingRefresh", "trackShipment"],
    ["Webhook verification", "webhooks", "trackingWebhookVerification"],
    ["Pickup scheduling", "pickupScheduling", "pickupScheduling"],
  ] as const;

  return (
    <details className="rounded-xl border border-white/10 bg-slate-900/40 p-4">
      <summary className="min-h-10 cursor-pointer py-2 text-sm font-medium text-gray-300">
        Advanced courier diagnostics
      </summary>
      <p className="mt-2 text-xs text-gray-500">
        Availability reflects configured capabilities. A visible capability
        does not guarantee a successful courier response.
      </p>
      {isLoading && (
        <p role="status" className="mt-3 text-xs text-gray-400">
          Checking courier capabilities...
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-xs text-red-300">
          Courier capability diagnostics could not be loaded. Shipment actions
          remain unavailable until configuration is verified.
        </p>
      )}
      {providers.length === 0 && !isLoading && !error && (
        <p className="mt-3 text-xs text-amber-200">
          No courier provider is registered. Shipment operations are
          unavailable.
        </p>
      )}
      {providers.map((provider) => (
        <div
          key={provider.providerId}
          className="mt-3 border-t border-white/5 pt-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-gray-200">
              {formatStatus(provider.providerId)}
            </p>
            <p className="text-xs text-gray-400">
              {provider.configurationStatus === "verified_contract_configured"
                ? "Provider operations configured"
                : provider.configurationStatus === "manual_testing_enabled"
                  ? "Manual testing enabled"
                  : "Contract not configured"}
            </p>
          </div>
          <ul className="mt-2 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
            {operations.map(([label, capability, operation]) => {
              const available = provider[capability];
              const status = available
                ? provider.operationStatuses[operation] ?? "incomplete"
                : "incomplete";
              return (
                <li
                  key={label}
                  className={
                    status === "live_verified"
                      ? "text-emerald-300"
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
        </div>
      ))}
    </details>
  );
}

function RejectionEvidenceForm({
  shipment,
  attemptRequestedAt,
  busy,
  error,
  onCancel,
  onSubmit,
}: {
  shipment: AdminShipment;
  attemptRequestedAt: string;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (evidence: AdminShipmentRejectionEvidenceInput) => void;
}) {
  const [uploadId, setUploadId] = useState("");
  const [successCount, setSuccessCount] = useState("0");
  const [failedCount, setFailedCount] = useState("");
  const [providerFailureCode, setProviderFailureCode] = useState<
    "" | "CLIENT_WAREHOUSE_NOT_FOUND"
  >("");
  const [reportVerified, setReportVerified] = useState(false);
  const [noShipmentCreated, setNoShipmentCreated] = useState(false);
  const providerOrderReference = shipment.providerOrderReference?.trim();

  const validUploadId = /^UPL[A-Za-z0-9_-]{6,77}$/i.test(uploadId.trim());
  const parsedSuccessCount = Number(successCount);
  const parsedFailedCount = Number(failedCount);
  const canSubmit =
    validUploadId &&
    parsedSuccessCount === 0 &&
    Number.isInteger(parsedFailedCount) &&
    parsedFailedCount >= 1 &&
    Boolean(providerOrderReference) &&
    providerFailureCode === "CLIENT_WAREHOUSE_NOT_FOUND" &&
    reportVerified &&
    noShipmentCreated;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || !providerOrderReference) return;
    onSubmit({
      uploadId: uploadId.trim(),
      providerOrderReference,
      bookingAttemptRequestedAt: attemptRequestedAt,
      successCount: parsedSuccessCount,
      failedCount: parsedFailedCount,
      providerFailureCode,
      failedUploadReportVerified: true,
      noShipmentCreatedConfirmed: true,
    });
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-4"
      aria-label="Record verified shipment rejection"
    >
      <div>
        <h5 className="font-medium text-amber-100">
          Record verified rejection
        </h5>
        <p className="mt-1 text-xs text-gray-300">
          Check the failed-upload report in Delhivery One. This form records
          administrator-verified evidence; it does not query Delhivery or retry
          the shipment.
        </p>
      </div>
      <dl className="grid gap-2 rounded-md border border-white/10 bg-slate-950/60 p-3 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-gray-500">Shipment ID</dt>
          <dd className="break-all font-mono text-gray-200">{shipment._id}</dd>
        </div>
        <div>
          <dt className="text-gray-500">Provider order reference</dt>
          <dd className="break-all font-mono text-gray-200">
            {shipment.providerOrderReference}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-gray-500">Booking attempt requested at (ISO)</dt>
          <dd>
            <time
              dateTime={attemptRequestedAt}
              className="break-all font-mono text-gray-200"
            >
              {attemptRequestedAt}
            </time>
          </dd>
        </div>
      </dl>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-gray-300">
          Delhivery failed-upload ID
          <input
            required
            pattern="UPL[A-Za-z0-9_-]{6,77}"
            maxLength={80}
            value={uploadId}
            onChange={(event) => setUploadId(event.target.value)}
            className="mt-1 block w-full rounded-md border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </label>
        <label className="text-xs text-gray-300">
          Successful upload count
          <input
            required
            type="number"
            min={0}
            max={0}
            step={1}
            value={successCount}
            onChange={(event) => setSuccessCount(event.target.value)}
            className="mt-1 block w-full rounded-md border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </label>
        <label className="text-xs text-gray-300">
          Failed upload count
          <input
            required
            type="number"
            min={1}
            step={1}
            value={failedCount}
            onChange={(event) => setFailedCount(event.target.value)}
            className="mt-1 block w-full rounded-md border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
          />
        </label>
        <label className="text-xs text-gray-300">
          Provider rejection reason
          <select
            required
            value={providerFailureCode}
            onChange={(event) =>
              setProviderFailureCode(
                event.target.value === "CLIENT_WAREHOUSE_NOT_FOUND"
                  ? "CLIENT_WAREHOUSE_NOT_FOUND"
                  : ""
              )
            }
            className="mt-1 block w-full rounded-md border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
          >
            <option value="">Select the verified rejection</option>
            <option value="CLIENT_WAREHOUSE_NOT_FOUND">
              ClientWarehouse matching query does not exist
            </option>
          </select>
        </label>
      </div>
      <div className="space-y-3 rounded-md border border-white/10 bg-slate-950/50 p-3">
        <label className="flex items-start gap-2 text-xs text-gray-200">
          <input
            required
            type="checkbox"
            checked={reportVerified}
            onChange={(event) => setReportVerified(event.target.checked)}
            className="mt-0.5 accent-amber-500"
          />
          <span>
            I verified this report row belongs to the exact shipment ID,
            provider order reference, and booking attempt shown above.
          </span>
        </label>
        <label className="flex items-start gap-2 text-xs text-gray-200">
          <input
            required
            type="checkbox"
            checked={noShipmentCreated}
            onChange={(event) => setNoShipmentCreated(event.target.checked)}
            className="mt-0.5 accent-amber-500"
          />
          <span>
            I independently confirmed that Delhivery created no shipment and
            allocated no AWB for this exact attempt.
          </span>
        </label>
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busy || !canSubmit}
          className="rounded-lg bg-amber-700 px-3 py-2 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? "Recording evidence..." : "Confirm and record rejection"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className={buttonClass}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function ShipmentCard({
  orderId,
  shipment,
  busy,
  currentCapabilities,
  retryAllowed,
  pickupLocationNeedsReview,
  rejectionFormOpen,
  rejectionError,
  onOpenRejection,
  onCloseRejection,
  onAction,
}: {
  orderId: string;
  shipment: AdminShipment;
  busy: boolean;
  currentCapabilities?: AdminCourierCapabilities;
  retryAllowed: boolean;
  pickupLocationNeedsReview: boolean;
  rejectionFormOpen: boolean;
  rejectionError: string | null;
  onOpenRejection: () => void;
  onCloseRejection: () => void;
  onAction: (action: ShipmentAction) => void;
}) {
  const attempts = Array.isArray(shipment.attempts) ? shipment.attempts : [];
  const tracking =
    shipment.tracking ?? {
      status: "unknown",
      lastFetchedAt: null,
      handedOverAt: null,
      events: [],
    };
  const [labelSize, setLabelSize] = useState<"A4" | "4R">("A4");
  const [labelDownloadBusy, setLabelDownloadBusy] = useState(false);
  const [labelDownloadError, setLabelDownloadError] = useState<string | null>(
    null
  );
  const lastAttempt = attempts[attempts.length - 1];
  const bookingAttempt = latestBookingAttempt(shipment);
  const isDelivered = tracking.status === "delivered";
  const returnReviewRequired =
    Boolean(tracking.handedOverAt) ||
    RETURN_REVIEW_TRACKING_STATUSES.has(tracking.status);
  const historyQuery = useQuery({
    queryKey: ["admin-shipment-tracking", orderId, shipment._id],
    queryFn: () => getShipmentTrackingHistory(orderId, shipment._id),
  });
  const labelReady =
    shipment.label?.contentType === "application/pdf" &&
    Boolean(shipment.label.retrievedAt);
  const packages = Array.isArray(shipment.packages) ? shipment.packages : [];
  const packageUnitCount = packages.reduce(
    (total, packageItem) =>
      total +
      (packageItem.contents?.reduce(
        (contentTotal, content) => contentTotal + content.quantity,
        0
      ) ??
        packageItem.quantity ??
        0),
    0
  );
  const totalActualWeightKg = packages.reduce(
    (total, packageItem) => total + packageItem.actualWeightKg,
    0
  );
  const shipmentStatusLabel =
    shipment.bookingState === "booking_unknown"
      ? "Shipment confirmation required"
      : shipment.bookingState === "cancellation_unknown"
        ? "Cancellation confirmation required"
        : shipment.bookingState === "booking_failed"
          ? "Booking failed"
          : shipment.bookingState === "cancelled"
            ? "Shipment cancelled"
            : tracking.status === "unknown"
              ? "Booked · awaiting tracking"
              : formatStatus(tracking.status);
  const packageDimensions = packages.map(
    (packageItem) =>
      `${formatCentimeters(packageItem.lengthCm)} × ${formatCentimeters(packageItem.widthCm)} × ${formatCentimeters(packageItem.heightCm)} cm`
  );
  const pickupCity = [shipment.warehouse.city, shipment.warehouse.state]
    .filter(Boolean)
    .join(", ");
  const deliveryCity = [shipment.destination.city, shipment.destination.state]
    .filter(Boolean)
    .join(", ");
  const cancellationAttempt = [...attempts]
    .reverse()
    .find(
      (attempt) =>
        (attempt.operation === "cancel" || attempt.operation === "reconcile") &&
        attempt.result === "cancellation_confirmed" &&
        attempt.status === "succeeded"
    );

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
    <article
      id={`shipment-card-${shipment._id}`}
      className="scroll-mt-40 space-y-4 rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-5"
    >
      <div className="flex min-w-0 flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={`grid size-10 shrink-0 place-items-center rounded-xl ${
              shipment.bookingState === "cancelled"
                ? "bg-red-500/10 text-red-200"
                : "bg-violet-500/10 text-violet-200"
            }`}
          >
            {shipment.bookingState === "cancelled" ? (
              <XCircle size={20} aria-hidden="true" />
            ) : (
              <Truck size={20} aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-base font-semibold text-white">
                {formatStatusLabel(shipment.providerId)}
              </h4>
              <span className="text-xs text-gray-500">
                Shipment #{shipment._id.slice(-6).toUpperCase()}
              </span>
            </div>
            <p className="mt-1 break-words text-sm text-gray-300">
              {shipment.warehouse.warehouseName}
              {shipment.warehouse.warehouseCode
                ? ` · ${shipment.warehouse.warehouseCode}`
                : ""}
            </p>
            {pickupLocationNeedsReview && shipment.bookingState !== "cancelled" && (
              <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-400/10 px-2.5 py-1 text-xs font-medium text-amber-200">
                <AlertTriangle size={13} aria-hidden="true" />
                Pickup location needs review
              </span>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-col items-start gap-2 lg:items-end">
          <span
            className={`inline-flex max-w-full items-center rounded-full border px-3 py-1.5 text-xs font-medium ${
              shipment.bookingState === "booking_unknown" ||
              shipment.bookingState === "cancellation_unknown" ||
              shipment.bookingState === "booking_failed" ||
              ["exception", "lost", "return_to_origin"].includes(
                tracking.status
              )
                ? "border-amber-500/25 bg-amber-500/10 text-amber-200"
                : shipment.bookingState === "cancelled"
                ? "border-red-500/30 bg-red-500/10 text-red-200"
                  : tracking.status === "delivered"
                    ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-200"
                    : "border-violet-500/25 bg-violet-500/10 text-violet-200"
            }`}
          >
            {shipmentStatusLabel}
          </span>
          {shipment.awb ? (
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-gray-400">AWB</span>
              <span className="min-w-0 break-all font-mono text-base font-semibold tracking-wide text-violet-200 sm:text-lg">
                {shipment.awb}
              </span>
              <CopyTextButton value={shipment.awb} label="AWB" />
            </div>
          ) : shipment.bookingState === "booking_unknown" ? (
            <p className="text-sm text-amber-200">
              AWB is not confirmed yet
            </p>
          ) : null}
        </div>
      </div>


      {shipment.bookingState === "cancelled" && (
        <section className="rounded-xl border border-red-500/20 bg-red-500/[0.06] p-3 sm:p-4">
          <div className="flex items-start gap-3">
            <XCircle size={18} className="mt-0.5 shrink-0 text-red-300" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-red-200">
                Cancellation confirmed
              </p>
              {cancellationAttempt?.finishedAt ? (
                <p className="mt-1 text-xs text-gray-400">
                  Confirmed{" "}
                  <time dateTime={cancellationAttempt.finishedAt}>
                    {new Date(cancellationAttempt.finishedAt).toLocaleString()}
                  </time>
                </p>
              ) : (
                <p className="mt-1 text-xs text-gray-400">
                  Confirmation time was not recorded.
                </p>
              )}
              {cancellationAttempt?.safeMessage && (
                <p className="mt-1 text-xs text-gray-300">
                  {cancellationAttempt.safeMessage}
                </p>
              )}
              <p className="mt-2 text-xs leading-5 text-gray-400">
                Shipment cancellation does not refund the customer or restore
                inventory. Only a future replacement shipment can be created
                through an explicitly supported, administrator-confirmed action.
              </p>
            </div>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {shipment.bookingState === "booking_unknown" &&
          shipment.providerCapabilities.shipmentReconciliation &&
          currentCapabilities?.bookingReconciliation && (
            <button
              type="button"
              disabled={busy}
              className="min-h-11 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
              onClick={() =>
                onAction({ type: "reconcile", shipmentId: shipment._id })
              }
            >
              Check booking status
            </button>
          )}
        {shipment.bookingState === "cancellation_unknown" &&
          shipment.providerCapabilities.cancellationReconciliation &&
          currentCapabilities?.cancellationReconciliation && (
            <button
              type="button"
              disabled={busy}
              className="min-h-11 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
              onClick={() =>
                onAction({ type: "reconcile", shipmentId: shipment._id })
              }
            >
              Check cancellation status
            </button>
          )}
        {shipment.bookingState === "booked" &&
          tracking.status !== "delivered" &&
          shipment.providerCapabilities.tracking &&
          currentCapabilities?.trackingRefresh && (
            <button
              type="button"
              disabled={busy}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
              onClick={() =>
                onAction({ type: "tracking", shipmentId: shipment._id })
              }
            >
              <RefreshCw size={15} aria-hidden="true" />
              Refresh tracking
            </button>
          )}
      </div>

      <div className="grid gap-2 rounded-xl bg-slate-950/45 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <p className="flex items-center gap-2 text-sm text-gray-200">
          <IndianRupee size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
          Estimated{" "}
          {formatCurrencyAmount(
            shipment.quotedCourierCost.amount,
            shipment.quotedCourierCost.currency
          )}
        </p>
        <p className="flex items-center gap-2 text-sm text-gray-200">
          <Package size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
          {packages.length} package
          {packages.length === 1 ? "" : "s"} · {packageUnitCount}{" "}
          {packageUnitCount === 1 ? "item" : "items"}
        </p>
        <p className="flex items-center gap-2 text-sm text-gray-200">
          <PackageCheck size={15} className="shrink-0 text-gray-400" aria-hidden="true" />
          {formatPackageWeight(totalActualWeightKg)} actual weight
        </p>
        <p className="min-w-0 break-words text-sm text-gray-300">
          Dimensions: {packageDimensions.join(" · ") || "Not available"}
        </p>
      </div>

      {shipment.bookingState !== "cancelled" && (
      <div className="flex flex-col gap-2 rounded-xl border border-white/5 px-3 py-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 items-start gap-2">
          <MapPin size={16} className="mt-0.5 shrink-0 text-violet-300" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wide text-gray-500">
              Pickup
            </p>
            <p className="break-words text-sm text-gray-200">
              {pickupCity || shipment.warehouse.warehouseName}
            </p>
          </div>
        </div>
        <span
          aria-hidden="true"
          className="ml-2 h-4 border-l border-dashed border-white/20 sm:ml-0 sm:h-0 sm:flex-1 sm:border-l-0 sm:border-t"
        />
        <div className="flex min-w-0 items-start gap-2">
          <MapPin size={16} className="mt-0.5 shrink-0 text-emerald-300" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wide text-gray-500">
              Delivery
            </p>
            <p className="break-words text-sm text-gray-200">
              {deliveryCity || shipment.destination.postalCode}
            </p>
          </div>
        </div>
      </div>
      )}

      <ShipmentProgress shipment={shipment} />

      {(shipment.providerShipmentReference ||
        shipment.providerOrderReference ||
        shipment.selection.comparisons.length > 0) && (
        <details className="rounded-lg border border-white/5 bg-slate-950/20 p-3">
          <summary className="min-h-9 cursor-pointer py-2 text-sm font-medium text-gray-300">
            Courier details
          </summary>
          <div className="mt-3 space-y-3 text-xs text-gray-400">
            {shipment.providerShipmentReference && (
              <p className="flex flex-wrap items-center gap-2">
                <span>Provider shipment reference</span>
                <span className="break-all font-mono text-gray-300">
                  {shipment.providerShipmentReference}
                </span>
                <CopyTextButton
                  value={shipment.providerShipmentReference}
                  label="provider shipment reference"
                />
              </p>
            )}
            {shipment.providerOrderReference && (
              <p className="flex flex-wrap items-center gap-2">
                <span>Provider order reference</span>
                <span className="break-all font-mono text-gray-300">
                  {shipment.providerOrderReference}
                </span>
                <CopyTextButton
                  value={shipment.providerOrderReference}
                  label="provider order reference"
                />
              </p>
            )}
            <p>
              Last successful tracking refresh:{" "}
              {shipment.tracking.lastFetchedAt
                ? new Date(shipment.tracking.lastFetchedAt).toLocaleString()
                : "Unavailable"}
            </p>
            <p>
              Courier selection: {formatStatus(shipment.selection.mode)}
              {shipment.selection.override?.reason
                ? ` — ${shipment.selection.override.reason}`
                : ""}
            </p>
            {shipment.selection.comparisons.map((comparison) => (
              <p key={comparison.providerId}>
                {formatStatus(comparison.providerId)}:{" "}
                {comparison.serviceable ? "serviceable" : "not serviceable"}
                {comparison.estimatedCost != null &&
                  ` · ${formatCurrencyAmount(comparison.estimatedCost, comparison.currency)}`}
                {comparison.selected ? " · selected" : ""}
                {comparison.reason ? ` · ${comparison.reason}` : ""}
              </p>
            ))}
          </div>
        </details>
      )}

      <details className="rounded-lg border border-white/5 bg-slate-950/20 p-3">
        <summary className="min-h-9 cursor-pointer py-2 text-sm font-medium text-gray-300">
          Package contents and measurements · {packages.length}
        </summary>
        <div className="mt-3 space-y-2">
          {packages.map((packageItem) => (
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
                {formatCentimeters(packageItem.lengthCm)} ×{" "}
                {formatCentimeters(packageItem.widthCm)} ×{" "}
                {formatCentimeters(packageItem.heightCm)} cm ·{" "}
                {formatPackageWeight(packageItem.actualWeightKg)} actual ·{" "}
                {formatPackageWeight(packageItem.chargeableWeightKg)} chargeable
              </p>
              {packageItem.contents && packageItem.contents.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {packageItem.contents.map((content, index) => (
                    <li key={`${content.orderItemIndex}-${content.sku}-${index}`}>
                      {content.sku || "Item"} × {content.quantity}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </details>

      {(Array.isArray(shipment.attempts) ? shipment.attempts.length : 0) > 0 && (
        <details className="rounded-lg border border-white/5 p-3">
          <summary className="min-h-9 cursor-pointer py-2 text-sm font-medium text-gray-300">
            Booking and operation history · {attempts.length} records
          </summary>
          <div className="mt-3 space-y-2 text-xs text-gray-500">
            {(Array.isArray(shipment.attempts) ? shipment.attempts : []).map((attempt, index) => (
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
        </details>
      )}

      {(Array.isArray(tracking.events)
        ? tracking.events.length
        : 0) > 0 && (
        <details className="rounded-lg border border-white/5 p-3">
          <summary className="min-h-9 cursor-pointer py-2 text-sm font-medium text-gray-300">
            Recorded tracking events · {tracking.events.length}
          </summary>
          <div className="mt-3 space-y-2">
            {(Array.isArray(tracking.events)
              ? tracking.events
              : []).map((event, index) => (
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
        </details>
      )}

      {shipment.providerId === "delhivery" &&
        shipment.bookingState === "booked" &&
        !currentCapabilities?.trackingRefresh && (
          <p className="text-xs text-amber-200">
            Tracking refresh is unavailable for this courier configuration.
          </p>
        )}

      <details className="rounded-lg border border-white/5 p-3">
        <summary className="min-h-9 cursor-pointer py-2 text-sm font-medium text-gray-300">
          View tracking history ·{" "}
          {historyQuery.data?.events.length ?? tracking.events.length} events
        </summary>
        <div className="mt-3 space-y-2">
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
      </details>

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
          <div className="flex flex-wrap items-end gap-3 rounded-xl bg-slate-950/45 p-3">
            {currentCapabilities?.labelGeneration ? (
              <>
                <label className="text-sm text-gray-300">
                  Label size
                  <select
                    className="mt-1 block min-h-11 rounded-md border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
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
                  disabled={busy}
                  className="min-h-11 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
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
              </>
            ) : (
              <p className="text-sm text-gray-400">
                Label retrieval is unavailable for this courier configuration.
              </p>
            )}
            {labelReady && (
              <>
                <button
                  type="button"
                  disabled={busy || labelDownloadBusy}
                  onClick={() => void openSavedLabel(false)}
                  className={buttonClass}
                >
                  {labelDownloadBusy ? "Downloading PDF..." : "Download label"}
                </button>
                <button
                  type="button"
                  disabled={busy || labelDownloadBusy}
                  onClick={() => void openSavedLabel(true)}
                  className={buttonClass}
                >
                  Open label to print
                </button>
              </>
            )}
            {labelDownloadError && (
              <p role="alert" className="basis-full text-sm text-red-300">
                {labelDownloadError}
              </p>
            )}
          </div>
        )}

      <div className="flex flex-wrap items-center gap-2">
        {canRecordVerifiedRejection(shipment) && (
          <button
            type="button"
            disabled={busy}
            className={buttonClass}
            onClick={onOpenRejection}
          >
            Record verified rejection
          </button>
        )}
        {shipment.bookingState === "booking_failed" &&
          lastAttempt?.retryable &&
          shipment.providerCapabilities.shipmentCreation &&
          currentCapabilities?.shipmentBooking && (
            <button
              type="button"
              disabled={busy || !retryAllowed}
              className="min-h-11 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() =>
                onAction({ type: "retry", shipmentId: shipment._id })
              }
            >
              Retry confirmed failure
            </button>
          )}
        {shipment.bookingState === "booked" && isDelivered && (
          <span className="inline-flex min-h-11 items-center gap-2 text-sm text-emerald-200">
            <CircleCheck size={16} aria-hidden="true" />
            Delivered · tracking history below
          </span>
        )}
        {shipment.bookingState === "booked" &&
          !shipment.providerCapabilities.tracking && (
            <p className="text-sm text-gray-400">
              Tracking refresh is not supported for this courier.
            </p>
          )}
        {shipment.bookingState === "booked" &&
          shipment.providerCapabilities.tracking &&
          !currentCapabilities?.trackingRefresh && (
            <p className="text-sm text-amber-200">
              Tracking refresh is unavailable in the current courier
              configuration.
            </p>
          )}
        {shipment.bookingState === "booked" &&
          returnReviewRequired &&
          !isDelivered && (
            <p className="text-sm text-amber-200">
              Cancellation is blocked after courier handover. Review this
              shipment in Returns.
            </p>
          )}
        {shipment.bookingState === "booked" && !returnReviewRequired && (
          <details className="relative">
            <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-200 hover:bg-white/5">
              More actions
            </summary>
            <div className="mt-2 flex flex-col gap-2 rounded-lg border border-white/10 bg-slate-950 p-2 sm:absolute sm:right-0 sm:z-10 sm:min-w-56">
              {shipment.providerCapabilities.cancellationReconciliation &&
                currentCapabilities?.cancellationReconciliation && (
                  <button
                    type="button"
                    disabled={busy}
                    className={`${buttonClass} text-left`}
                    onClick={() =>
                      onAction({
                        type: "reconcile",
                        shipmentId: shipment._id,
                      })
                    }
                  >
                    Check for courier cancellation
                  </button>
                )}
              {shipment.providerCapabilities.cancellation &&
                currentCapabilities?.shipmentCancellation && (
                  <button
                    type="button"
                    disabled={busy}
                    className={`${buttonClass} border-red-500/20 text-left text-red-200 hover:bg-red-500/10`}
                    onClick={() =>
                      onAction({ type: "cancel", shipmentId: shipment._id })
                    }
                  >
                    Cancel shipment
                  </button>
                )}
              {(!shipment.providerCapabilities.cancellation ||
                !currentCapabilities?.shipmentCancellation) && (
                <p className="px-2 py-1 text-xs text-gray-400">
                  Cancellation is not available for this courier.
                </p>
              )}
            </div>
          </details>
        )}
      </div>
      {shipment.bookingState === "booking_failed" &&
        lastAttempt?.retryable &&
        !retryAllowed && (
          <p className="text-sm text-amber-200">
          Retry is unavailable until readiness and pickup checks pass.
          </p>
        )}
      {rejectionFormOpen &&
        bookingAttempt &&
        canRecordVerifiedRejection(shipment) && (
        <RejectionEvidenceForm
          shipment={shipment}
          attemptRequestedAt={bookingAttempt.requestedAt}
          busy={busy}
          error={rejectionError}
          onCancel={onCloseRejection}
          onSubmit={(evidence) =>
            onAction({
              type: "confirm-rejection",
              shipmentId: shipment._id,
              evidence,
            })
          }
        />
      )}
      <p className="text-xs text-gray-500">
        Shipment created {new Date(shipment.createdAt).toLocaleDateString()}
      </p>
    </article>
  );
}

function ShipmentOperations({
  order,
  showReturns = true,
  onReviewShipment,
}: ShipmentOperationsProps) {
  const queryClient = useQueryClient();
  const [providerId, setProviderId] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [readinessDetailsOpen, setReadinessDetailsOpen] = useState(false);
  const [bookingConfirmation, setBookingConfirmation] =
    useState<ShipmentBookingAction | null>(null);
  const [rejectionShipmentId, setRejectionShipmentId] = useState<string | null>(
    null
  );
  const [cancelConfirmation, setCancelConfirmation] = useState<
    Extract<ShipmentAction, { type: "cancel" }> | null
  >(null);
  const shipmentsQuery = useQuery({
    queryKey: ["admin-order-shipments", order._id],
    queryFn: async () => (await getOrderShipments(order._id)).data,
  });
  const readinessQuery = useQuery({
    queryKey: ["admin-shipment-readiness", order._id],
    queryFn: async () =>
      (await getShipmentReadinessPreview(order._id)).data,
  });
  const courierCapabilitiesQuery = useQuery({
    queryKey: ["admin-courier-capabilities"],
    queryFn: getCourierCapabilities,
  });
  const refundSummaryQuery = useQuery({
    queryKey: ["admin-order-refund-summary", order._id],
    queryFn: async () => (await getAdminRefundSummary(order._id)).data,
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
      if (action.type === "confirm-rejection") {
        return confirmShipmentRejection(
          order._id,
          action.shipmentId,
          action.evidence
        );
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
      setRejectionShipmentId(null);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["admin-order-shipments", order._id],
        }),
        queryClient.invalidateQueries({
          queryKey: ["admin-shipment-readiness", order._id],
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
  const reviewShipment = (shipmentId: string) => {
    if (onReviewShipment) {
      onReviewShipment(shipmentId);
      return;
    }
    document
      .getElementById(`shipment-card-${shipmentId}`)
      ?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  const shipmentsLoaded = shipmentsQuery.isSuccess;
  const orderReadyForGeneration =
    shipmentsLoaded &&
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
  const canConfirmRetry = (shipmentId: string) => {
    const shipment = shipments.find((item) => item._id === shipmentId);
    const attempts = Array.isArray(shipment?.attempts) ? shipment.attempts : [];
    const lastAttempt = attempts[attempts.length - 1];
    return Boolean(
      readinessQuery.data?.bookingEnabled === true &&
        readinessQuery.data.payloadReady === true &&
        shipment?.bookingState === "booking_failed" &&
        lastAttempt?.operation === "book" &&
        lastAttempt.retryable &&
        shipment.providerCapabilities.shipmentCreation &&
        courierCapabilities.some(
          (provider) =>
            provider.providerId === shipment.providerId &&
            provider.shipmentBooking
        )
    );
  };
  const estimatedCosts = new Map<string, number>();
  if (shipmentsLoaded && shipments.length > 0) {
    shipments.forEach((shipment) => {
      const currency = shipment.quotedCourierCost.currency;
      estimatedCosts.set(
        currency,
        (estimatedCosts.get(currency) ?? 0) + shipment.quotedCourierCost.amount
      );
    });
  } else if (shipmentsLoaded && readinessQuery.data?.quotedCourierCost) {
    const { amount, currency } = readinessQuery.data.quotedCourierCost;
    if (amount !== null && currency) {
      estimatedCosts.set(currency, amount);
    }
  }
  const packageCount =
    !shipmentsLoaded
      ? null
      : shipments.length > 0
      ? shipments.reduce(
          (total, shipment) =>
            total +
            (Array.isArray(shipment.packages) ? shipment.packages.length : 0),
          0
        )
      : readinessQuery.data?.packageCount ?? 0;
  const verifiedCourierExpense =
    refundSummaryQuery.data?.shipmentExpenses
      ?.verifiedForwardCourierCostPaise;
  const verifiedCourierExpensePackageCount =
    refundSummaryQuery.data?.shipmentExpenses
      ?.verifiedForwardCourierCostPackageCount ??
    0;
  const hasVerifiedCourierExpense =
    verifiedCourierExpense !== null &&
    verifiedCourierExpense !== undefined &&
    verifiedCourierExpensePackageCount > 0;
  const bookingUnknownShipment = shipments.find(
    (shipment) => shipment.bookingState === "booking_unknown"
  );
  const cancellationUnknownShipment = shipments.find(
    (shipment) => shipment.bookingState === "cancellation_unknown"
  );
  const pickupReviewGroups =
    [
        ...(readinessQuery.data?.groups
          .filter(
            (group) => group.warehouse.pickupLocationStatus === "review_required"
          )
          .map((group) => ({
            id: group.warehouse.warehouseId,
            name: group.warehouse.name,
          })) ?? []),
        ...(readinessQuery.data?.pickupGroups
          .filter((group) => group.pickupLocationStatus === "review_required")
          .map((group) => ({
            id: group.warehouseId,
            name: group.warehouseName,
          })) ?? []),
    ].filter(
        (group, index, groups) =>
          groups.findIndex((candidate) => candidate.id === group.id) === index
    );
  const canReconcileBooking = bookingUnknownShipment
    ? bookingUnknownShipment.providerCapabilities.shipmentReconciliation &&
        courierCapabilities.some(
          (provider) =>
            provider.providerId === bookingUnknownShipment.providerId &&
            provider.bookingReconciliation
        )
    : false;
  const canReconcileCancellation = cancellationUnknownShipment
    ? cancellationUnknownShipment.providerCapabilities.cancellationReconciliation &&
        courierCapabilities.some(
          (provider) =>
            provider.providerId === cancellationUnknownShipment.providerId &&
            provider.cancellationReconciliation
        )
    : false;
  const readinessChecks = readinessQuery.data
    ? [
          readinessQuery.data.paymentReady,
          readinessQuery.data.inventoryReady,
          readinessQuery.data.snapshotsReady,
          readinessQuery.data.addressReady,
          readinessQuery.data.warehouseReady,
          readinessQuery.data.packageMeasurementsReady,
        ]
    : [];
  const passedReadinessChecks = readinessChecks.filter(Boolean).length;

  const runAction = (action: ShipmentAction) => {
    if (action.type === "cancel") {
      setCancelConfirmation(action);
      return;
    }
    if (action.type === "retry") {
      setBookingConfirmation(action);
      return;
    }
    mutation.mutate(action);
  };

  return (
    <section className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex min-w-0 items-center gap-3 rounded-xl bg-slate-900/60 p-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-violet-500/10 text-violet-200">
            <Truck size={19} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-gray-400">Shipments</p>
            <p className="mt-1 text-lg font-semibold text-white">
              {shipmentsQuery.isLoading
                ? "—"
                : shipmentsQuery.isError
                  ? "Unavailable"
                  : shipments.length}
            </p>
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-3 rounded-xl bg-slate-900/60 p-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-violet-500/10 text-violet-200">
            <Package size={19} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-gray-400">Packages</p>
            <p className="mt-1 text-lg font-semibold text-white">
              {shipmentsQuery.isLoading
                ? "—"
                : shipmentsQuery.isError
                  ? "Unavailable"
                  : packageCount}
            </p>
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-3 rounded-xl bg-slate-900/60 p-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-violet-500/10 text-violet-200">
            <IndianRupee size={19} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-gray-400">Estimated courier cost</p>
            <p className="mt-1 break-words text-base font-semibold text-white">
              {estimatedCosts.size === 0
                ? "Not available"
                : Array.from(estimatedCosts, ([currency, amount]) =>
                    formatCurrencyAmount(amount, currency)
                  ).join(" · ")}
            </p>
          </div>
        </div>
        {hasVerifiedCourierExpense && (
          <div className="flex min-w-0 items-center gap-3 rounded-xl bg-slate-900/60 p-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-emerald-500/10 text-emerald-200">
              <IndianRupee size={19} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-gray-400">
                Verified courier expense
              </p>
              <p className="mt-1 break-words text-base font-semibold text-white">
                {formatCurrencyAmount(
                  (verifiedCourierExpense ?? 0) / 100,
                  "INR"
                )}
              </p>
            </div>
          </div>
        )}
      </div>

      {order.shippingQuoteSnapshot?.packages?.length ? (
        <section className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-white">Saved package plan</h3>
              <p className="mt-1 text-xs text-gray-400">
                Historical quote snapshot · not recalculated
              </p>
            </div>
            <span className="rounded-full border border-violet-500/30 px-3 py-1 text-xs text-violet-200">
              {order.shippingQuoteSnapshot.packages.length} package(s)
            </span>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {order.shippingQuoteSnapshot.packages.map((pkg) => (
              <article
                key={pkg.packageNumber}
                className="rounded-xl border border-white/10 bg-slate-950/40 p-3"
              >
                <h4 className="text-sm font-medium text-white">
                  Package {pkg.packageNumber}
                  {pkg.packagingProfileSnapshot
                    ? ` · ${pkg.packagingProfileSnapshot.name}`
                    : " · Profile-free packing"}
                </h4>
                <p className="mt-2 text-xs text-gray-300">
                  {pkg.lengthCm} × {pkg.widthCm} × {pkg.heightCm} cm · Gross{" "}
                  {formatPackageWeight(pkg.actualWeightKg)} · Volumetric{" "}
                  {formatPackageWeight(pkg.volumetricWeightKg)} · Chargeable{" "}
                  {formatPackageWeight(pkg.chargeableWeightKg)}
                </p>
                {pkg.contents?.length ? (
                  <ul className="mt-3 space-y-1 text-xs text-gray-300">
                    {pkg.contents.map((content, index) => {
                      const orderItem = order.items.find(
                        (item) =>
                          item.product === content.productId &&
                          (!content.variantId ||
                            item.variantId === content.variantId)
                      );
                      const variantLabel =
                        content.variantId && orderItem?.attributes
                          ? Object.entries(orderItem.attributes)
                              .map(([name, value]) => `${name}: ${value}`)
                              .join(", ")
                          : null;
                      const readableName =
                        pkg.placements?.find(
                          (placement) =>
                            placement.productId === content.productId &&
                            (placement.variantId || null) ===
                              (content.variantId || null)
                        )?.productName ||
                        orderItem?.title ||
                        content.sku ||
                        "Historical item";
                      return (
                        <li key={`${content.sku}:${index}`}>
                          {readableName}
                          {variantLabel ? ` · ${variantLabel}` : ""}
                          {" "}× {content.quantity}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </article>
            ))}
          </div>
          {order.shippingQuoteSnapshot.packages.some(
            (pkg) => Array.isArray(pkg.placements) && pkg.placements.length > 0
          ) ? (
            <div className="mt-4">
              <Suspense
                fallback={
                  <p className="text-xs text-gray-400">Loading 3D package plan...</p>
                }
              >
                <Package3DViewer
                  packages={order.shippingQuoteSnapshot.packages.map((pkg) => ({
                    packageNumber: pkg.packageNumber,
                    lengthCm: pkg.lengthCm,
                    widthCm: pkg.widthCm,
                    heightCm: pkg.heightCm,
                    internalDimensionsCm: pkg.internalDimensionsCm,
                    placements: pkg.placements,
                    contents: pkg.contents,
                  }))}
                />
              </Suspense>
            </div>
          ) : (
            <p className="mt-4 text-xs text-gray-400">
              Detailed placement visualization is unavailable for this historical package snapshot.
            </p>
          )}
        </section>
      ) : null}

      {bookingUnknownShipment ? (
        <section
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.08] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-start gap-3">
            <AlertTriangle size={19} className="mt-0.5 shrink-0 text-amber-200" aria-hidden="true" />
            <div>
              <h3 className="font-semibold text-amber-100">
                Shipment booking needs confirmation
              </h3>
              <p className="mt-1 text-sm leading-5 text-gray-300">
                Check with the courier before retrying. Do not create another
                shipment while this booking is unresolved.
              </p>
            </div>
          </div>
          {canReconcileBooking && (
            <button
              type="button"
              onClick={() => reviewShipment(bookingUnknownShipment._id)}
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-500"
            >
              Review shipment
            </button>
          )}
          {!canReconcileBooking && (
            <p className="text-sm text-amber-100">
              Courier booking status cannot be checked right now. Do not retry
              or create another shipment.
            </p>
          )}
        </section>
      ) : cancellationUnknownShipment ? (
        <section
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.08] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-start gap-3">
            <AlertTriangle size={19} className="mt-0.5 shrink-0 text-amber-200" aria-hidden="true" />
            <div>
              <h3 className="font-semibold text-amber-100">
                Cancellation needs confirmation
              </h3>
              <p className="mt-1 text-sm leading-5 text-gray-300">
                The shipment booking remains recorded. Check cancellation
                status before taking another shipment action.
              </p>
            </div>
          </div>
          {canReconcileCancellation && (
            <button
              type="button"
              onClick={() => reviewShipment(cancellationUnknownShipment._id)}
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-500"
            >
              Review shipment
            </button>
          )}
          {!canReconcileCancellation && (
            <p className="text-sm text-amber-100">
              Cancellation status cannot be checked for this courier. Do not
              submit cancellation again.
            </p>
          )}
        </section>
      ) : pickupReviewGroups.length > 0 ? (
        <section
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.08] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-start gap-3">
            <AlertTriangle size={19} className="mt-0.5 shrink-0 text-amber-200" aria-hidden="true" />
            <div>
              <h3 className="font-semibold text-amber-100">
                Pickup location needs review
              </h3>
              <p className="mt-1 text-sm leading-5 text-gray-300">
                {pickupReviewGroups
                  .map((group) => group.name)
                  .join(", ")}{" "}
                must be checked before an eligible booking or retry.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="min-h-11 shrink-0 rounded-lg border border-white/15 px-4 py-2 text-sm font-medium text-gray-100 hover:bg-white/5"
            onClick={() => setReadinessDetailsOpen(true)}
          >
            Review pickup details
          </button>
        </section>
      ) : canGenerate ? (
        null
      ) : orderReadyForGeneration &&
        (readinessQuery.isError || courierCapabilitiesQuery.isError) ? (
        <section role="alert" className="rounded-xl border border-red-500/20 bg-red-500/5 p-4">
          <h3 className="font-semibold text-red-200">
            Shipment readiness could not be verified
          </h3>
          <p className="mt-1 text-sm text-gray-300">
            Shipment creation is unavailable until order preparation and courier
            capabilities can be checked.
          </p>
        </section>
      ) : orderReadyForGeneration &&
        !courierCapabilitiesQuery.isLoading &&
        !readinessQuery.isLoading ? (
        <section role="alert" className="rounded-xl border border-amber-400/25 bg-amber-400/[0.08] p-4">
          <h3 className="font-semibold text-amber-100">
            Shipment booking is unavailable
          </h3>
          <p className="mt-1 text-sm text-gray-300">
            Courier capability or shipment preparation checks have not passed.
            No booking action is available.
          </p>
          {readinessQuery.data?.bookingBlockers.length ? (
            <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-amber-100">
              {readinessQuery.data.bookingBlockers.map((blocker) => (
                <li key={blocker}>{formatStatus(blocker)}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : ["confirmed", "processing"].includes(order.orderStatus) &&
        shipments.length === 0 &&
        !readinessQuery.isLoading &&
        !readinessQuery.isError ? (
        <section className="rounded-xl border border-white/10 bg-slate-900/50 p-4">
          <h3 className="font-semibold text-gray-100">
            Shipment preparation is incomplete
          </h3>
          <p className="mt-1 text-sm text-gray-300">
            Complete the order, inventory, address, warehouse, and package
            checks before booking.
          </p>
          {readinessQuery.data?.bookingBlockers.length ? (
            <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-amber-200">
              {readinessQuery.data.bookingBlockers.map((blocker) => (
                <li key={blocker}>{formatStatus(blocker)}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {mutation.error && (
        <p role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">
          {getErrorMessage(mutation.error)}
        </p>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
        <div>
          <h3 className="text-lg font-semibold text-white">Shipments</h3>
          <p className="mt-1 text-sm text-gray-400">
            {shipmentsQuery.isLoading || shipmentsQuery.isError
              ? "Shipment records unavailable"
              : `${shipments.length} shipment${shipments.length === 1 ? "" : "s"} · ${packageCount ?? 0} packages`}
          </p>
        </div>
        {canGenerate && (
          <button
            type="button"
            disabled={mutation.isPending}
            className="min-h-11 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
            onClick={() => setBookingConfirmation({ type: "generate" })}
          >
            {mutation.isPending ? "Creating shipment..." : "Create shipment"}
          </button>
        )}
      </div>

      {canGenerate && (
        <details className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
          <summary className="cursor-pointer text-sm font-medium text-gray-300">
            Advanced courier diagnostics
          </summary>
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
        </details>
      )}

      {shipmentsQuery.isLoading && (
        <p role="status" className="text-sm text-gray-400">
          Loading shipment details...
        </p>
      )}
      {shipmentsQuery.error && (
        <p role="alert" className="text-sm text-red-300">
          Failed to load shipment details.
        </p>
      )}
      {!shipmentsQuery.isLoading &&
        !shipmentsQuery.error &&
        shipments.length === 0 && (
          <p className="rounded-xl bg-slate-900/50 p-4 text-sm text-gray-300">
            No shipments have been created for this order yet.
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
            retryAllowed={
              readinessQuery.data?.bookingEnabled === true &&
              readinessQuery.data.payloadReady === true
            }
            pickupLocationNeedsReview={            (Array.isArray(readinessQuery.data?.groups)
              ? readinessQuery.data.groups
              : []).some(
              (group) =>
                group.warehouse.warehouseId ===
                  shipment.warehouse.warehouseId &&
                group.warehouse.pickupLocationStatus === "review_required"
            ) ?? false}
            rejectionFormOpen={rejectionShipmentId === shipment._id}
            rejectionError={
              rejectionShipmentId === shipment._id && mutation.error
                ? getErrorMessage(mutation.error)
                : null
            }
            onOpenRejection={() => {
              mutation.reset();
              setRejectionShipmentId(shipment._id);
            }}
            onCloseRejection={() => setRejectionShipmentId(null)}
            onAction={runAction}
          />
        ))}
      </div>
      <PickupReadinessPanel
        preview={readinessQuery.data}
        isLoading={readinessQuery.isLoading}
        error={readinessQuery.isError}
      />
      {showReturns && (
        <ReturnReadinessPanel
          orderId={order._id}
          orderItems={order.items}
          shipments={shipments}
          isLoading={shipmentsQuery.isLoading}
          error={shipmentsQuery.isError}
        />
      )}
      <details
        open={readinessDetailsOpen}
        onToggle={(event) =>
          setReadinessDetailsOpen(event.currentTarget.open)
        }
        className="rounded-xl border border-white/10 bg-slate-900/40 p-4"
      >
        <summary className="min-h-10 cursor-pointer py-2 text-sm font-medium text-gray-300">
          {readinessQuery.data
            ? `Shipment readiness — ${passedReadinessChecks} of ${readinessChecks.length} checks passed`
            : "Shipment readiness"}
        </summary>
        <p className="mb-3 mt-1 text-xs text-gray-500">
          Uses saved order and package snapshots. Does not send consignee
          details to a courier or create a shipment.
        </p>
        <ShipmentReadinessPreview
          preview={readinessQuery.data}
          isLoading={readinessQuery.isLoading}
          error={readinessQuery.isError}
        />
      </details>
      <CourierCapabilityDiagnostics
        providers={courierCapabilities}
        isLoading={courierCapabilitiesQuery.isLoading}
        error={courierCapabilitiesQuery.isError}
      />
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
            {bookingConfirmation.type === "retry"
              ? "Retry the failed Delhivery shipment booking?"
              : "Create a real Delhivery shipment?"}
          </h2>
          <p
            id="shipment-create-confirm-description"
            className="mt-2 text-sm leading-6 text-amber-200"
          >
            {bookingConfirmation.type === "retry"
              ? "This sends a new live carrier request for the confirmed failed attempt. Confirm that the previous attempt is definitively failed; if any outcome is uncertain, reconcile it instead. This will not change the historical payment amount or charge the customer again."
              : "Confirmation sends a live carrier request and may allocate an AWB or incur courier charges. If the result is uncertain, reconcile the booking before attempting anything again. This will not change the historical payment amount or charge the customer again."}
          </p>
          {bookingConfirmation.type === "retry" && (
            <p className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-gray-300">
              Shipment ID:{" "}
              <span className="break-all font-mono">
                {bookingConfirmation.shipmentId}
              </span>
            </p>
          )}
          <dl className="mt-4 grid gap-3 rounded-xl border border-white/10 bg-slate-900/60 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-gray-500">Order reference</dt>
              <dd className="mt-1 flex items-center gap-2 text-gray-200">
                <span>{formatOrderReference(order._id)}</span>
                <CopyTextButton value={order._id} label="Full order ID" />
              </dd>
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
                  ? formatCurrencyAmount(
                      readinessQuery.data.quotedCourierCost.amount,
                      readinessQuery.data.quotedCourierCost.currency
                    )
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
            {(Array.isArray(readinessQuery.data.groups)
              ? readinessQuery.data.groups
              : []).map((group) => (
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
                  {(Array.isArray(group.packages) ? group.packages : []).map((packageItem) => (
                    <div
                      key={`${group.shipmentReference}-${packageItem.packageNumber}`}
                      className="rounded-lg border border-white/5 p-3 text-xs text-gray-300"
                    >
                      <p className="font-medium text-gray-100">
                        Package {packageItem.packageNumber} · Qty{" "}
                        {packageItem.quantity}
                      </p>
                      {(Array.isArray(packageItem.contents)
                        ? packageItem.contents
                        : []).map((content, index) => (
                        <p key={`${content.sku}-${index}`} className="mt-1">
                          {content.title || content.sku || "Order item"} · Qty{" "}
                          {content.quantity}
                        </p>
                      ))}
                      <p className="mt-1 text-gray-400">
                        {formatCentimeters(packageItem.lengthCm)} ×{" "}
                        {formatCentimeters(packageItem.widthCm)} ×{" "}
                        {formatCentimeters(packageItem.heightCm)} cm ·{" "}
                        {formatPackageWeight(packageItem.actualWeightKg)} gross ·{" "}
                        {formatPackageWeight(packageItem.chargeableWeightKg)} chargeable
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
              disabled={
                mutation.isPending ||
                (bookingConfirmation.type === "retry"
                  ? !canConfirmRetry(bookingConfirmation.shipmentId)
                  : !canGenerate)
              }
              onClick={() => mutation.mutate(bookingConfirmation)}
              className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mutation.isPending
                ? "Submitting booking..."
                : bookingConfirmation.type === "retry"
                  ? "Confirm shipment retry"
                  : "Confirm create shipment"}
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
