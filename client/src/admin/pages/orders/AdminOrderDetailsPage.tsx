import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Circle,
  ClipboardList,
  CreditCard,
  MapPin,
  Package,
  PackageCheck,
  PackagePlus,
  Truck,
  UserRound,
  XCircle,
} from "lucide-react";
import { useQueries, useQuery } from "@tanstack/react-query";

import {
  getAdminRefundSummary,
  getCourierCapabilities,
  getOrderShipments,
  getShipmentReadinessPreview,
  getShipmentTrackingHistory,
  type AdminOrder,
  type AdminOrderStatus,
  type AdminShipment,
} from "../../api/adminOrderApi";
import { useAdminOrder } from "../../hooks/useAdminOrder";
import ShipmentOperations from "./components/ShipmentOperations";
import RefundManagement from "./components/RefundManagement";
import ReturnReadinessPanel from "./components/ReturnReadinessPanel";
import OrderActionsMenu from "./components/OrderActionsMenu";
import OrderStatusBadge from "./components/OrderStatusBadge";
import CopyTextButton from "./components/CopyTextButton";
import {
  formatInrAmount,
  formatOrderReference,
  formatStatusLabel,
} from "./orderFormatters";

type OrderTab = "overview" | "shipping" | "payments" | "returns" | "activity";

interface AdminOrderDetailsPageProps {
  orderId: string;
  onBack: () => void;
  onUpdateStatus: (
    orderId: string,
    orderStatus: AdminOrderStatus
  ) => Promise<unknown>;
  updating: boolean;
}

const TABS: { id: OrderTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "shipping", label: "Shipping" },
  { id: "payments", label: "Payments" },
  { id: "returns", label: "Returns" },
  { id: "activity", label: "Activity" },
];

const isOrderTab = (value: string | null): value is OrderTab =>
  TABS.some((tab) => tab.id === value);

class OrderDetailsErrorBoundary extends Component<
  {
    children: ReactNode;
    onBack: () => void;
    currentRoute: string;
    currentTab: OrderTab;
  },
  { hasError: boolean }
> {
  state = { hasError: false };
  previousRoute = "";
  previousTab: OrderTab = "overview";

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(
      "[TDM AdminOrderDetails] render exception",
      {
        name: error?.name,
        message: error?.message,
        previousTab: this.previousTab,
        currentTab: this.props.currentTab,
        previousRoute: this.previousRoute,
        currentRoute: this.props.currentRoute,
        lifecycle: "order-detail-render",
      },
      error?.stack,
      info.componentStack
    );
  }

  componentDidUpdate(previousProps: {
    currentRoute: string;
    currentTab: OrderTab;
  }) {
    this.previousRoute = previousProps.currentRoute;
    this.previousTab = previousProps.currentTab;
    if (
      this.state.hasError &&
      (previousProps.currentRoute !== this.props.currentRoute ||
        previousProps.currentTab !== this.props.currentTab)
    ) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <section
        role="alert"
        className="mx-auto max-w-2xl rounded-2xl border border-red-500/20 bg-red-500/5 p-6 text-center"
      >
        <h1 className="text-lg font-semibold text-white">
          Order details unavailable
        </h1>
        <p className="mt-2 text-sm text-red-200">
          An unexpected display error occurred. Your browser session and the
          order route are still available.
        </p>
        <button
          type="button"
          onClick={this.props.onBack}
          className="mt-5 min-h-10 rounded-lg border border-white/10 px-4 py-2 text-sm text-gray-200 hover:bg-white/5"
        >
          Back to orders
        </button>
      </section>
    );
  }
}

const cardClass =
  "min-w-0 rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-5";
const headingClass = "text-sm font-semibold text-white";
const secondaryTextClass = "text-sm text-gray-400";
const smallLabelClass = "text-xs text-gray-500";

const orderNumber = formatOrderReference;

function formatDate(value: string, includeTime = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(includeTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

function getTrackingMilestone(
  shipments: AdminShipment[],
  milestone: string
): boolean {
  return shipments.some(
    (shipment) =>
      shipment.tracking?.status === milestone ||
      (Array.isArray(shipment.tracking?.events)
        ? shipment.tracking.events.some((event) => event.status === milestone)
        : false)
  );
}

function FulfilmentTimeline({
  order,
  shipments,
}: {
  order: AdminOrder;
  shipments: AdminShipment[];
}) {
  if (order.orderStatus === "cancelled") {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-red-500/20 bg-red-500/5 p-4">
        <XCircle size={19} className="mt-0.5 shrink-0 text-red-300" />
        <div>
          <p className="font-medium text-red-200">Order cancelled</p>
          <p className="mt-1 text-xs text-gray-400">
            Order cancellation is separate from any shipment cancellation.
          </p>
        </div>
      </div>
    );
  }

  const milestones = [
    {
      label: "Order confirmed",
      Icon: CheckCircle2,
      done: ["confirmed", "processing", "shipped", "delivered"].includes(
        order.orderStatus
      ),
    },
    {
      label: "Packed",
      Icon: PackageCheck,
      done: false,
    },
    {
      label: "Shipment booked",
      Icon: PackagePlus,
      done: shipments.some((shipment) => shipment.bookingState === "booked"),
    },
    {
      label: "Picked up",
      Icon: Truck,
      done:
        shipments.some((shipment) => Boolean(shipment.tracking?.handedOverAt)) ||
        getTrackingMilestone(shipments, "picked_up"),
    },
    {
      label: "In transit",
      Icon: Truck,
      done: getTrackingMilestone(shipments, "in_transit"),
    },
    {
      label: "Out for delivery",
      Icon: MapPin,
      done: getTrackingMilestone(shipments, "out_for_delivery"),
    },
    {
      label: "Delivered",
      Icon: CheckCircle2,
      done: getTrackingMilestone(shipments, "delivered"),
    },
  ];
  const bookingUnknown = shipments.some(
    (shipment) => shipment.bookingState === "booking_unknown"
  );
  const cancellationUnknown = shipments.some(
    (shipment) => shipment.bookingState === "cancellation_unknown"
  );
  const cancelledShipment = shipments.some(
    (shipment) => shipment.bookingState === "cancelled"
  );
  const bookedCount = shipments.filter(
    (shipment) => shipment.bookingState === "booked"
  ).length;

  return (
    <div className="space-y-4">
      {bookingUnknown && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          Shipment confirmation is required. Reconcile this booking before
          considering another attempt.
        </p>
      )}
      {cancellationUnknown && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          Cancellation confirmation is required. This is separate from booking
          status.
        </p>
      )}
      {cancelledShipment && (
        <p className="flex items-start gap-2 rounded-lg border border-gray-500/20 bg-white/[0.03] p-3 text-xs text-gray-300">
          <XCircle size={15} className="mt-0.5 shrink-0" />
          At least one shipment is cancelled; the order status remains
          independent.
        </p>
      )}
      {bookedCount > 0 && bookedCount < shipments.length && (
        <p className="rounded-lg border border-violet-500/20 bg-violet-500/5 p-3 text-xs text-violet-200">
          Partially shipped · {bookedCount} of {shipments.length} shipment
          groups booked.
        </p>
      )}
      {shipments.some(
        (shipment) => shipment.tracking?.status === "return_to_origin"
      ) && (
        <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200">
          Return-to-origin movement is recorded. Review the Returns tab; no
          refund or inventory change is implied.
        </p>
      )}
      <ol className="flex min-w-0 items-start overflow-x-auto pb-2 [scrollbar-width:thin]">
        {milestones.map(({ label, Icon, done }, index) => (
          <li
            key={label}
            className="flex min-w-[92px] flex-1 items-start last:flex-none"
          >
            <div className="flex min-w-0 flex-col items-center text-center">
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full border ${
                  done
                    ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
                    : "border-white/10 bg-slate-950/50 text-gray-600"
                }`}
                aria-label={`${label}: ${done ? "recorded" : "not recorded"}`}
              >
                {done ? <Icon size={17} /> : <Circle size={15} />}
              </span>
              <span
                className={`mt-2 text-[11px] leading-4 ${
                  done ? "text-gray-200" : "text-gray-500"
                }`}
              >
                {label}
              </span>
              {!done && label === "Packed" && (
                <span className="mt-1 text-[10px] text-gray-600">
                  Not recorded
                </span>
              )}
            </div>
            {index < milestones.length - 1 && (
              <span
                aria-hidden="true"
                className={`mt-[17px] h-px min-w-4 flex-1 ${
                  done && milestones[index + 1].done
                    ? "bg-emerald-400/50"
                    : "bg-white/10"
                }`}
              />
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function OverviewTab({
  order,
  shipments,
  shipmentsLoading,
  shipmentsError,
}: {
  order: AdminOrder;
  shipments: AdminShipment[];
  shipmentsLoading: boolean;
  shipmentsError: boolean;
}) {
  const shipping =
    order.shippingDestination ?? order.shippingAddress ?? ({} as NonNullable<AdminOrder["shippingAddress"]>);
  return (
    <div className="space-y-5">
      <section className={cardClass}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Package size={17} className="text-violet-300" />
            <h2 className={headingClass}>Order items</h2>
          </div>
          <div className="text-right">
            <p className={smallLabelClass}>Order total</p>
            <p className="text-lg font-semibold text-white">
              {formatInrAmount(order.totalAmount)}
            </p>
          </div>
        </div>
        <div className="divide-y divide-white/5">
          {(Array.isArray(order.items) ? order.items : []).map((item, index) => (
            <article
              key={`${item.product}-${item.variantId ?? "base"}-${index}`}
              className="flex min-w-0 gap-3 py-4 first:pt-2 last:pb-0 sm:gap-4"
            >
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-slate-950 sm:h-20 sm:w-20">
                {item.image ? (
                  <img
                    src={item.image}
                    alt={item.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-[10px] text-gray-600">
                    No image
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="break-words text-sm font-medium text-gray-100">
                  {item.title}
                </h3>
                {item.attributes &&
                  Object.entries(item.attributes).map(([name, value]) => (
                    <p key={name} className="mt-1 text-xs text-gray-500">
                      {name}: {value}
                    </p>
                  ))}
                <p className="mt-1 break-all text-xs text-gray-500">
                  {item.sku ? `SKU ${item.sku} · ` : ""}Qty {item.quantity}
                </p>
                <p className="mt-2 text-xs text-gray-300">
                  {formatInrAmount(item.price)} each ·{" "}
                  {formatInrAmount(item.subtotal)}
                </p>
                {item.allocations && item.allocations.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {item.allocations.map((allocation) => (
                      <span
                        key={`${allocation.warehouseId}-${allocation.quantity}`}
                        className="rounded-full border border-white/10 px-2 py-1 text-[11px] text-gray-400"
                      >
                        {allocation.warehouseName} ({allocation.warehouseCode})
                        {" "}× {allocation.quantity}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/5 pt-4 text-xs">
          <span className="text-gray-500">Inventory</span>
          <OrderStatusBadge
            status={
              order.inventoryStatus === "deducted"
                ? "Stock allocated"
                : order.inventoryStatus ?? "not_deducted"
            }
          />
          {order.reservationRequired && (
            <span className="text-gray-500">
              Reservation {order.inventoryReservation ? "recorded" : "required"}
            </span>
          )}
        </div>
      </section>

      <section className={cardClass}>
        <div className="mb-4 flex items-center gap-2">
          <ClipboardList size={17} className="text-violet-300" />
          <h2 className={headingClass}>Fulfilment progress</h2>
        </div>
        {shipmentsLoading ? (
          <p role="status" className={secondaryTextClass}>
            Loading shipment evidence...
          </p>
        ) : shipmentsError ? (
          <p role="alert" className="text-sm text-red-300">
            Shipment evidence could not be loaded.
          </p>
        ) : (
          <FulfilmentTimeline order={order} shipments={shipments} />
        )}
      </section>

      <section className={`${cardClass} grid gap-5 md:grid-cols-2`}>
        <div className="min-w-0">
          <div className="mb-3 flex items-center gap-2">
            <UserRound size={17} className="text-violet-300" />
            <h2 className={headingClass}>Customer</h2>
          </div>
          <p className="break-words font-medium text-gray-100">
            {order.user?.fullName ?? "Unknown customer"}
          </p>
          <p className="mt-1 break-all text-sm text-gray-400">
            {order.user?.email ?? "Customer account unavailable"}
          </p>
          <p className="mt-3 text-xs text-gray-500">
            Payment method · {formatStatusLabel(order.paymentMethod)}
          </p>
        </div>
        <div className="min-w-0 border-white/5 md:border-l md:pl-5">
          <div className="mb-3 flex items-center gap-2">
            <MapPin size={17} className="text-violet-300" />
            <h2 className={headingClass}>Deliver to</h2>
          </div>
          <address className="break-words not-italic text-sm leading-6 text-gray-400">
            <span className="font-medium text-gray-100">{shipping.fullName}</span>
            <br />
            {shipping.phone}
            <br />
            {shipping.addressLine1}
            {shipping.addressLine2 && <>, {shipping.addressLine2}</>}
            {shipping.landmark && <>, {shipping.landmark}</>}
            <br />
            {shipping.city}, {shipping.state} {shipping.postalCode}
            <br />
            {shipping.country}
          </address>
        </div>
      </section>
      {order.notes && (
        <section className={cardClass}>
          <h2 className={headingClass}>Order notes</h2>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm text-gray-400">
            {order.notes}
          </p>
        </section>
      )}
    </div>
  );
}

function ActivityTab({
  order,
  shipments,
  shipmentsLoading,
  shipmentsError,
}: {
  order: AdminOrder;
  shipments: AdminShipment[];
  shipmentsLoading: boolean;
  shipmentsError: boolean;
}) {
  const trackingQueries = useQueries({
    queries: shipments.map((shipment) => ({
      queryKey: ["admin-shipment-tracking", order._id, shipment._id],
      queryFn: () => getShipmentTrackingHistory(order._id, shipment._id),
    })),
  });
  const refundQuery = useQuery({
    queryKey: ["admin-order-refund-summary", order._id],
    queryFn: () => getAdminRefundSummary(order._id),
  });
  const events = useMemo(() => {
    const records: {
      key: string;
      at: string;
      title: string;
      detail: string;
      tone: "success" | "warning" | "error" | "neutral";
    }[] = [
      {
        key: `order-created-${order._id}`,
        at: order.createdAt,
        title: "Order created",
        detail: `${orderNumber(order._id)} · ${formatInrAmount(order.totalAmount)}`,
        tone: "neutral",
      },
    ];

    shipments.forEach((shipment) => {
      (Array.isArray(shipment.attempts) ? shipment.attempts : []).forEach((attempt, index) => {
        records.push({
          key: `${shipment._id}-attempt-${attempt.operation}-${index}`,
          at: attempt.finishedAt ?? attempt.requestedAt,
          title: `${formatStatusLabel(attempt.operation)} attempt · ${formatStatusLabel(attempt.status)}`,
          detail: [
            formatStatusLabel(shipment.providerId),
            shipment.warehouse.warehouseName,
            attempt.result ? formatStatusLabel(attempt.result) : "",
            attempt.safeMessage ?? "",
          ]
            .filter(Boolean)
            .join(" · "),
          tone:
            attempt.status === "succeeded"
              ? "success"
              : attempt.status === "failed" || attempt.status === "not_found"
                ? "error"
                : "warning",
        });
      });
    });

    trackingQueries.forEach((query, queryIndex) => {
      const shipment = shipments[queryIndex];
      (query.data?.events ?? []).forEach((event) => {
        records.push({
          key: `${shipment?._id}-tracking-${event._id}`,
          at: event.occurredAt ?? event.receivedAt,
          title: `Tracking · ${formatStatusLabel(event.status)}`,
          detail: [
            event.description,
            event.location
              ? [event.location.city, event.location.state]
                  .filter(Boolean)
                  .join(", ")
              : "",
          ]
            .filter(Boolean)
            .join(" · "),
          tone:
            event.status === "delivered"
              ? "success"
              : ["exception", "lost", "return_to_origin"].includes(event.status)
                ? "warning"
                : "neutral",
        });
      });
      (query.data?.receipts ?? []).forEach((receipt) => {
        records.push({
          key: `${shipment?._id}-receipt-${receipt._id}`,
          at: receipt.receivedAt,
          title: `Tracking receipt · ${formatStatusLabel(receipt.outcome)}`,
          detail: [formatStatusLabel(receipt.source), receipt.safeMessage ?? ""]
            .filter(Boolean)
            .join(" · "),
          tone:
            receipt.outcome === "accepted" || receipt.outcome === "duplicate"
              ? "success"
              : "warning",
        });
      });
    });

    (Array.isArray(refundQuery.data?.data?.refunds)
      ? refundQuery.data.data.refunds
      : []).forEach((refund) => {
      records.push({
        key: `refund-${refund.id}`,
        at: refund.createdAt,
        title: `Refund · ${formatStatusLabel(refund.status)}`,
        detail: `${formatInrAmount(refund.amountPaise / 100)} · ${refund.reason}`,
        tone:
          refund.status === "processed"
            ? "success"
            : refund.status === "failed"
              ? "error"
              : "warning",
      });
      (refund.reconciliationHistory ?? []).forEach((entry, index) => {
        records.push({
          key: `refund-${refund.id}-reconciliation-${index}`,
          at: entry.recordedAt,
          title: `Refund reconciliation · ${formatStatusLabel(entry.outcome)}`,
          detail: entry.providerStatus
            ? `Provider status: ${formatStatusLabel(entry.providerStatus)}`
            : "No provider status was recorded.",
          tone:
            entry.outcome === "reconciled"
              ? "success"
              : entry.outcome.includes("failed")
                ? "error"
                : "warning",
        });
      });
    });

    return records.sort(
      (left, right) => new Date(right.at).getTime() - new Date(left.at).getTime()
    );
  }, [order, refundQuery.data, shipments, trackingQueries]);

  if (shipmentsLoading) {
    return (
      <p role="status" className={secondaryTextClass}>
        Loading recorded activity...
      </p>
    );
  }
  if (shipmentsError) {
    return (
      <p
        role="alert"
        className="rounded-xl border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-200"
      >
        Shipment activity could not be loaded.
      </p>
    );
  }

  return (
    <section className={cardClass}>
      <div className="flex items-center gap-2">
        <Activity size={17} className="text-violet-300" />
        <h2 className={headingClass}>Activity</h2>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        Recorded order, shipment, tracking, and refund events. Missing history
        is not inferred.
      </p>
      {trackingQueries.some((query) => query.isError) && (
        <p role="alert" className="mt-3 text-xs text-amber-200">
          Some tracking history could not be loaded; available recorded events
          are still shown.
        </p>
      )}
      {refundQuery.isError && (
        <p role="alert" className="mt-3 text-xs text-amber-200">
          Refund history is currently unavailable.
        </p>
      )}
      {events.length === 0 ? (
        <p className="mt-5 rounded-xl border border-white/5 bg-slate-950/30 p-5 text-sm text-gray-400">
          No recorded activity is available for this order yet.
        </p>
      ) : (
        <ol className="mt-5 space-y-0">
          {events.map((event) => {
            const Icon =
              event.tone === "success"
                ? CheckCircle2
                : event.tone === "error"
                  ? XCircle
                  : event.tone === "warning"
                    ? AlertTriangle
                    : Circle;
            const iconClass =
              event.tone === "success"
                ? "text-emerald-300"
                : event.tone === "error"
                  ? "text-red-300"
                  : event.tone === "warning"
                    ? "text-amber-300"
                    : "text-violet-300";
            return (
              <li
                key={event.key}
                className="relative border-l border-white/10 pb-5 pl-7 last:border-l-transparent last:pb-0"
              >
                <Icon
                  size={16}
                  className={`absolute -left-[9px] top-0.5 bg-slate-900 ${iconClass}`}
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-gray-100">{event.title}</p>
                {event.detail && (
                  <p className="mt-1 break-words text-xs text-gray-400">
                    {event.detail}
                  </p>
                )}
                <time
                  className="mt-1 block text-[11px] text-gray-600"
                  dateTime={event.at}
                >
                  {formatDate(event.at, true)}
                </time>
              </li>
            );
          })}
        </ol>
      )}
      {shipments.some((shipment) =>
        Array.isArray(shipment.attempts) && shipment.attempts.length > 0
      ) && (
        <details className="mt-5 rounded-xl border border-white/10 bg-slate-950/30 p-4">
          <summary className="min-h-8 cursor-pointer py-1 text-sm font-medium text-gray-300">
            Developer diagnostics
          </summary>
          <div className="mt-3 space-y-3">
            {shipments.flatMap((shipment) =>
              (Array.isArray(shipment.attempts) ? shipment.attempts : []).map((attempt, index) => (
                <div
                  key={`${shipment._id}-${attempt.operation}-${index}`}
                  className="rounded-lg border border-white/5 p-3 text-xs text-gray-400"
                >
                  <p className="text-gray-200">
                    {formatStatusLabel(shipment.providerId)} ·{" "}
                    {formatStatusLabel(attempt.operation)} ·{" "}
                    {formatStatusLabel(attempt.status)}
                  </p>
                  {attempt.errorCode && (
                    <p className="mt-1 font-mono text-amber-200">
                      {attempt.errorCode}
                    </p>
                  )}
                  {attempt.providerDiagnostic && (
                    <details className="mt-2">
                      <summary className="min-h-8 cursor-pointer py-1">
                        Sanitized provider response · HTTP{" "}
                        {attempt.providerDiagnostic.httpStatus ?? "unavailable"}
                      </summary>
                      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words">
                        {JSON.stringify(
                          attempt.providerDiagnostic.response,
                          null,
                          2
                        )}
                      </pre>
                    </details>
                  )}
                </div>
              ))
            )}
          </div>
        </details>
      )}
    </section>
  );
}

function getShipmentStateLabel(shipments: AdminShipment[]) {
  if (shipments.some((shipment) => shipment.bookingState === "booking_unknown")) {
    return "Shipment confirmation required";
  }
  if (
    shipments.some((shipment) => shipment.bookingState === "cancellation_unknown")
  ) {
    return "Cancellation confirmation required";
  }
  if (shipments.some((shipment) => shipment.bookingState === "cancelled")) {
    return shipments.some((shipment) => shipment.bookingState !== "cancelled")
      ? "Partially fulfilled"
      : "Shipment cancelled";
  }
  const trackingStatus = shipments.find(
    (shipment) => shipment.bookingState === "booked"
  )?.tracking?.status;
  if (trackingStatus && trackingStatus !== "unknown") {
    return formatStatusLabel(trackingStatus);
  }
  if (shipments.some((shipment) => shipment.bookingState === "booked")) {
    return "Booked · awaiting tracking";
  }
  if (shipments.some((shipment) => shipment.bookingState === "booking_failed")) {
    return "Booking failed";
  }
  return null;
}

function AdminOrderDetailsPage({
  orderId,
  onBack,
  onUpdateStatus,
  updating,
}: AdminOrderDetailsPageProps) {
  const { order, loading, error, refetch } = useAdminOrder(orderId);
  const location = useLocation();
  const navigate = useNavigate();
  const routeParams = new URLSearchParams(location.search);
  const shipmentHash = /^#shipment-card-(.+)$/.exec(location.hash)?.[1] ?? null;
  const requestedShipmentId = routeParams.get("shipment") ?? shipmentHash;
  const initialTab = routeParams.get("tab");
  const activeTab: OrderTab =
    isOrderTab(initialTab)
      ? initialTab
      : requestedShipmentId
        ? "shipping"
        : "overview";
  const [actionError, setActionError] = useState("");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingShipmentFocus = useRef<string | null>(requestedShipmentId);
  const shipmentsQuery = useQuery({
    queryKey: ["admin-order-shipments", orderId],
    queryFn: async () => (await getOrderShipments(orderId)).data,
    enabled: Boolean(order),
  });
  const readinessQuery = useQuery({
    queryKey: ["admin-shipment-readiness", orderId],
    queryFn: async () => (await getShipmentReadinessPreview(orderId)).data,
    enabled: Boolean(order),
  });
  const courierCapabilitiesQuery = useQuery({
    queryKey: ["admin-courier-capabilities"],
    queryFn: getCourierCapabilities,
    enabled: Boolean(order),
  });
  const shipments = shipmentsQuery.data ?? [];
  const navigateToTab = (tab: OrderTab) => {
    pendingShipmentFocus.current = null;
    const params = new URLSearchParams(location.search);
    params.delete("shipment");
    if (tab === "overview") params.delete("tab");
    else params.set("tab", tab);
    navigate(
      {
        pathname: location.pathname,
        search: params.toString() ? `?${params.toString()}` : "",
        hash: "",
      },
      { preventScrollReset: true }
    );
  };
  const navigateToShipment = (shipmentId: string) => {
    pendingShipmentFocus.current = shipmentId;
    const params = new URLSearchParams(location.search);
    params.set("tab", "shipping");
    params.set("shipment", shipmentId);
    navigate(
      {
        pathname: location.pathname,
        search: `?${params.toString()}`,
        hash: "",
      },
      { preventScrollReset: true }
    );
  };

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const hashTarget = /^#shipment-card-(.+)$/.exec(location.hash)?.[1] ?? null;
    const targetShipment = params.get("shipment") ?? hashTarget;
    const tabParam = params.get("tab");
    pendingShipmentFocus.current = targetShipment;

    if (tabParam !== null && !isOrderTab(tabParam)) {
      params.delete("tab");
      navigate(
        {
          pathname: location.pathname,
          search: params.toString() ? `?${params.toString()}` : "",
          hash: location.hash,
        },
        { replace: true, preventScrollReset: true }
      );
      return;
    }

    if (hashTarget) {
      params.set("tab", "shipping");
      params.set("shipment", hashTarget);
      navigate(
        {
          pathname: location.pathname,
          search: `?${params.toString()}`,
          hash: "",
        },
        { replace: true, preventScrollReset: true }
      );
    }
  }, [location.hash, location.pathname, location.search, navigate]);

  useEffect(() => {
    const shipmentId = pendingShipmentFocus.current;
    if (
      !shipmentId ||
      activeTab !== "shipping" ||
      shipmentsQuery.isLoading ||
      shipmentsQuery.isError ||
      !shipmentsQuery.data
    ) {
      return;
    }
    const timeout = window.setTimeout(() => {
      const target = document.getElementById(`shipment-card-${shipmentId}`);
      if (target) {
        target.scrollIntoView?.({ behavior: "smooth", block: "start" });
        pendingShipmentFocus.current = null;
        return;
      }

      pendingShipmentFocus.current = null;
      const params = new URLSearchParams(location.search);
      params.delete("shipment");
      navigate(
        {
          pathname: location.pathname,
          search: params.toString() ? `?${params.toString()}` : "",
          hash: "",
        },
        { replace: true, preventScrollReset: true }
      );
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [
    activeTab,
    location.pathname,
    location.search,
    navigate,
    shipmentsQuery.data,
    shipmentsQuery.isError,
    shipmentsQuery.isLoading,
  ]);
  const bookingUnknown = shipments.some(
    (shipment) => shipment.bookingState === "booking_unknown"
  );
  const cancellationUnknown = shipments.some(
    (shipment) => shipment.bookingState === "cancellation_unknown"
  );
  const canCreateShipment =
    order?.paymentStatus === "paid" &&
    order.paymentCaptureStatus === "captured" &&
    order.reservationRequired === true &&
    order.inventoryStatus === "deducted" &&
    order.fulfilmentStatus === "ready" &&
    ["confirmed", "processing"].includes(order.orderStatus) &&
    shipments.length === 0 &&
    readinessQuery.data?.bookingEnabled === true &&
    readinessQuery.data.payloadReady === true &&
    (courierCapabilitiesQuery.data?.data ?? []).some(
      (provider) =>
        provider.serviceability &&
        provider.rateEstimation &&
        provider.shipmentBooking
    );

  const primaryLabel = bookingUnknown
    ? "Resolve booking"
    : cancellationUnknown
      ? "Resolve cancellation"
      : order?.orderStatus === "pending"
        ? order.actionEligibility.confirmOrder.available
          ? "Confirm order"
          : "Review order"
        : canCreateShipment
          ? "Create shipment"
          : shipments.some((shipment) => shipment.bookingState === "booked")
            ? "View shipping"
            : "Review order";
  const primaryDisabled =
    !bookingUnknown &&
    !cancellationUnknown &&
    order?.orderStatus === "pending" &&
    order.actionEligibility.confirmOrder.available &&
    updating;

  const activatePrimary = async () => {
    if (!order) return;
    setActionError("");
    if (bookingUnknown || cancellationUnknown) {
      const shipment = shipments.find(
        (item) =>
          item.bookingState === "booking_unknown" ||
          item.bookingState === "cancellation_unknown"
      );
      if (shipment) navigateToShipment(shipment._id);
      else navigateToTab("shipping");
      return;
    }
    if (order.orderStatus === "pending") {
      if (!order.actionEligibility.confirmOrder.available) {
        navigateToTab("overview");
        return;
      }
      try {
        await onUpdateStatus(order._id, "confirmed");
      } catch (requestError: unknown) {
        setActionError(
          requestError instanceof Error
            ? requestError.message
            : "The order could not be confirmed."
        );
      }
      return;
    }
    navigateToTab("shipping");
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center rounded-2xl border border-white/10 bg-slate-900/50">
        <p role="status" className="text-sm text-gray-400">
          Loading order details...
        </p>
      </div>
    );
  }
  if (error || !order) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-red-500/20 bg-red-500/5 p-6 text-center">
        <h1 className="text-lg font-semibold text-white">
          Order details unavailable
        </h1>
        <p role="alert" className="mt-2 text-sm text-red-200">
          {error instanceof Error ? error.message : "The order could not be loaded."}
        </p>
        <div className="mt-5 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => void refetch()}
            className="min-h-10 rounded-lg border border-white/10 px-4 py-2 text-sm text-gray-200 hover:bg-white/5"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={onBack}
            className="min-h-10 rounded-lg bg-violet-600 px-4 py-2 text-sm text-white"
          >
            Back to orders
          </button>
        </div>
      </section>
    );
  }

  const shipmentState = getShipmentStateLabel(shipments);
  const statusToDisplay =
    shipmentState ??
    formatStatusLabel(order.fulfilmentStatus ?? "not_started");
  const isPending = order.orderStatus === "pending";
  const intervention = bookingUnknown
    ? {
        title: "Shipment confirmation required",
        message:
          "The courier did not confirm whether this booking succeeded. Reconcile the booking before retrying or creating another shipment.",
        action: "Review shipment",
      }
    : cancellationUnknown
      ? {
          title: "Cancellation confirmation required",
          message:
            "The courier has not confirmed the cancellation. Reconcile cancellation status before taking further shipment action.",
          action: "Review cancellation",
        }
      : isPending && !order.actionEligibility.confirmOrder.available
        ? {
            title: "Order needs review",
            message:
              order.actionEligibility.confirmOrder.reason ??
              "The order cannot be confirmed yet. Review the recorded payment and inventory status.",
            action: "Review order",
          }
        : isPending
          ? {
              title: "Order ready for confirmation",
              message:
                "The backend confirms this order can be confirmed. Shipment creation remains a separate, administrator-confirmed step.",
              action: "Confirm order",
            }
          : canCreateShipment
            ? {
                title: "Ready to create a shipment",
                message:
                  "Payment, inventory, order readiness, and courier capabilities are available. Review package details and confirm shipment creation in Shipping.",
                action: "Review and create shipment",
              }
            : shipments.some(
                  (shipment) => shipment.bookingState === "booking_failed"
                )
              ? {
                  title: "Shipment booking needs review",
                  message:
                    "Review the recorded courier response and available backend-approved retry or reconciliation actions.",
                  action: "Review shipment",
                }
              : null;

  const onTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = TABS[nextIndex];
    if (!nextTab) return;
    navigateToTab(nextTab.id);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <div className="mx-auto w-full max-w-[1800px] min-w-0 pb-8">
      <div className="sticky top-0 z-30 -mx-4 border-b border-white/10 bg-slate-950/95 px-4 pt-3 backdrop-blur-xl md:-mx-8 md:px-8">
        <header className="pb-3">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-gray-300 hover:bg-white/5 sm:text-sm"
              >
                <ArrowLeft size={15} />
                <span className="hidden sm:inline">Back to orders</span>
                <span className="sm:hidden">Back</span>
              </button>
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <h1 className="truncate text-base font-semibold text-white sm:text-xl">
                    Order {orderNumber(order._id)}
                  </h1>
                  <CopyTextButton value={order._id} label="order reference" />
                </div>
                <p className="mt-0.5 text-[11px] text-gray-500 sm:text-xs">
                  Placed {formatDate(order.createdAt, true)}
                </p>
              </div>
            </div>
            <div className="flex min-w-0 items-center gap-2">
              <div className="hidden min-w-0 flex-wrap gap-1.5 xl:flex">
                <OrderStatusBadge status={order.paymentStatus} />
                <OrderStatusBadge status={order.orderStatus} />
                <OrderStatusBadge status={statusToDisplay} />
              </div>
              <button
                type="button"
                disabled={primaryDisabled}
                onClick={() => void activatePrimary()}
                className="min-h-10 rounded-lg bg-violet-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40 sm:px-4 sm:text-sm"
              >
                {updating ? "Saving..." : primaryLabel}
              </button>
              <OrderActionsMenu
                order={order}
                updating={updating}
                onUpdateStatus={onUpdateStatus}
                onView={() => navigateToTab("overview")}
              />
            </div>
            <div className="flex w-full flex-wrap gap-1.5 xl:hidden">
              <OrderStatusBadge status={order.paymentStatus} />
              <OrderStatusBadge status={order.orderStatus} />
              <OrderStatusBadge status={statusToDisplay} />
            </div>
          </div>
        </header>
        <nav
          role="tablist"
          aria-label="Order sections"
          className="-mx-1 flex min-w-0 gap-1 overflow-x-auto px-1 pb-2 [scrollbar-width:thin]"
        >
          {TABS.map((tab, index) => (
            <button
              key={tab.id}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`order-tab-${tab.id}`}
              aria-controls="order-tab-panel"
              aria-selected={activeTab === tab.id}
              tabIndex={activeTab === tab.id ? 0 : -1}
              onKeyDown={(event) => onTabKeyDown(event, index)}
              onClick={() => navigateToTab(tab.id)}
              className={`min-h-10 shrink-0 rounded-lg px-3 py-2 text-xs transition sm:px-4 sm:text-sm ${
                activeTab === tab.id
                  ? "bg-violet-500/15 text-violet-200 ring-1 ring-violet-500/30"
                  : "text-gray-400 hover:bg-white/5 hover:text-gray-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="mt-5 min-w-0 space-y-5">
        {actionError && (
          <p
            role="alert"
            className="rounded-xl border border-red-500/20 bg-red-500/5 p-3 text-sm text-red-200"
          >
            {actionError}
          </p>
        )}
        {intervention && (
          <section
            aria-label="Next action"
            className={`flex flex-col justify-between gap-4 rounded-2xl border p-4 sm:flex-row sm:items-center sm:p-5 ${
              bookingUnknown || cancellationUnknown || (isPending && !order.actionEligibility.confirmOrder.available)
                ? "border-amber-500/25 bg-amber-500/[0.06]"
                : "border-violet-500/25 bg-violet-500/[0.06]"
            }`}
          >
            <div className="flex min-w-0 items-start gap-3">
              {bookingUnknown || cancellationUnknown || (isPending && !order.actionEligibility.confirmOrder.available) ? (
                <AlertTriangle size={19} className="mt-0.5 shrink-0 text-amber-300" />
              ) : (
                <PackageCheck size={19} className="mt-0.5 shrink-0 text-violet-300" />
              )}
              <div className="min-w-0">
                <h2 className="font-semibold text-white">{intervention.title}</h2>
                <p className="mt-1 max-w-4xl text-sm leading-5 text-gray-300">
                  {intervention.message}
                </p>
              </div>
            </div>
            {intervention.action === "Confirm order" ? (
              <p className="shrink-0 text-sm font-medium text-violet-200">
                Available action: Confirm order
              </p>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const shipment = shipments.find(
                    (item) =>
                      item.bookingState === "booking_unknown" ||
                      item.bookingState === "cancellation_unknown"
                  );
                  if (
                    shipment &&
                    (bookingUnknown || cancellationUnknown)
                  ) {
                    navigateToShipment(shipment._id);
                    return;
                  }
                  navigateToTab(
                    bookingUnknown || cancellationUnknown || canCreateShipment
                      ? "shipping"
                      : "overview"
                  );
                }}
                className="min-h-10 shrink-0 rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-gray-100 hover:bg-white/5"
              >
                {intervention.action}
              </button>
            )}
          </section>
        )}

        <div
          id="order-tab-panel"
          role="tabpanel"
          aria-labelledby={`order-tab-${activeTab}`}
          tabIndex={0}
          className="min-w-0 outline-none"
        >
          {activeTab === "overview" && (
            <OverviewTab
              order={order}
              shipments={shipments}
              shipmentsLoading={shipmentsQuery.isLoading}
              shipmentsError={shipmentsQuery.isError}
            />
          )}
          {activeTab === "shipping" && (
            <ShipmentOperations
              key={order._id}
              order={order}
              showReturns={false}
              onReviewShipment={navigateToShipment}
            />
          )}
          {activeTab === "payments" && (
            <div className="space-y-5">
              <section className={cardClass}>
                <div className="mb-4 flex items-center gap-2">
                  <CreditCard size={17} className="text-violet-300" />
                  <h2 className={headingClass}>Payment</h2>
                </div>
                <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className={smallLabelClass}>Payment method</dt>
                    <dd className="mt-1 text-sm text-gray-200">
                      {formatStatusLabel(order.paymentMethod)}
                    </dd>
                  </div>
                  <div>
                    <dt className={smallLabelClass}>Payment status</dt>
                    <dd className="mt-1 text-sm text-gray-200">
                      {formatStatusLabel(order.paymentStatus)}
                    </dd>
                  </div>
                  <div>
                    <dt className={smallLabelClass}>Capture status</dt>
                    <dd className="mt-1 text-sm text-gray-200">
                      {formatStatusLabel(order.paymentCaptureStatus ?? "unknown")}
                    </dd>
                  </div>
                  <div>
                    <dt className={smallLabelClass}>Captured at</dt>
                    <dd className="mt-1 text-sm text-gray-200">
                      {order.paymentCapturedAt
                        ? formatDate(order.paymentCapturedAt, true)
                        : "Not recorded"}
                    </dd>
                  </div>
                </dl>
              </section>
              <RefundManagement key={order._id} orderId={order._id} />
            </div>
          )}
          {activeTab === "returns" && (
            <ReturnReadinessPanel
              orderId={order._id}
              orderItems={order.items}
              shipments={shipments}
              isLoading={shipmentsQuery.isLoading}
              error={shipmentsQuery.isError}
            />
          )}
          {activeTab === "activity" && (
            <ActivityTab
              order={order}
              shipments={shipments}
              shipmentsLoading={shipmentsQuery.isLoading}
              shipmentsError={shipmentsQuery.isError}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function AdminOrderDetailsPageWithBoundary(
  props: AdminOrderDetailsPageProps
) {
  const location = useLocation();
  const tabParam = new URLSearchParams(location.search).get("tab");
  const currentTab: OrderTab =
    isOrderTab(tabParam) ? tabParam : "overview";
  return (
    <OrderDetailsErrorBoundary
      onBack={props.onBack}
      currentRoute={`${location.pathname}${location.search}${location.hash}`}
      currentTab={currentTab}
    >
      <AdminOrderDetailsPage {...props} />
    </OrderDetailsErrorBoundary>
  );
}

export default AdminOrderDetailsPageWithBoundary;
