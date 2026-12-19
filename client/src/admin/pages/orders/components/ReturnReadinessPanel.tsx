import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import type { AdminOrder, AdminShipment } from "../../../api/adminOrderApi";
import {
  createAdminReturnCase,
  getAdminReturnCasesForOrder,
} from "../../../api/adminReturnApi";
import ReturnCaseOperations from "../../returns/ReturnCaseOperations";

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
    const lines = shipment.packages.flatMap((packageSnapshot) => {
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
    <section className="space-y-4 rounded-xl border border-amber-500/20 bg-slate-900/50 p-4 sm:p-5">
      <div>
        <h3 className="font-semibold text-white">Return and RTO readiness</h3>
        <p className="mt-1 text-xs text-gray-400">
          Compare proposed returns with the immutable outbound snapshots.
          Courier events do not create or advance return records.
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-lg border border-white/5 bg-slate-950/40 p-3">
          <p className="text-xs text-gray-500">Provider RTO status</p>
          <p className="mt-1 text-sm text-amber-200">Not verified or normalized</p>
        </div>
        <div className="rounded-lg border border-white/5 bg-slate-950/40 p-3">
          <p className="text-xs text-gray-500">Physical warehouse receipt</p>
          <p className="mt-1 text-sm text-amber-200">Not recorded</p>
        </div>
        <div className="rounded-lg border border-white/5 bg-slate-950/40 p-3">
          <p className="text-xs text-gray-500">Product inspection</p>
          <p className="mt-1 text-sm text-amber-200">Not recorded</p>
        </div>
        <div className="rounded-lg border border-white/5 bg-slate-950/40 p-3">
          <p className="text-xs text-gray-500">Sellable inventory adjustment</p>
          <p className="mt-1 text-sm text-amber-200">Not performed</p>
        </div>
        <div className="rounded-lg border border-white/5 bg-slate-950/40 p-3">
          <p className="text-xs text-gray-500">Refund review</p>
          <p className="mt-1 text-sm text-gray-200">
            Separate · use Refund Management below
          </p>
        </div>
      </div>

      <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-100">
        RTO information is entered only after external verification. The source
        warehouse is not assumed to be the receiving warehouse. Receipt,
        inspection, inventory approval, and refund review require separate
        administrator actions.
      </p>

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
      {!isLoading && !error && shipments.length === 0 && (
        <p className="text-sm text-gray-400">
          No original shipment packages are available for return review.
        </p>
      )}
      {!isLoading &&
        !error &&
        shipments.map((shipment) => {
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
                  Source shipment {shipment.awb || shipment._id} · booking{" "}
                  {shipment.bookingState.replace(/_/g, " ")}
                </p>
              </div>
              <p className="text-xs text-amber-200">
                Receiving warehouse: not selected or confirmed
              </p>
            </div>

            {shipment.packages.map((packageSnapshot, packageIndex) => {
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
                                {!existingCase && matchesOrderItem && (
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
                <form
                  onSubmit={(event) => createReturnCase(event, shipment)}
                  className="space-y-3 rounded-lg border border-white/10 p-3"
                >
                  <h5 className="text-sm font-medium text-gray-200">
                    Create verified return case
                  </h5>
                  <p className="text-xs text-gray-500">
                    One case per source shipment. Enter only authorized quantities in the original sellable unit.
                  </p>
                  <label className="block text-xs text-gray-300">
                    External RTO / return verification notes
                    <input
                      name="sourceDescription"
                      required
                      className="mt-1 w-full rounded border border-white/10 bg-slate-950 px-3 py-2 text-white"
                    />
                  </label>
                  <label className="block text-xs text-gray-300">
                    Evidence reference
                    <input
                      name="evidence"
                      required
                      className="mt-1 w-full rounded border border-white/10 bg-slate-950 px-3 py-2 text-white"
                    />
                  </label>
                  <label className="flex items-start gap-2 text-xs text-amber-100">
                    <input name="handoverVerified" type="checkbox" required />
                    I independently verified physical courier handover or return eligibility from the cited evidence.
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
                    className="rounded-lg bg-violet-600 px-3 py-2 text-xs text-white disabled:opacity-50"
                  >
                    {createMutation.isPending ? "Creating..." : "Create return case"}
                  </button>
                </form>
              )}
          </article>
        );
        })}
    </section>
  );
}

export default ReturnReadinessPanel;
