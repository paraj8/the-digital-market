import { useState, type FormEvent } from "react";
import { isAxiosError } from "axios";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  authorizeAdminReturnQuantities,
  completeAdminReturnCase,
  createReturnRequestKey,
  recordAdminReturnDisposition,
  recordAdminReturnExpense,
  recordAdminReturnInspection,
  recordAdminReturnReceipt,
  resolveAdminReturnRefundReview,
  restoreAdminReturnInventory,
  transitionAdminReturnCase,
  type WarehouseReturnCase,
} from "../../api/adminReturnApi";
import { useAllActiveAdminWarehouses } from "../../hooks/useAdminWarehouses";

const fieldClass =
  "mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white";

const getError = (error: unknown) =>
  isAxiosError<{ message?: string }>(error)
    ? error.response?.data?.message ?? "The return action failed."
    : error instanceof Error
      ? error.message
      : "The return action failed.";

function ReturnCaseOperations({
  returnCase,
  inventoryRestorationEnabled,
  inventoryRestorationDisabledReason,
  onUpdated,
}: {
  returnCase: WarehouseReturnCase;
  inventoryRestorationEnabled: boolean;
  inventoryRestorationDisabledReason: string | null;
  onUpdated: () => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [receiptQuantities, setReceiptQuantities] = useState<Record<string, string>>({});
  const [authorizationQuantities, setAuthorizationQuantities] = useState<
    Record<string, string>
  >({});
  const [authorizationReason, setAuthorizationReason] = useState("");
  const [authorizationEvidence, setAuthorizationEvidence] = useState("");
  const [inspectionQuantities, setInspectionQuantities] = useState<
    Record<string, { sellable: string; damaged: string; mismatched: string }>
  >({});
  const [expense, setExpense] = useState({
    type: "rto",
    amount: "",
    currency: "INR",
    description: "",
    evidence: "",
  });
  const [refundIds, setRefundIds] = useState("");
  const [physicalReceiptConfirmed, setPhysicalReceiptConfirmed] = useState(false);
  const [physicalInspectionConfirmed, setPhysicalInspectionConfirmed] =
    useState(false);
  const [receiptClosed, setReceiptClosed] = useState(false);
  const [inventoryConfirmed, setInventoryConfirmed] = useState(false);
  const warehousesQuery = useAllActiveAdminWarehouses();

  const mutation = useMutation({
    mutationFn: async ({
      action,
      input,
    }: {
      action: string;
      input: Record<string, unknown>;
    }) => {
      switch (action) {
        case "authorization":
          return authorizeAdminReturnQuantities(returnCase._id, input);
        case "transition":
          return transitionAdminReturnCase(returnCase._id, input);
        case "receipt":
          return recordAdminReturnReceipt(returnCase._id, input);
        case "inspection":
          return recordAdminReturnInspection(returnCase._id, input);
        case "expense":
          return recordAdminReturnExpense(returnCase._id, input);
        case "disposition":
          return recordAdminReturnDisposition(returnCase._id, input);
        case "inventory":
          return restoreAdminReturnInventory(returnCase._id, input);
        case "refund":
          return resolveAdminReturnRefundReview(returnCase._id, input);
        default:
          return completeAdminReturnCase(returnCase._id, {
            reason: String(input.reason ?? ""),
          });
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-return-cases"] }),
        queryClient.invalidateQueries({
          queryKey: ["admin-return-cases-for-order", returnCase.order],
        }),
      ]);
      setReason("");
      setNotes("");
      setAuthorizationReason("");
      setAuthorizationEvidence("");
      setAuthorizationQuantities({});
      setPhysicalReceiptConfirmed(false);
      setPhysicalInspectionConfirmed(false);
      setInventoryConfirmed(false);
      onUpdated();
    },
  });

  const submit = (event: FormEvent, action: string, input: Record<string, unknown>) => {
    event.preventDefault();
    mutation.mutate({ action, input });
  };
  const lineKey = (line: WarehouseReturnCase["lines"][number]) =>
    `${line.sourcePackageNumber}:${line.sourceOrderItemIndex}`;
  const uninspected = (line: WarehouseReturnCase["lines"][number]) =>
    line.receivedQuantity -
    line.sellableQuantity -
    line.damagedQuantity -
    line.mismatchedQuantity;
  const needsDisposition = returnCase.lines.some(
    (line) => line.damagedQuantity + line.mismatchedQuantity > 0
  );
  const errorMessage = mutation.error ? getError(mutation.error) : "";

  return (
    <div className="space-y-4 border-t border-white/10 pt-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-slate-950/60 p-3 text-xs text-gray-300">
          <strong className="text-gray-100">Original shipment:</strong>{" "}
          {returnCase.sourceAwb || returnCase.sourceShipment} ·{" "}
          {returnCase.originalDispatchWarehouse.warehouseName} (dispatch)
        </div>
        <div className="rounded-lg bg-slate-950/60 p-3 text-xs text-gray-300">
          <strong className="text-gray-100">Receiving warehouse:</strong>{" "}
          {returnCase.receivingWarehouseSnapshot
            ? `${returnCase.receivingWarehouseSnapshot.warehouseName} (${returnCase.receivingWarehouseSnapshot.warehouseCode})`
            : "Not confirmed"}
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-white/10">
        <table className="w-full min-w-[700px] text-left text-xs">
          <thead className="bg-slate-950 text-gray-400">
            <tr>
              <th className="p-2">Package / item</th>
              <th className="p-2">Authorized</th>
              <th className="p-2">Received</th>
              <th className="p-2">Sellable</th>
              <th className="p-2">Damaged</th>
              <th className="p-2">Missing</th>
              <th className="p-2">Mismatched</th>
            </tr>
          </thead>
          <tbody>
            {returnCase.lines.map((line) => (
              <tr
                key={`${line.sourcePackageNumber}-${line.sourceOrderItemIndex}`}
                className="border-t border-white/5 text-gray-300"
              >
                <td className="p-2">
                  {line.productTitle} · pack {line.sourcePackageNumber}
                </td>
                <td className="p-2">{line.authorizedReturnQuantity}</td>
                <td className="p-2">{line.receivedQuantity}</td>
                <td className="p-2">{line.sellableQuantity}</td>
                <td className="p-2">{line.damagedQuantity}</td>
                <td className="p-2">{line.missingQuantity}</td>
                <td className="p-2">{line.mismatchedQuantity}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <section className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
          <h4 className="text-xs font-medium text-gray-200">Receipt and inspection record</h4>
          {returnCase.receipts.length === 0 && (
            <p className="mt-2 text-xs text-gray-500">No physical receipt has been recorded.</p>
          )}
          {returnCase.receipts.map((receipt, index) => (
            <p key={`receipt-${index}`} className="mt-2 text-xs text-gray-400">
              Receipt · {new Date(receipt.receivedAt).toLocaleString()}
              {receipt.notes ? ` · ${receipt.notes}` : ""}
            </p>
          ))}
          {returnCase.inspections.length === 0 && (
            <p className="mt-2 text-xs text-gray-500">No physical inspection has been recorded.</p>
          )}
          {returnCase.inspections.map((inspection, index) => (
            <p key={`inspection-${index}`} className="mt-2 text-xs text-gray-400">
              Inspection · {new Date(inspection.inspectedAt).toLocaleString()} · {inspection.notes}
            </p>
          ))}
        </section>
        <section className="rounded-lg border border-white/10 bg-slate-950/40 p-3">
          <h4 className="text-xs font-medium text-gray-200">Verified return expenses</h4>
          {returnCase.forwardExpenseEvidence && (
            <p className="mt-2 text-xs text-gray-400">
              Forward · {returnCase.forwardExpenseEvidence.currency}{" "}
              {(returnCase.forwardExpenseEvidence.amountMinor / 100).toFixed(2)} ·{" "}
              {returnCase.forwardExpenseEvidence.description}
            </p>
          )}
          {returnCase.rtoExpenseEvidence.map((expense, index) => (
            <div key={`rto-expense-${index}`} className="mt-2 text-xs text-gray-400">
              RTO · {expense.currency} {(expense.amountMinor / 100).toFixed(2)} · {expense.description}
              {expense.evidenceReferences.map((reference, referenceIndex) => (
                <p key={`${reference.reference}-${referenceIndex}`} className="break-all text-[11px] text-gray-500">
                  Evidence: {reference.reference}
                </p>
              ))}
            </div>
          ))}
          {!returnCase.forwardExpenseEvidence &&
            returnCase.rtoExpenseEvidence.length === 0 && (
              <p className="mt-2 text-xs text-gray-500">
                No verified forward or RTO expense evidence is recorded.
              </p>
            )}
        </section>
      </div>
      <details className="rounded-lg border border-white/10 bg-slate-950/30 p-3">
        <summary className="cursor-pointer text-xs font-medium text-gray-300">
          Return audit history ({returnCase.auditHistory.length})
        </summary>
        <ul className="mt-2 space-y-2">
          {returnCase.auditHistory.map((entry, index) => (
            <li key={`${entry.occurredAt}-${index}`} className="break-words text-xs text-gray-500">
              {new Date(entry.occurredAt).toLocaleString()} · {entry.action.replace(/_/g, " ")} · {entry.reason}
            </li>
          ))}
        </ul>
      </details>

      {["rto_initiated", "return_in_transit"].includes(returnCase.status) &&
        !returnCase.receipts.length && (
          <form
            onSubmit={(event) =>
              submit(event, "authorization", {
                requestKey: createReturnRequestKey(),
                reason: authorizationReason,
                evidenceReferences: [
                  {
                    reference: authorizationEvidence,
                    description: "Additional return authorization evidence",
                  },
                ],
                lines: returnCase.lines
                  .map((line) => ({
                    sourcePackageNumber: line.sourcePackageNumber,
                    sourceOrderItemIndex: line.sourceOrderItemIndex,
                    quantity: Number(
                      authorizationQuantities[lineKey(line)] || 0
                    ),
                  }))
                  .filter((line) => line.quantity > 0),
              })
            }
            className="space-y-3 rounded-lg border border-white/10 p-3"
          >
            <h4 className="text-sm font-medium text-white">
              Authorize additional quantities
            </h4>
            <p className="text-xs text-gray-400">
              Use only before warehouse receipt begins. Quantities remain in the
              original sellable unit and cannot exceed shipped quantities.
            </p>
            {returnCase.lines.map((line) => {
              const remaining =
                line.shippedQuantity - line.authorizedReturnQuantity;
              return (
                <label
                  key={lineKey(line)}
                  className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-2 text-xs text-gray-300"
                >
                  <span className="min-w-0 break-words">
                    {line.productTitle} · package {line.sourcePackageNumber} ·
                    remaining {remaining}
                  </span>
                  <input
                    className={fieldClass}
                    type="number"
                    min="0"
                    max={remaining}
                    step="1"
                    value={authorizationQuantities[lineKey(line)] ?? ""}
                    onChange={(event) =>
                      setAuthorizationQuantities((current) => ({
                        ...current,
                        [lineKey(line)]: event.target.value,
                      }))
                    }
                    aria-label={`Additional authorized quantity for package ${line.sourcePackageNumber} ${line.productTitle}`}
                  />
                </label>
              );
            })}
            <label className="block text-xs text-gray-300">
              Authorization reason
              <textarea
                className={fieldClass}
                value={authorizationReason}
                onChange={(event) =>
                  setAuthorizationReason(event.target.value)
                }
                rows={2}
                required
              />
            </label>
            <label className="block text-xs text-gray-300">
              Verification evidence reference
              <input
                className={fieldClass}
                value={authorizationEvidence}
                onChange={(event) =>
                  setAuthorizationEvidence(event.target.value)
                }
                required
              />
            </label>
            <button
              className="rounded-lg bg-violet-600 px-3 py-2 text-xs text-white"
              disabled={
                mutation.isPending ||
                !returnCase.lines.some(
                  (line) => Number(authorizationQuantities[lineKey(line)] || 0) > 0
                ) ||
                !returnCase.lines.some(
                  (line) =>
                    line.authorizedReturnQuantity < line.shippedQuantity
                )
              }
            >
              Save additional authorization
            </button>
          </form>
        )}

      {returnCase.status === "rto_initiated" && (
        <form
          onSubmit={(event) =>
            submit(event, "transition", {
              targetStatus: "return_in_transit",
              reason,
              evidenceReferences: [],
            })
          }
          className="space-y-2 rounded-lg border border-white/10 p-3"
        >
          <h4 className="text-sm font-medium text-white">Record verified return transit</h4>
          <label className="block text-xs text-gray-300">
            External verification / evidence note
            <input className={fieldClass} value={reason} onChange={(e) => setReason(e.target.value)} required />
          </label>
          <button className="rounded-lg bg-violet-600 px-3 py-2 text-xs text-white" disabled={mutation.isPending}>
            Record return in transit
          </button>
        </form>
      )}

      {["rto_initiated", "return_in_transit", "received", "inspection_pending"].includes(
        returnCase.status
      ) &&
        !returnCase.receiptClosedAt && (
          <form
            onSubmit={(event) =>
              submit(event, "receipt", {
                requestKey: createReturnRequestKey(),
                receivingWarehouseId: warehouseId,
                physicalReceiptConfirmed,
                receiptClosed,
                notes,
                evidenceReferences: [],
                lines: returnCase.lines
                  .map((line) => ({
                    sourcePackageNumber: line.sourcePackageNumber,
                    sourceOrderItemIndex: line.sourceOrderItemIndex,
                    quantity: Number(receiptQuantities[lineKey(line)] || 0),
                  }))
                  .filter((line) => line.quantity > 0),
              })
            }
            className="space-y-3 rounded-lg border border-white/10 p-3"
          >
            <h4 className="text-sm font-medium text-white">Physical warehouse receipt</h4>
            {warehousesQuery.error && (
              <p role="alert" className="text-xs text-red-300">Receiving warehouses could not be loaded.</p>
            )}
            <label className="block text-xs text-gray-300">
              Receiving warehouse
              <select
                className={fieldClass}
                value={warehouseId}
                onChange={(event) => setWarehouseId(event.target.value)}
                required
              >
                <option value="">Select verified receiving warehouse</option>
                {(warehousesQuery.data ?? []).map((warehouse) => (
                  <option key={warehouse._id} value={warehouse._id}>
                    {warehouse.name} ({warehouse.code})
                  </option>
                ))}
              </select>
            </label>
            {returnCase.lines.map((line) => {
              const remaining =
                line.authorizedReturnQuantity - line.receivedQuantity;
              return (
                <label key={lineKey(line)} className="grid grid-cols-[1fr_6rem] items-center gap-2 text-xs text-gray-300">
                  <span>{line.productTitle} · package {line.sourcePackageNumber} · max {remaining} sellable unit(s)</span>
                  <input
                    className={fieldClass}
                    type="number"
                    min="0"
                    max={remaining}
                    step="1"
                    value={receiptQuantities[lineKey(line)] ?? ""}
                    onChange={(event) =>
                      setReceiptQuantities((current) => ({
                        ...current,
                        [lineKey(line)]: event.target.value,
                      }))
                    }
                    aria-label={`Received quantity for package ${line.sourcePackageNumber} ${line.productTitle}`}
                  />
                </label>
              );
            })}
            <label className="block text-xs text-gray-300">
              Receipt notes
              <textarea className={fieldClass} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
            </label>
            <label className="flex items-start gap-2 text-xs text-amber-100">
              <input
                type="checkbox"
                checked={physicalReceiptConfirmed}
                onChange={(event) => setPhysicalReceiptConfirmed(event.target.checked)}
                required
              />
              I physically verified the returned package and the quantities received, including none if no listed items were present.
            </label>
            <label className="flex items-start gap-2 text-xs text-gray-300">
              <input type="checkbox" checked={receiptClosed} onChange={(event) => setReceiptClosed(event.target.checked)} />
              Close receipt; any remaining authorized quantity will be recorded as missing.
            </label>
            <button className="rounded-lg bg-violet-600 px-3 py-2 text-xs text-white" disabled={mutation.isPending || warehousesQuery.isLoading}>
              Save physical receipt
            </button>
          </form>
        )}

      {["received", "inspection_pending"].includes(returnCase.status) && (
        <form
          onSubmit={(event) =>
            submit(event, "inspection", {
              requestKey: createReturnRequestKey(),
              physicalInspectionConfirmed,
              notes,
              evidenceReferences: [],
              lines: returnCase.lines
                .filter((line) => uninspected(line) > 0)
                .map((line) => {
                  const key = lineKey(line);
                  const categories = inspectionQuantities[key] ?? {
                    sellable: "",
                    damaged: "",
                    mismatched: "",
                  };
                  const sellableQuantity = Number(categories.sellable || 0);
                  const damagedQuantity = Number(categories.damaged || 0);
                  const mismatchedQuantity = Number(categories.mismatched || 0);
                  return {
                    sourcePackageNumber: line.sourcePackageNumber,
                    sourceOrderItemIndex: line.sourceOrderItemIndex,
                    inspectedQuantity:
                      sellableQuantity + damagedQuantity + mismatchedQuantity,
                    sellableQuantity,
                    damagedQuantity,
                    mismatchedQuantity,
                  };
                })
                .filter((line) => line.inspectedQuantity > 0),
            })
          }
          className="space-y-3 rounded-lg border border-white/10 p-3"
        >
          <h4 className="text-sm font-medium text-white">Physical inspection</h4>
          {returnCase.lines.filter((line) => uninspected(line) > 0).map((line) => {
            const key = lineKey(line);
            const categories = inspectionQuantities[key] ?? {
              sellable: "",
              damaged: "",
              mismatched: "",
            };
            return (
              <fieldset key={key} className="grid gap-2 rounded border border-white/5 p-2 sm:grid-cols-4">
                <legend className="px-1 text-xs text-gray-300">
                  {line.productTitle} · package {line.sourcePackageNumber} · inspect {uninspected(line)}
                </legend>
                {(["sellable", "damaged", "mismatched"] as const).map((category) => (
                  <label key={category} className="text-xs capitalize text-gray-400">
                    {category}
                    <input
                      className={fieldClass}
                      type="number"
                      min="0"
                      max={uninspected(line)}
                      step="1"
                      value={categories[category]}
                      onChange={(event) =>
                        setInspectionQuantities((current) => ({
                          ...current,
                          [key]: { ...categories, [category]: event.target.value },
                        }))
                      }
                    />
                  </label>
                ))}
              </fieldset>
            );
          })}
          <label className="block text-xs text-gray-300">
            Inspection notes (required)
            <textarea className={fieldClass} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} required />
          </label>
          <label className="flex items-start gap-2 text-xs text-amber-100">
            <input
              type="checkbox"
              checked={physicalInspectionConfirmed}
              onChange={(event) => setPhysicalInspectionConfirmed(event.target.checked)}
              required
            />
            I physically inspected the products and verified the sellable, damaged, and mismatched quantities.
          </label>
          <button className="rounded-lg bg-violet-600 px-3 py-2 text-xs text-white" disabled={mutation.isPending}>
            Save physical inspection
          </button>
        </form>
      )}

      {returnCase.status === "inspection_completed" && (
        <form
          onSubmit={(event) =>
            submit(event, "transition", {
              targetStatus: returnCase.lines.some(
                (line) => line.sellableQuantity > 0
              )
                ? "inventory_adjustment_pending"
                : "refund_review",
              reason,
            })
          }
          className="space-y-2 rounded-lg border border-white/10 p-3"
        >
          <h4 className="text-sm font-medium text-white">Inspection disposition</h4>
          <p className="text-xs text-gray-400">
            {needsDisposition
              ? "Proceed to inventory review; damaged or mismatched items must also be quarantined or disposed before refund review."
              : "No sellable or non-sellable inventory disposition is outstanding."}
          </p>
          <input className={fieldClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Administrator transition reason" required />
          <button className="rounded-lg bg-violet-600 px-3 py-2 text-xs text-white" disabled={mutation.isPending}>
            Continue to disposition
          </button>
        </form>
      )}

      {needsDisposition &&
        returnCase.nonSellableDisposition.status === "pending" &&
        returnCase.status !== "completed" && (
          <form
            onSubmit={(event) =>
              submit(event, "disposition", {
                status: "quarantined",
                reason,
              })
            }
            className="space-y-2 rounded-lg border border-amber-500/20 p-3"
          >
            <h4 className="text-sm font-medium text-white">Non-sellable item disposition</h4>
            <p className="text-xs text-amber-100">Damaged and mismatched units are never added to sellable stock.</p>
            <input className={fieldClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Quarantine reason" required />
            <button className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs text-amber-100" disabled={mutation.isPending}>
              Record quarantine
            </button>
          </form>
        )}

      {returnCase.status === "inventory_adjustment_pending" && (
        <div className="space-y-2 rounded-lg border border-white/10 p-3">
          <h4 className="text-sm font-medium text-white">Sellable inventory restoration</h4>
          <p className="text-xs text-gray-400">
            Only inspected sellable quantities are eligible. Receiving warehouse and variant are validated again by the server.
          </p>
          {!inventoryRestorationEnabled && (
            <p role="status" className="text-xs text-amber-200">
              {inventoryRestorationDisabledReason ?? "Return inventory restoration is disabled."}
            </p>
          )}
          <form onSubmit={(event) => submit(event, "inventory", {
            confirmInventoryRestoration: inventoryConfirmed,
            approvalReason: reason,
          })} className="space-y-2">
            <input className={fieldClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Inventory approval reason" required />
            <label className="flex items-start gap-2 text-xs text-amber-100">
              <input type="checkbox" checked={inventoryConfirmed} onChange={(event) => setInventoryConfirmed(event.target.checked)} required />
              Approve restoration of the verified sellable quantities to the receiving warehouse.
            </label>
            <button className="rounded-lg bg-violet-600 px-3 py-2 text-xs text-white" disabled={!inventoryRestorationEnabled || mutation.isPending}>
              Restore sellable quantities
            </button>
          </form>
        </div>
      )}

      {["inspection_completed", "inventory_adjustment_pending", "refund_review"].includes(returnCase.status) && (
        <form
          onSubmit={(event) => {
            const amountMinor = Number(expense.amount) * 100;
            submit(event, "expense", {
              requestKey: createReturnRequestKey(),
              expenseType: expense.type,
              amountMinor,
              currency: expense.currency,
              description: expense.description,
              evidenceReferences: [{ reference: expense.evidence, description: expense.description }],
            });
          }}
          className="grid gap-2 rounded-lg border border-white/10 p-3 sm:grid-cols-2"
        >
          <h4 className="text-sm font-medium text-white sm:col-span-2">Verified courier expense evidence</h4>
          <label className="text-xs text-gray-300">
            Expense type
            <select className={fieldClass} value={expense.type} onChange={(e) => setExpense({ ...expense, type: e.target.value })}>
              <option value="rto">RTO expense</option>
              <option value="forward">Forward courier expense</option>
            </select>
          </label>
          <label className="text-xs text-gray-300">
            Actual amount (₹)
            <input className={fieldClass} type="number" min="0" step="0.01" value={expense.amount} onChange={(e) => setExpense({ ...expense, amount: e.target.value })} required />
          </label>
          <label className="text-xs text-gray-300 sm:col-span-2">
            Expense description
            <input className={fieldClass} value={expense.description} onChange={(e) => setExpense({ ...expense, description: e.target.value })} required />
          </label>
          <label className="text-xs text-gray-300 sm:col-span-2">
            Evidence URL/reference
            <input className={fieldClass} value={expense.evidence} onChange={(e) => setExpense({ ...expense, evidence: e.target.value })} required />
          </label>
          <button className="w-fit rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-200 sm:col-span-2" disabled={mutation.isPending}>
            Record verified expense
          </button>
          <p className="text-[11px] text-gray-500 sm:col-span-2">
            Costs are not inferred. Forward expense must exactly match a saved actual shipment cost; an RTO amount requires actual evidence.
          </p>
        </form>
      )}

      {returnCase.status === "refund_review" && returnCase.refundReview.outcome === "not_reviewed" && (
        <form
          onSubmit={(event) => submit(event, "refund", {
            outcome: refundIds.trim() ? "refunds_processed" : "no_refund",
            refundIds: refundIds.split(",").map((id) => id.trim()).filter(Boolean),
            reason,
          })}
          className="space-y-2 rounded-lg border border-white/10 p-3"
        >
          <h4 className="text-sm font-medium text-white">Refund review (no automatic refund)</h4>
          <p className="text-xs text-gray-400">
            Verify processed refunds in Refund Management. Leave refund IDs empty to record an approved no-refund outcome.
          </p>
          <label className="block text-xs text-gray-300">
            Processed refund IDs (comma-separated; optional)
            <input className={fieldClass} value={refundIds} onChange={(e) => setRefundIds(e.target.value)} />
          </label>
          <label className="block text-xs text-gray-300">
            Review reason
            <textarea className={fieldClass} value={reason} onChange={(e) => setReason(e.target.value)} required />
          </label>
          <button className="rounded-lg bg-violet-600 px-3 py-2 text-xs text-white" disabled={mutation.isPending}>
            Resolve refund review
          </button>
        </form>
      )}

      {returnCase.status === "refund_review" &&
        returnCase.refundReview.outcome !== "not_reviewed" && (
        <form onSubmit={(event) => submit(event, "complete", { reason })} className="flex flex-wrap gap-2">
          <input className={`${fieldClass} max-w-sm`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Completion reason" required />
          <button className="rounded-lg border border-emerald-500/30 px-3 py-2 text-xs text-emerald-100" disabled={mutation.isPending}>
            Complete return case
          </button>
        </form>
      )}

      {mutation.isPending && <p role="status" className="text-xs text-gray-400">Saving return case update…</p>}
      {errorMessage && <p role="alert" className="text-xs text-red-300">{errorMessage}</p>}
    </div>
  );
}

export default ReturnCaseOperations;
