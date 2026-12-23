import { useEffect, useMemo, useState } from "react";

import {
  getAdminRefundSummary,
  reconcileAdminRefund,
  submitAdminRefund,
} from "../../../api/adminOrderApi";
import type {
  AdminRefundRecord,
  AdminRefundRequest,
  AdminRefundSummary,
} from "../../../api/adminOrderApi";

interface RefundManagementProps {
  orderId: string;
}

const parseRupeesToPaise = (value: string): number | null => {
  const trimmed = value.trim();
  if (!/^\d+(?:\.\d{0,2})?$/.test(trimmed)) return null;
  const [whole, fraction = ""] = trimmed.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : null;
};

const formatPaise = (amount: number | null | undefined) =>
  typeof amount === "number" && Number.isSafeInteger(amount)
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
      }).format(amount / 100)
    : "Unavailable";

const formatRupeesInput = (amountPaise: number) =>
  `${Math.trunc(amountPaise / 100)}.${String(amountPaise % 100).padStart(2, "0")}`;

const formatOriginalRupees = (amount: number | null) =>
  typeof amount === "number" && Number.isFinite(amount)
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
      }).format(amount)
    : "Unavailable";

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "The refund operation failed.";

const statusLabel = (
  status: AdminRefundSummary["status"] | null | undefined
) =>
  typeof status === "string"
    ? status.replace(/_/g, " ")
    : "Not available";

function RefundManagement({ orderId }: RefundManagementProps) {
  const [loadState, setLoadState] = useState<{
    orderId: string | null;
    loading: boolean;
    error: string;
    summary: AdminRefundSummary | null;
  }>({
    orderId: null,
    loading: true,
    error: "",
    summary: null,
  });
  const [operationMessage, setOperationMessage] = useState("");
  const [operationError, setOperationError] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [forwardDeduction, setForwardDeduction] = useState("0.00");
  const [rtoDeduction, setRtoDeduction] = useState("0.00");
  const [otherDeduction, setOtherDeduction] = useState("0.00");
  const [deductionExplanation, setDeductionExplanation] = useState("");
  const [finalAmount, setFinalAmount] = useState("");
  const [amountOverridden, setAmountOverridden] = useState(false);
  const [overrideExplanation, setOverrideExplanation] = useState("");
  const [reason, setReason] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getAdminRefundSummary(orderId)
      .then((response) => {
        if (active) {
          setLoadState({
            orderId,
            loading: false,
            error: "",
            summary: response.data,
          });
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setLoadState({
            orderId,
            loading: false,
            error: getErrorMessage(requestError),
            summary: null,
          });
        }
      });
    return () => {
      active = false;
    };
  }, [orderId, refreshVersion]);

  const summary =
    loadState.orderId === orderId ? loadState.summary : null;
  const loading =
    loadState.orderId !== orderId || loadState.loading;
  const error =
    loadState.orderId === orderId ? loadState.error : "";
  const blockers = Array.isArray(summary?.blockers) ? summary.blockers : [];
  const refunds = Array.isArray(summary?.refunds) ? summary.refunds : [];
  const returnCases = Array.isArray(summary?.returnCases)
    ? summary.returnCases
    : [];

  const forwardPaise = parseRupeesToPaise(forwardDeduction);
  const rtoPaise = parseRupeesToPaise(rtoDeduction);
  const otherPaise = parseRupeesToPaise(otherDeduction);
  const deductionsValid =
    forwardPaise !== null && rtoPaise !== null && otherPaise !== null;
  const deductionTotalPaise = deductionsValid
    ? forwardPaise + rtoPaise + otherPaise
    : null;
  const suggestedAmountPaise = useMemo(() => {
    if (
      !summary ||
      summary.remainingRefundableBalancePaise === null ||
      !Number.isSafeInteger(summary.remainingRefundableBalancePaise) ||
      deductionTotalPaise === null ||
      !Number.isSafeInteger(deductionTotalPaise)
    ) {
      return null;
    }
    return Math.max(
      0,
      summary.remainingRefundableBalancePaise - deductionTotalPaise
    );
  }, [deductionTotalPaise, summary]);

  const suggestedAmountInput =
    suggestedAmountPaise === null
      ? ""
      : formatRupeesInput(suggestedAmountPaise);
  const effectiveFinalAmount =
    amountOverridden ? finalAmount : suggestedAmountInput;
  const finalAmountPaise = parseRupeesToPaise(effectiveFinalAmount);
  const isAmountOverride =
    finalAmountPaise !== null &&
    suggestedAmountPaise !== null &&
    finalAmountPaise !== suggestedAmountPaise;
  const deductionTextRequired =
    deductionTotalPaise !== null && deductionTotalPaise > 0;
  const canApprove =
    Boolean(summary?.refundExecutionEnabled && summary.canSubmitRefund) &&
    deductionsValid &&
    finalAmountPaise !== null &&
    finalAmountPaise >= 100 &&
    finalAmountPaise <= (summary?.remainingRefundableBalancePaise ?? 0) &&
    Boolean(reason.trim()) &&
    (!deductionTextRequired || Boolean(deductionExplanation.trim())) &&
    (!isAmountOverride || Boolean(overrideExplanation.trim()));

  const refreshSummary = () => {
    setLoadState((current) => ({
      orderId,
      loading: true,
      error: "",
      summary: current.orderId === orderId ? current.summary : null,
    }));
    setRefreshVersion((version) => version + 1);
  };

  const requestRefund = async () => {
    if (
      !canApprove ||
      forwardPaise === null ||
      rtoPaise === null ||
      otherPaise === null ||
      finalAmountPaise === null
    ) {
      return;
    }
    const request: AdminRefundRequest = {
      forwardDeliveryDeductionPaise: forwardPaise,
      rtoDeductionPaise: rtoPaise,
      otherDeductionPaise: otherPaise,
      deductionExplanation: deductionExplanation.trim(),
      finalAmountPaise,
      overrideExplanation: overrideExplanation.trim(),
      reason: reason.trim(),
      adminNotes: adminNotes.trim(),
    };
    setSubmitting(true);
    setOperationError("");
    setOperationMessage("");
    try {
      const response = await submitAdminRefund(orderId, request);
      setOperationMessage(response.data.message ?? "Refund request submitted.");
      setConfirming(false);
      refreshSummary();
    } catch (requestError: unknown) {
      setOperationError(getErrorMessage(requestError));
    } finally {
      setSubmitting(false);
    }
  };

  const reconcile = async (refund: AdminRefundRecord) => {
    setReconcilingId(refund.id);
    setOperationError("");
    setOperationMessage("");
    try {
      const response = await reconcileAdminRefund(orderId, refund.id);
      setOperationMessage(
        response.data.reconciled
          ? "Refund status reconciled with Razorpay."
          : "Razorpay has not confirmed this refund. Its balance remains reserved."
      );
      refreshSummary();
    } catch (requestError: unknown) {
      setOperationError(getErrorMessage(requestError));
    } finally {
      setReconcilingId(null);
    }
  };

  const inputClassName =
    "mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-violet-400";
  const labelClassName = "block text-xs font-medium text-gray-300";

  return (
    <section className="space-y-4 rounded-xl border border-amber-500/20 bg-slate-900/50 p-4 sm:p-5">
      <div>
        <h3 className="font-semibold text-white">Refund management</h3>
        <p className="mt-1 text-xs text-gray-400">
          Refunds are separate from cancellation, shipment status, and inventory.
          No automatic deductions or refunds are applied.
        </p>
      </div>

      {loading && (
        <p className="text-sm text-gray-400" role="status">
          Verifying Razorpay payment and refund history...
        </p>
      )}
      {!loading && error && (
        <p className="rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-sm text-red-200" role="alert">
          Refund balance unavailable: {error}
        </p>
      )}
      {operationError && (
        <p className="rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-sm text-red-200" role="alert">
          {operationError}
        </p>
      )}
      {operationMessage && (
        <p className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-sm text-emerald-200" role="status">
          {operationMessage}
        </p>
      )}

      {!loading && !error && summary && (
        <>
          {!summary.refundExecutionEnabled && (
            <p
              className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-amber-100"
              role="alert"
            >
              {summary.refundExecutionDisabledReason ??
                "Refund execution is disabled. Read-only reconciliation remains available."}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border border-white/10 bg-slate-950/60 p-3">
              <p className="text-xs text-gray-500">Refund summary</p>
              <p className="mt-1 text-sm font-medium capitalize text-gray-100">
                {statusLabel(summary.status)}
              </p>
              <p className="mt-1 text-xs text-gray-400">
                Payment {summary.paymentStatus} · order {summary.orderStatus}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/60 p-3">
              <p className="text-xs text-gray-500">Captured payment</p>
              <p className="mt-1 text-sm text-gray-100">
                {formatPaise(summary.capturedAmountPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/60 p-3">
              <p className="text-xs text-gray-500">Processed refunds</p>
              <p className="mt-1 text-sm text-gray-100">
                {formatPaise(summary.processedRefundsPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/60 p-3">
              <p className="text-xs text-gray-500">Pending / uncertain reservations</p>
              <p className="mt-1 text-sm text-gray-100">
                {formatPaise(summary.reservedRefundsPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/60 p-3">
              <p className="text-xs text-gray-500">Remaining refundable balance</p>
              <p className="mt-1 text-sm font-semibold text-gray-100">
                {formatPaise(summary.remainingRefundableBalancePaise)}
              </p>
            </div>
            <div className="rounded-lg border border-white/10 bg-slate-950/60 p-3">
              <p className="text-xs text-gray-500">Original customer shipping charge</p>
              <p className="mt-1 text-sm text-gray-100">
                {formatOriginalRupees(summary.originalCustomerShippingCharge)}
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-slate-950/40 p-3 text-sm">
            <h4 className="font-medium text-gray-200">Courier expense evidence</h4>
            {summary.shipmentExpenses.shipmentCount === 0 ? (
              <p className="mt-2 text-xs text-gray-400">
                No forward courier cost is recorded.
              </p>
            ) : summary.shipmentExpenses.verifiedForwardCourierCostPackageCount === 0 ? (
              <p className="mt-2 text-xs text-gray-400">
                No verified provider-reported forward courier cost is available.
              </p>
            ) : (
              <p className="mt-2 text-xs text-gray-400">
                Stored provider-reported forward courier cost:{" "}
                {formatPaise(summary.shipmentExpenses.verifiedForwardCourierCostPaise)}
                {" "}across {summary.shipmentExpenses.verifiedForwardCourierCostPackageCount} shipment(s).
                This is informational and does not populate deductions.
              </p>
            )}
            {summary.shipmentExpenses.incompleteForwardCostCount > 0 && (
              <p className="mt-1 text-xs text-amber-200">
                Actual forward cost is unavailable for{" "}
                {summary.shipmentExpenses.incompleteForwardCostCount} shipment(s).
              </p>
            )}
            {returnCases.length === 0 ? (
              <p className="mt-1 text-xs text-gray-400">
                No warehouse return case or verified RTO expense is recorded.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {returnCases.map((returnCase) => (
                  <div
                    key={returnCase.id}
                    className="rounded-lg border border-white/5 bg-slate-950/50 p-3"
                  >
                    <p className="text-xs font-medium text-gray-200">
                      Return case · {returnCase.sourceAwb || "AWB unavailable"} ·{" "}
                      {returnCase.status.replace(/_/g, " ")}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">
                      Receipt {returnCase.receiptRecorded ? "recorded" : "not recorded"}
                      {returnCase.receiptClosed ? " and closed" : ""} · physical
                      inspection {returnCase.inspectionRecorded ? "recorded" : "not recorded"}
                    </p>
                    <p className="mt-1 text-xs text-gray-400">
                      Sellable {returnCase.quantities.sellable} · damaged{" "}
                      {returnCase.quantities.damaged} · missing{" "}
                      {returnCase.quantities.missing} · mismatched{" "}
                      {returnCase.quantities.mismatched} sellable unit(s)
                    </p>
                    {(!Array.isArray(returnCase.rtoExpenses) ||
                      returnCase.rtoExpenses.length === 0) ? (
                      <p className="mt-2 text-xs text-amber-200">
                        No verified RTO courier expense is recorded; do not assume one.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-1 text-xs text-gray-300">
                        {returnCase.rtoExpenses.map((expense, index) => (
                          <li key={`${expense.verifiedAt}-${index}`}>
                            Verified RTO expense:{" "}
                            {(expense.amountMinor / 100).toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}{" "}
                            {expense.currency} · {expense.description}
                            {(Array.isArray(expense.evidenceReferences) &&
                              expense.evidenceReferences.length > 0) &&
                              ` · evidence ${expense.evidenceReferences
                                .map((reference) => reference.reference)
                                .join(", ")}`}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {blockers.length > 0 && (
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
              <h4 className="text-sm font-medium text-amber-100">
                Refund blockers
              </h4>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-amber-100">
                {blockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            </div>
          )}

          {refunds.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-white/10">
              <table className="min-w-[620px] w-full text-left text-xs">
                <thead className="bg-white/5 text-gray-400">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Amount</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Reason</th>
                    <th className="px-3 py-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {refunds.map((refund) => (
                    <tr key={refund.id} className="border-t border-white/10 text-gray-300">
                      <td className="px-3 py-2">
                        {new Date(refund.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2">{formatPaise(refund.amountPaise)}</td>
                      <td className="px-3 py-2 capitalize">{refund.status}</td>
                      <td className="px-3 py-2">{refund.reason}</td>
                      <td className="px-3 py-2">
                        {["pending", "unknown", "requested", "submitting"].includes(
                          refund.status
                        ) && (
                          <button
                            type="button"
                            onClick={() => void reconcile(refund)}
                            disabled={reconcilingId === refund.id}
                            className="rounded border border-white/10 px-2 py-1 text-violet-200 disabled:opacity-50"
                          >
                            {reconcilingId === refund.id ? "Checking..." : "Reconcile"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {summary.refundExecutionEnabled && summary.canSubmitRefund && (
            <details className="rounded-xl border border-white/10 bg-slate-950/30 p-4">
              <summary className="cursor-pointer font-medium text-white">
                Prepare administrator-approved refund
              </summary>
              <div className="mt-4 space-y-4 border-t border-white/10 pt-4">
              <p className="text-xs text-gray-400">
                Enter amounts in rupees. Values are converted to integer paise
                and revalidated by the server against the current Razorpay balance.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={labelClassName}>
                  Forward delivery deduction (₹)
                  <input
                    className={inputClassName}
                    inputMode="decimal"
                    value={forwardDeduction}
                    onChange={(event) => setForwardDeduction(event.target.value)}
                    aria-label="Forward delivery deduction in rupees"
                  />
                </label>
                <label className={labelClassName}>
                  RTO deduction (₹)
                  <input
                    className={inputClassName}
                    inputMode="decimal"
                    value={rtoDeduction}
                    onChange={(event) => setRtoDeduction(event.target.value)}
                    aria-label="RTO deduction in rupees"
                  />
                </label>
                <label className={labelClassName}>
                  Other permitted deductions (₹)
                  <input
                    className={inputClassName}
                    inputMode="decimal"
                    value={otherDeduction}
                    onChange={(event) => setOtherDeduction(event.target.value)}
                    aria-label="Other deductions in rupees"
                  />
                </label>
                <label className={labelClassName}>
                  Final refund amount (₹)
                  <input
                    className={inputClassName}
                    inputMode="decimal"
                    value={effectiveFinalAmount}
                    onChange={(event) => {
                      setFinalAmount(event.target.value);
                      setAmountOverridden(true);
                    }}
                    aria-label="Final refund amount in rupees"
                  />
                </label>
              </div>
              {deductionTextRequired && (
                <label className={labelClassName}>
                  Deduction explanation
                  <textarea
                    className={inputClassName}
                    rows={2}
                    value={deductionExplanation}
                    onChange={(event) => setDeductionExplanation(event.target.value)}
                  />
                </label>
              )}
              {isAmountOverride && (
                <label className={labelClassName}>
                  Explanation for difference from suggested amount
                  <textarea
                    className={inputClassName}
                    rows={2}
                    value={overrideExplanation}
                    onChange={(event) => setOverrideExplanation(event.target.value)}
                    required
                  />
                </label>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={labelClassName}>
                  Refund reason
                  <textarea
                    className={inputClassName}
                    rows={2}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    required
                  />
                </label>
                <label className={labelClassName}>
                  Internal admin notes
                  <textarea
                    className={inputClassName}
                    rows={2}
                    value={adminNotes}
                    onChange={(event) => setAdminNotes(event.target.value)}
                  />
                </label>
              </div>
              <div className="flex flex-col gap-3 rounded-lg bg-white/5 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                <p className="text-gray-300">
                  Suggested refund:{" "}
                  <strong className="text-white">
                    {formatPaise(suggestedAmountPaise)}
                  </strong>
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {amountOverridden && (
                    <button
                      type="button"
                      onClick={() => {
                        setAmountOverridden(false);
                        setOverrideExplanation("");
                      }}
                      className="rounded-lg border border-white/10 px-4 py-2 text-sm text-gray-200"
                    >
                      Use suggested amount
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!canApprove}
                    onClick={() => setConfirming(true)}
                    className="rounded-lg bg-violet-600 px-4 py-2 font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Review and submit refund
                  </button>
                </div>
              </div>
              </div>
            </details>
          )}
        </>
      )}

      {confirming && summary && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 sm:p-6"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="refund-confirmation-title"
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-white/10 bg-slate-950 p-4 shadow-2xl sm:p-6">
            <h4 id="refund-confirmation-title" className="text-lg font-semibold text-white">
              Confirm approved refund
            </h4>
            <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-gray-500">Captured amount</dt>
                <dd className="text-gray-100">{formatPaise(summary.capturedAmountPaise)}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Previously processed refunds</dt>
                <dd className="text-gray-100">{formatPaise(summary.processedRefundsPaise)}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Remaining refundable balance</dt>
                <dd className="text-gray-100">{formatPaise(summary.remainingRefundableBalancePaise)}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Forward delivery deduction</dt>
                <dd className="text-gray-100">{formatPaise(forwardPaise)}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">RTO deduction</dt>
                <dd className="text-gray-100">{formatPaise(rtoPaise)}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Other deductions</dt>
                <dd className="text-gray-100">{formatPaise(otherPaise)}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Final approved refund</dt>
                <dd className="font-semibold text-white">{formatPaise(finalAmountPaise)}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Projected amount retained</dt>
                <dd className="text-gray-100">
                  {formatPaise(
                    Math.max(
                      0,
                      (summary.capturedAmountPaise ?? 0) -
                        (summary.processedRefundsPaise ?? 0) -
                        (summary.reservedRefundsPaise ?? 0) -
                        (finalAmountPaise ?? 0)
                    )
                  )}
                </dd>
              </div>
            </dl>
            <p className="mt-4 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-100">
              This explicitly submits the approved amount to Razorpay. It does
              not change payment to fully refunded unless verified processed
              refunds equal the captured amount. It will not change order,
              shipment, or inventory status.
            </p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={submitting}
                className="rounded-lg border border-white/10 px-4 py-2 text-sm text-gray-200"
              >
                Go back
              </button>
              <button
                type="button"
                onClick={() => void requestRefund()}
                disabled={!canApprove || submitting}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Approve and submit refund"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default RefundManagement;
