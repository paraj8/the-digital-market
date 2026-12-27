import { isAxiosError } from "axios";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getShippingMeasurementAudit,
  getShippingMeasurementHistory,
  saveProductMeasurementReview,
  saveVariantMeasurementReview,
  type ShippingMeasurementAuditEntry,
  type ShippingMeasurementRecord,
  type ShippingMeasurementStatus,
} from "../../../api/shippingMeasurementAuditApi";

const PAGE_SIZE = 25;

const formatNumber = (value: number | null | undefined, digits = 3) =>
  typeof value === "number" && Number.isFinite(value)
    ? Number(value.toFixed(digits)).toString()
    : "—";

const getErrorMessage = (error: unknown) =>
  isAxiosError<{ message?: string }>(error)
    ? error.response?.data?.message ?? "The measurement could not be saved."
    : error instanceof Error
      ? error.message
      : "The measurement could not be saved.";

const statusLabels: Record<string, string> = {
  missing_weight_unit: "Unit metadata missing",
  invalid_weight_unit: "Unsupported weight unit",
  invalid_weight: "Invalid weight",
  invalid_dimensions: "Invalid dimensions",
  variant_fallback: "Uses product fallback",
  package_limit: "Exceeds configured limit",
  needs_review: "Manual verification required",
};

interface ReviewFormState {
  weightInGrams: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  reason: string;
}

function ShippingMeasurementsPanel({
  onOpenProductEditor,
}: {
  onOpenProductEditor?: (productId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ShippingMeasurementStatus>("needs_review");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [reviewRecord, setReviewRecord] =
    useState<ShippingMeasurementRecord | null>(null);
  const [reviewAction, setReviewAction] = useState<"correct" | "verify_fallback">("correct");
  const [confirmation, setConfirmation] = useState(false);
  const [form, setForm] = useState<ReviewFormState>({
    weightInGrams: "",
    lengthCm: "",
    widthCm: "",
    heightCm: "",
    reason: "",
  });
  const [historyRecord, setHistoryRecord] =
    useState<ShippingMeasurementRecord | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchText.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchText]);

  const auditQuery = useQuery({
    queryKey: ["admin-shipping-measurements", page, PAGE_SIZE, search, status],
    queryFn: () =>
      getShippingMeasurementAudit({
        page,
        limit: PAGE_SIZE,
        search,
        status,
      }),
    placeholderData: (previous) => previous,
  });
  const historyQuery = useQuery({
    queryKey: [
      "admin-shipping-measurement-history",
      historyRecord?.productId,
      historyRecord?.variantId ?? "product",
    ],
    queryFn: () => {
      if (!historyRecord) {
        throw new Error("Select a measurement record to view history.");
      }
      return getShippingMeasurementHistory(
        historyRecord.productId,
        historyRecord.variantId ?? "product"
      );
    },
    enabled: Boolean(historyRecord),
  });
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!reviewRecord) {
        throw new Error("Select a measurement record to review.");
      }
      const request = {
        action: reviewAction,
        ...(reviewAction === "correct"
          ? {
              weightInGrams: Number(form.weightInGrams),
              lengthCm: Number(form.lengthCm),
              widthCm: Number(form.widthCm),
              heightCm: Number(form.heightCm),
            }
          : {}),
        confirmation,
        expectedVersion: reviewRecord.version,
        expectedVersionPresent: reviewRecord.versionPresent,
        measurementFingerprint: reviewRecord.measurementFingerprint,
        reason: form.reason,
      };
      if (reviewRecord.scope === "product") {
        return saveProductMeasurementReview(reviewRecord.productId, request);
      }
      if (!reviewRecord.variantId) {
        throw new Error("The selected variant identifier is missing.");
      }
      return saveVariantMeasurementReview(
        reviewRecord.productId,
        reviewRecord.variantId,
        request
      );
    },
    onSuccess: async () => {
      setNotice("Verified measurements saved and added to the audit history.");
      if (reviewRecord) {
        setSelectedIds((previous) => {
          const next = new Set(previous);
          next.delete(reviewRecord.id);
          return next;
        });
      }
      setReviewRecord(null);
      setConfirmation(false);
      setReviewAction("correct");
      setPage(1);
      await queryClient.invalidateQueries({
        queryKey: ["admin-shipping-measurements"],
      });
    },
    onError: async (error) => {
      if (
        isAxiosError<{ code?: string }>(error) &&
        error.response?.data?.code === "MEASUREMENT_SNAPSHOT_STALE"
      ) {
        setNotice(
          "This record changed after it was loaded. The latest measurements have been reloaded; review them again before saving."
        );
        setReviewRecord(null);
        setConfirmation(false);
        await queryClient.invalidateQueries({
          queryKey: ["admin-shipping-measurements"],
        });
      }
    },
  });

  const records = auditQuery.data?.records ?? [];
  const summary = auditQuery.data?.summary;
  const totalPages = auditQuery.data?.pagination.totalPages ?? 0;

  const openReview = (record: ShippingMeasurementRecord) => {
    saveMutation.reset();
    setNotice("");
    setReviewRecord(record);
    setReviewAction("correct");
    setConfirmation(false);
    setForm({
      weightInGrams:
        record.weightUnitPresent && record.weightUnit === "kg" &&
        typeof record.weight === "number"
          ? String(record.weight * 1000)
          : "",
      lengthCm: typeof record.lengthCm === "number" ? String(record.lengthCm) : "",
      widthCm: typeof record.widthCm === "number" ? String(record.widthCm) : "",
      heightCm: typeof record.heightCm === "number" ? String(record.heightCm) : "",
      reason: "",
    });
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderRecord = (record: ShippingMeasurementRecord) => (
    <article
      key={record.id}
      className="grid gap-3 rounded-xl border border-white/10 bg-slate-900/60 p-4 md:grid-cols-[minmax(190px,1.3fr)_minmax(120px,1fr)_minmax(150px,1.2fr)_minmax(180px,1.2fr)_auto] md:items-center"
      data-testid="shipping-measurement-record"
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          aria-label={`Select ${record.productSku} ${record.scope} for review`}
          checked={selectedIds.has(record.id)}
          onChange={() => toggleSelected(record.id)}
          className="mt-1 h-4 w-4 accent-violet-600"
        />
        <div className="min-w-0">
          <p className="break-words font-medium text-white">
            {record.productTitle}
          </p>
          <p className="text-xs text-gray-400">
            {record.scope === "variant"
              ? `Variant SKU ${record.variantSku || "—"}`
              : `Product SKU ${record.productSku}`}
          </p>
          {record.measurementSource === "product_fallback" && (
            <p className="mt-1 text-xs text-amber-200">
              Effective measurements currently fall back to the product.
            </p>
          )}
        </div>
      </div>

      <div className="text-sm text-gray-300">
        <p>
          Stored: {formatNumber(record.weight)}{" "}
          {record.weightUnitPresent
            ? record.weightUnit ?? "unknown unit"
            : "(unit metadata missing)"}
        </p>
        <p className="text-xs text-gray-400">
          Equivalent: {formatNumber(record.weightGramsEquivalent)} g
        </p>
      </div>

      <div className="text-sm text-gray-300">
        <p>
          {formatNumber(record.lengthCm)} × {formatNumber(record.widthCm)} ×{" "}
          {formatNumber(record.heightCm)} cm
        </p>
        <p className="text-xs text-gray-400">
          Effective weight: {formatNumber(record.effectiveMeasurements.weight)} kg
        </p>
      </div>

      <div className="flex flex-wrap gap-1">
        <span
          className={`rounded-full px-2 py-1 text-xs ${
            record.verified
              ? "bg-emerald-500/10 text-emerald-300"
              : "bg-amber-500/10 text-amber-200"
          }`}
        >
          {record.verified ? "Verified" : "Needs review"}
        </span>
        {record.issues
          .filter((issue) => issue !== "needs_review")
          .map((issue) => (
            <span
              key={issue}
              className="rounded-full bg-slate-700 px-2 py-1 text-xs text-gray-300"
            >
              {statusLabels[issue] ?? issue}
            </span>
          ))}
      </div>

      <div className="flex flex-wrap gap-2 md:justify-end">
        {onOpenProductEditor && (
          <button
            type="button"
            onClick={() => onOpenProductEditor(record.productId)}
            className="min-h-10 rounded-lg border border-white/10 px-3 text-sm text-gray-200 hover:bg-white/5"
          >
            Edit product
          </button>
        )}
        <button
          type="button"
          onClick={() => openReview(record)}
          className="min-h-10 rounded-lg bg-violet-600 px-3 text-sm font-medium text-white hover:bg-violet-500"
        >
          Review
        </button>
        <button
          type="button"
          onClick={() => setHistoryRecord(record)}
          className="min-h-10 rounded-lg border border-white/10 px-3 text-sm text-gray-200 hover:bg-white/5"
        >
          History
        </button>
      </div>
    </article>
  );

  return (
    <section className="space-y-5" aria-labelledby="shipping-measurements-title">
      <div>
        <h2
          id="shipping-measurements-title"
          className="text-xl font-semibold text-white"
        >
          Shipping Measurements
        </h2>
        <p className="mt-1 text-sm text-gray-400">
          Review raw stored units and verify product and variant measurements.
          No measurements are inferred from their numeric values.
        </p>
      </div>

      {summary && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-3">
            {[
              ["Records", summary.total],
              ["Needs review", summary.needsReview],
              ["Verified", summary.verified],
            ].map(([label, count]) => (
              <div
                key={String(label)}
                className="min-w-0 rounded-xl border border-white/10 bg-slate-900/60 p-3"
              >
                <p className="text-xs text-gray-400">{label}</p>
                <p className="mt-1 text-lg font-semibold text-white">{count}</p>
              </div>
            ))}
          </div>
          <details className="rounded-xl border border-white/10 bg-slate-900/40 px-3 py-2">
            <summary className="cursor-pointer text-sm text-gray-300">
              Secondary diagnostics
            </summary>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                ["Missing units", summary.missingWeightUnit],
                ["Invalid units", summary.invalidWeightUnit],
                ["Invalid weights", summary.invalidWeight],
                ["Invalid dimensions", summary.invalidDimensions],
                ["Fallback variants", summary.variantFallback],
                ["Package limits", summary.packageLimit],
              ].map(([label, count]) => (
                <div
                  key={String(label)}
                  className="min-w-0 rounded-lg border border-white/5 bg-slate-950/30 p-2"
                >
                  <p className="text-[11px] text-gray-400">{label}</p>
                  <p className="mt-1 text-sm font-semibold text-white">{count}</p>
                </div>
              ))}
            </div>
          </details>
        </div>
      )}

      {auditQuery.data && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3">
          <label className="min-w-[220px] flex-1 text-sm text-gray-300">
            Search product or SKU
            <input
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Product title or SKU"
              className="product-input mt-1"
            />
          </label>
          <label className="min-w-[190px] text-sm text-gray-300">
            Status
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as ShippingMeasurementStatus);
                setPage(1);
              }}
              className="product-input mt-1"
            >
              <option value="all">All records</option>
              <option value="needs_review">Needs review</option>
              <option value="missing_weight_unit">Missing weight unit</option>
              <option value="invalid_weight_unit">Unsupported weight unit</option>
              <option value="invalid_weight">Invalid weight</option>
              <option value="invalid_dimensions">Invalid dimensions</option>
              <option value="variant_fallback">Variant fallback</option>
              <option value="package_limit">Package limit exceeded</option>
              <option value="verified">Verified</option>
            </select>
          </label>
        </div>
      )}

      {auditQuery.data && !auditQuery.data.packageLimitsAvailable && (
        <p className="rounded-lg border border-amber-400/20 bg-amber-500/5 p-3 text-sm text-amber-200">
          Package-limit checks are unavailable because required shipping
          limits are not configured.
        </p>
      )}

      {notice && (
        <p role="status" className="rounded-lg border border-sky-400/20 bg-sky-500/5 p-3 text-sm text-sky-200">
          {notice}
        </p>
      )}

      {selectedIds.size > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-violet-400/20 bg-violet-500/5 p-3 text-sm text-violet-200"
        >
          <span>
            {selectedIds.size} record(s) selected for review. Corrections remain
            individual and require their own preview and confirmation; bulk
            conversion is not available.
          </span>
          <button
            type="button"
            onClick={() => {
              const nextRecord = records.find((item) =>
                selectedIds.has(item.id)
              );
              if (nextRecord) openReview(nextRecord);
            }}
            className="min-h-10 rounded-lg border border-violet-300/30 px-3 text-sm"
          >
            Review selected one by one
          </button>
        </div>
      )}

      {auditQuery.isLoading ? (
        <p role="status" className="py-8 text-center text-gray-400">
          Loading shipping measurements…
        </p>
      ) : auditQuery.isError ? (
        <p role="alert" className="rounded-lg bg-red-500/10 p-4 text-red-300">
          {getErrorMessage(auditQuery.error)}
        </p>
      ) : records.length === 0 ? (
        <p className="rounded-lg border border-white/10 p-6 text-center text-gray-400">
          No measurement records match this filter.
        </p>
      ) : (
        <div className="space-y-3">{records.map(renderRecord)}</div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-400">
          Page {page} of {Math.max(totalPages, 1)} ·{" "}
          {auditQuery.data?.pagination.total ?? 0} matching records
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1 || auditQuery.isFetching}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="min-h-10 rounded-lg border border-white/10 px-4 text-sm text-gray-200 disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={page >= totalPages || auditQuery.isFetching}
            onClick={() => setPage((value) => value + 1)}
            className="min-h-10 rounded-lg border border-white/10 px-4 text-sm text-gray-200 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>

      {reviewRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="measurement-review-title"
          className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/70 p-3 sm:p-6"
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              saveMutation.mutate();
            }}
            className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 p-4 shadow-2xl sm:p-6"
          >
            <div>
              <h3 id="measurement-review-title" className="text-lg font-semibold text-white">
                Review {reviewRecord.scope} measurements
              </h3>
              <p className="mt-1 text-sm text-gray-400">
                {reviewRecord.productTitle} ·{" "}
                {reviewRecord.scope === "variant"
                  ? reviewRecord.variantSku || "Variant"
                  : reviewRecord.productSku}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-white/10 p-3">
                <p className="text-xs font-medium uppercase text-gray-400">Before</p>
                <p className="mt-2 text-sm text-gray-200">
                  Weight:{" "}
                  {reviewRecord.weightUnitPresent &&
                  reviewRecord.weightUnit === "kg"
                    ? `${formatNumber(reviewRecord.weight)} kg (${formatNumber(
                        reviewRecord.weightGramsEquivalent
                      )} g)`
                    : `${formatNumber(reviewRecord.weight)} — unit metadata missing or unsupported`}
                </p>
                <p className="text-sm text-gray-200">
                  Dimensions: {formatNumber(reviewRecord.lengthCm)} ×{" "}
                  {formatNumber(reviewRecord.widthCm)} ×{" "}
                  {formatNumber(reviewRecord.heightCm)} cm
                </p>
              </div>
              <div className="rounded-lg border border-emerald-400/20 p-3">
                <p className="text-xs font-medium uppercase text-emerald-300">After</p>
                {reviewAction === "verify_fallback" ? (
                  <p className="mt-2 text-sm text-gray-200">
                    Confirm the verified product fallback:{" "}
                    {formatNumber(reviewRecord.effectiveMeasurements.weight)} kg
                    {" · "}
                    {formatNumber(reviewRecord.effectiveMeasurements.length)} ×{" "}
                    {formatNumber(reviewRecord.effectiveMeasurements.width)} ×{" "}
                    {formatNumber(reviewRecord.effectiveMeasurements.height)} cm
                  </p>
                ) : (
                  <p className="mt-2 text-sm text-gray-200">
                    {form.weightInGrams
                      ? `${formatNumber(Number(form.weightInGrams))} g = ${formatNumber(
                          Number(form.weightInGrams) / 1000
                        )} kg`
                      : "Enter the verified weight to preview the conversion."}
                    <br />
                    {form.lengthCm || "—"} × {form.widthCm || "—"} ×{" "}
                    {form.heightCm || "—"} cm
                  </p>
                )}
              </div>
            </div>

            {reviewAction === "correct" && (
              <div className="grid gap-3 sm:grid-cols-2">
                {([
                  ["weightInGrams", "Verified weight (g)"],
                  ["lengthCm", "Length (cm)"],
                  ["widthCm", "Width (cm)"],
                  ["heightCm", "Height (cm)"],
                ] as const).map(([field, label]) => (
                  <label key={field} className="text-sm text-gray-300">
                    {label}
                    <input
                      aria-label={label}
                      required
                      type="number"
                      min={field === "weightInGrams" ? "1" : "0.01"}
                      step={field === "weightInGrams" ? "1" : "0.01"}
                      value={form[field]}
                      onChange={(event) =>
                        setForm((previous) => ({
                          ...previous,
                          [field]: event.target.value,
                        }))
                      }
                      className="product-input mt-1"
                    />
                  </label>
                ))}
              </div>
            )}

            {reviewAction === "correct" &&
              reviewRecord.scope === "variant" &&
              reviewRecord.issues.includes("variant_fallback") &&
              reviewRecord.productMeasurementsVerified && (
                <button
                  type="button"
                  onClick={() => {
                    setReviewAction("verify_fallback");
                    setConfirmation(false);
                  }}
                  className="min-h-10 rounded-lg border border-amber-400/30 px-3 text-sm text-amber-200 hover:bg-amber-500/10"
                >
                  Confirm verified product fallback instead
                </button>
              )}
            {reviewAction === "verify_fallback" && (
              <button
                type="button"
                onClick={() => {
                  setReviewAction("correct");
                  setConfirmation(false);
                }}
                className="min-h-10 rounded-lg border border-white/10 px-3 text-sm text-gray-200"
              >
                Enter variant-specific measurements instead
              </button>
            )}

            <label className="block text-sm text-gray-300">
              Review note (optional)
              <textarea
                value={form.reason}
                maxLength={500}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    reason: event.target.value,
                  }))
                }
                className="product-input mt-1 min-h-20"
              />
            </label>

            <label className="flex items-start gap-3 rounded-lg border border-amber-400/20 bg-amber-500/5 p-3 text-sm text-amber-100">
              <input
                type="checkbox"
                checked={confirmation}
                onChange={(event) => setConfirmation(event.target.checked)}
                className="mt-1 h-4 w-4 accent-violet-600"
              />
              <span>
                I confirm these are the physically verified measurements for
                this packed unit. The displayed preview is correct.
              </span>
            </label>

            {saveMutation.isError && (
              <p role="alert" className="text-sm text-red-300">
                {getErrorMessage(saveMutation.error)}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewRecord(null)}
                disabled={saveMutation.isPending}
                className="min-h-11 rounded-lg border border-white/10 px-4 text-sm text-gray-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!confirmation || saveMutation.isPending}
                className="min-h-11 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saveMutation.isPending ? "Saving…" : "Confirm and save"}
              </button>
            </div>
          </form>
        </div>
      )}

      {historyRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="measurement-history-title"
          className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/70 p-3 sm:p-6"
        >
          <section className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 p-4 sm:p-6">
            <h3 id="measurement-history-title" className="text-lg font-semibold text-white">
              Measurement review history
            </h3>
            {historyQuery.isLoading ? (
              <p role="status" className="text-gray-400">Loading history…</p>
            ) : historyQuery.isError ? (
              <p role="alert" className="text-red-300">{getErrorMessage(historyQuery.error)}</p>
            ) : historyQuery.data?.length ? (
              <div className="max-h-[55vh] space-y-3 overflow-y-auto">
                {historyQuery.data.map((entry: ShippingMeasurementAuditEntry) => (
                  <article key={entry._id} className="rounded-lg border border-white/10 p-3">
                    <p className="text-sm font-medium text-white">
                      {entry.action.replaceAll("_", " ")}
                    </p>
                    <p className="text-xs text-gray-400">
                      {new Date(entry.createdAt).toLocaleString()} · version{" "}
                      {entry.productVersionBefore} → {entry.productVersionAfter}
                    </p>
                    <p className="mt-2 break-words text-xs text-gray-300">
                      Before: {JSON.stringify(entry.before)}
                    </p>
                    <p className="break-words text-xs text-gray-300">
                      After: {JSON.stringify(entry.after)}
                    </p>
                    {entry.reason && (
                      <p className="mt-1 text-xs text-gray-400">{entry.reason}</p>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-400">No review history recorded.</p>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryRecord(null)}
                className="min-h-11 rounded-lg border border-white/10 px-4 text-sm text-gray-200"
              >
                Close
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

export default ShippingMeasurementsPanel;
