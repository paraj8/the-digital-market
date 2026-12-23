import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import type { AdminOrder, AdminShipment } from "../../../api/adminOrderApi";
import {
  createAdminReturnCase,
  getAdminReturnCasesForOrder,
} from "../../../api/adminReturnApi";
import ReturnCaseOperations from "../../returns/ReturnCaseOperations";
import CopyTextButton from "./CopyTextButton";
import { formatStatusLabel } from "../orderFormatters";

interface ReturnReadinessPanelProps {
  orderId: string;
  orderItems: AdminOrder["items"];
  shipments: Pick<
    AdminShipment,
    "_id" | "providerId" | "warehouse" | "awb" | "bookingState" | "packages"
  >[];
  isLoading: boolean;
  error: boolean;
}

const sameId = (left: string | null | undefined, right: string | null | undefined) =>
  String(left ?? "") === String(right ?? "");

function ReturnReadinessPanel({
  orderId,
  orderItems,
  shipments,
  isLoading,
  error,
}: ReturnReadinessPanelProps) {
  const queryClient = useQueryClient();
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const casesQuery = useQuery({
    queryKey: ["admin-return-cases-for-order", orderId],
    queryFn: () => getAdminReturnCasesForOrder(orderId),
  });
  const createMutation = useMutation({
    mutationFn: createAdminReturnCase,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["admin-return-cases-for-order", orderId],
        }),
        queryClient.invalidateQueries({ queryKey: ["admin-return-cases"] }),
      ]);
    },
  });
  const caseForShipment = (shipmentId: string) =>
    casesQuery.data?.cases.find(
      (returnCase) => returnCase.sourceShipment === shipmentId
    );
  const returnShipments = shipments.filter(
    (shipment) =>
      (shipment.bookingState === "booked" && Boolean(shipment.awb)) ||
      Boolean(caseForShipment(shipment._id))
  );
  const quantityKey = (
    shipmentId: string,
    packageNumber: number,
    itemIndex: number
  ) => `${shipmentId}:${packageNumber}:${itemIndex}`;

  const createReturnCase = (
    event: FormEvent<HTMLFormElement>,
    shipment: ReturnReadinessPanelProps["shipments"][number]
  ) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const sourceDescription = String(formData.get("sourceDescription") ?? "").trim();
    const evidence = String(formData.get("evidence") ?? "").trim();
    const lines = (Array.isArray(shipment.packages)
      ? shipment.packages
      : []).flatMap((packageSnapshot) => {
      const contents =
        packageSnapshot.contents?.length
          ? packageSnapshot.contents
          : packageSnapshot.orderItemIndex !== undefined &&
              packageSnapshot.productId
            ? [
                {
                  orderItemIndex: packageSnapshot.orderItemIndex,
                  productId: packageSnapshot.productId,
                  variantId: packageSnapshot.variantId ?? null,
                  quantity: packageSnapshot.quantity ?? 0,
                },
              ]
            : [];
      return contents.flatMap((content) => {
        const quantity = Number(
          quantities[
            quantityKey(
              shipment._id,
              packageSnapshot.packageNumber,
              content.orderItemIndex
            )
          ]
        );
        if (!Number.isSafeInteger(quantity) || quantity <= 0) return [];
        return [
          {
            packageNumber: packageSnapshot.packageNumber,
            orderItemIndex: content.orderItemIndex,
            productId: content.productId,
            variantId: content.variantId ?? null,
            quantity,
          },
        ];
      });
    });
    createMutation.mutate({
      orderId,
      shipmentId: shipment._id,
      physicalHandoverVerified:
        formData.get("handoverVerified") === "on",
      externalVerification: {
        sourceDescription,
        evidenceReferences: [
          { reference: evidence, description: sourceDescription },
        ],
      },
      lines,
    });
  };

  return (
    <section className="space-y-4 rounded-xl border border-white/10 bg-slate-900/50 p-4 sm:p-5">
      <div>
        <h2 className="font-semibold text-white">Returns</h2>
        <p className="mt-1 text-xs text-gray-400">
          Existing return cases and actions are shown here. New cases require a
          confirmed shipment and administrator-verified handover evidence.
        </p>
      </div>

      {casesQuery.isLoading && (
        <p role="status" className="text-sm text-gray-400">
          Loading recorded return cases...
        </p>
      )}
      {casesQuery.isError && (
        <p role="alert" className="text-sm text-red-300">
          Return cases could not be loaded.
        </p>
      )}
      {createMutation.error && (
        <p role="alert" className="text-sm text-red-300">
          {createMutation.error instanceof Error
            ? createMutation.error.message
            : "Return case creation failed."}
        </p>
      )}

      {isLoading && (
        <p role="status" className="text-sm text-gray-400">
          Loading original shipment package snapshots...
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-300">
          Original shipment snapshots could not be loaded.
        </p>
      )}
      {!isLoading &&
        !error &&
        !casesQuery.isLoading &&
        !casesQuery.isError &&
        returnShipments.length === 0 && (
          <div className="rounded-xl border border-white/5 bg-slate-950/30 p-5">
            <p className="font-medium text-gray-200">No active returns</p>
            <p className="mt-1 text-sm text-gray-400">
              No return cases are recorded for this order. Return creation
              becomes available after a shipment is confirmed and the required
              handover evidence is verified.
            </p>
          </div>
      )}
      {!isLoading &&
        !error &&
        returnShipments.map((shipment) => {
          const existingCase = caseForShipment(shipment._id);
          return (
          <article
            key={shipment._id}
            className="space-y-3 rounded-lg border border-white/10 bg-slate-950/30 p-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="text-sm font-medium text-gray-200">
                  {shipment.providerId} shipment ·{" "}
                  {shipment.warehouse.warehouseName} (
                  {shipment.warehouse.warehouseCode})
                </h4>
                <p className="mt-1 text-xs text-gray-500">
                  Source shipment {shipment.awb || "AWB unavailable"} ·{" "}
                  {shipment.awb && (
                    <CopyTextButton value={shipment.awb} label="AWB" />
                  )}
                </p>
              </div>
              {existingCase && (
                <p className="text-xs text-violet-200">
                  {formatStatusLabel(existingCase.status)}
                </p>
              )}
            </div>

            {(Array.isArray(shipment.packages)
              ? shipment.packages
              : []).map((packageSnapshot, packageIndex) => {
              const contents =
                packageSnapshot.contents?.length
                  ? packageSnapshot.contents
                  : packageSnapshot.orderItemIndex !== undefined &&
                      packageSnapshot.productId
                    ? [
                        {
                          orderItemIndex: packageSnapshot.orderItemIndex,
                          productId: packageSnapshot.productId,
                          variantId: packageSnapshot.variantId ?? null,
                          sku: "",
                          quantity: packageSnapshot.quantity ?? 0,
                        },
                      ]
                    : [];
              return (
                <div
                  key={`${shipment._id}-${packageSnapshot.packageNumber}-${packageIndex}`}
                  className="rounded-lg border border-white/5 p-3"
                >
                  <p className="text-xs font-medium text-gray-300">
                    Package {packageSnapshot.packageNumber} · saved snapshot
                  </p>
                  {contents.length === 0 ? (
                    <p className="mt-2 text-xs text-amber-200">
                      Package contents cannot be matched to original order
                      items; manual snapshot review is required.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {contents.map((content, contentIndex) => {
                        const item = orderItems[content.orderItemIndex];
                        const matchesOrderItem = Boolean(
                          item &&
                            sameId(item.product, content.productId) &&
                            sameId(item.variantId, content.variantId) &&
                            Number.isSafeInteger(content.quantity) &&
                            content.quantity > 0
                        );
                        return (
                          <li
                            key={`${content.orderItemIndex}-${content.variantId ?? "base"}-${contentIndex}`}
                            className="text-xs text-gray-400"
                          >
                            {matchesOrderItem ? (
                              <>
                                <span className="text-gray-200">
                                  {item.title}
                                </span>
                                {item.attributes &&
                                  Object.entries(item.attributes).map(
                                    ([name, value]) => (
                                      <span key={name}>
                                        {" "}
                                        · {name}: {value}
                                      </span>
                                    )
                                  )}
                                {" · "}
                                {content.quantity} sellable unit(s)
                                {!existingCase &&
                                  shipment.bookingState === "booked" &&
                                  shipment.awb &&
                                  matchesOrderItem && (
                                  <label className="ml-2 inline-flex items-center gap-1">
                                    Return quantity
                                    <input
                                      type="number"
                                      min="0"
                                      max={content.quantity}
                                      step="1"
                                      value={
                                        quantities[
                                          quantityKey(
                                            shipment._id,
                                            packageSnapshot.packageNumber,
                                            content.orderItemIndex
                                          )
                                        ] ?? ""
                                      }
                                      onChange={(event) =>
                                        setQuantities((current) => ({
                                          ...current,
                                          [quantityKey(
                                            shipment._id,
                                            packageSnapshot.packageNumber,
                                            content.orderItemIndex
                                          )]: event.target.value,
                                        }))
                                      }
                                      aria-label={`Return quantity for ${item.title}, package ${packageSnapshot.packageNumber}`}
                                      className="w-20 rounded border border-white/10 bg-slate-950 px-2 py-1 text-white"
                                    />
                                  </label>
                                )}
                              </>
                            ) : (
                              <span className="text-amber-200">
                                Original item reference mismatch; quantity
                                withheld from the readiness summary.
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="mt-2 text-[11px] text-gray-500">
                    Package quantities describe the saved outbound snapshot;
                    they do not prove courier handover, return, or receipt.
                  </p>
                </div>
              );
            })}
              {existingCase ? (
                <div className="space-y-3 rounded-lg border border-violet-500/20 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-gray-200">
                      Return case · {existingCase.status.replace(/_/g, " ")}
                    </p>
                    <Link className="text-xs text-violet-300 hover:underline" to="/admin/returns">
                      Open Returns and RTO queue
                    </Link>
                  </div>
                  <ReturnCaseOperations
                    returnCase={existingCase}
                    inventoryRestorationEnabled={
                      casesQuery.data?.inventoryRestorationEnabled ?? false
                    }
                    inventoryRestorationDisabledReason={
                      casesQuery.data?.inventoryRestorationDisabledReason ?? null
                    }
                    onUpdated={() => {
                      void queryClient.invalidateQueries({
                        queryKey: ["admin-return-cases-for-order", orderId],
                      });
                    }}
                  />
                </div>
              ) : (
                <details className="rounded-lg border border-white/10 p-3">
                  <summary className="min-h-8 cursor-pointer py-1 text-sm font-medium text-gray-200">
                    Create a verified return case
                  </summary>
                  <form
                    onSubmit={(event) => createReturnCase(event, shipment)}
                    className="mt-3 space-y-3"
                  >
                    <p className="text-xs text-gray-500">
                      One case per source shipment. Enter authorized quantities
                      in the original sellable unit and cite evidence of
                      physical handover or return eligibility.
                    </p>
                    <label className="block text-xs text-gray-300">
                      External return verification notes
                      <input
                        name="sourceDescription"
                        required
                        className="mt-1 min-h-10 w-full rounded border border-white/10 bg-slate-950 px-3 py-2 text-white"
                      />
                    </label>
                    <label className="block text-xs text-gray-300">
                      Evidence reference
                      <input
                        name="evidence"
                        required
                        className="mt-1 min-h-10 w-full rounded border border-white/10 bg-slate-950 px-3 py-2 text-white"
                      />
                    </label>
                    <label className="flex min-h-10 items-start gap-2 py-2 text-xs text-amber-100">
                      <input
                        name="handoverVerified"
                        type="checkbox"
                        required
                        className="mt-0.5"
                      />
                      I independently verified physical courier handover or
                      return eligibility from the cited evidence.
                    </label>
                    <button
                      type="submit"
                      disabled={
                        createMutation.isPending ||
                        !Object.entries(quantities).some(
                          ([key, value]) =>
                            key.startsWith(`${shipment._id}:`) &&
                            Number(value) > 0
                        )
                      }
                      className="min-h-10 rounded-lg bg-violet-600 px-4 py-2 text-sm text-white disabled:opacity-50"
                    >
                      {createMutation.isPending ? "Creating..." : "Create return case"}
                    </button>
                  </form>
                </details>
              )}
          </article>
        );
        })}
    </section>
  );
}

export default ReturnReadinessPanel;
