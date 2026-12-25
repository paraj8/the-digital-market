import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Copy,
  PackageCheck,
  Truck,
  XCircle,
} from "lucide-react";

import type { OrderStatus } from "../../../../features/orders/types/order";
import type { OrderSummary } from "../../../../features/orders/api/orderApi";
import { formatOrderReference } from "../../../../../shared/orderReference";

interface OrderCardProps {
  order: OrderSummary;
}

const statusPresentation: Record<
  OrderStatus,
  { label: string; icon: typeof Clock3; className: string }
> = {
  pending: {
    label: "Order placed",
    icon: Clock3,
    className: "text-amber-400",
  },
  confirmed: {
    label: "Confirmed",
    icon: CheckCircle2,
    className: "text-blue-400",
  },
  processing: {
    label: "Preparing your order",
    icon: PackageCheck,
    className: "text-violet-400",
  },
  shipped: {
    label: "On the way",
    icon: Truck,
    className: "text-cyan-400",
  },
  delivered: {
    label: "Delivered",
    icon: CheckCircle2,
    className: "text-emerald-400",
  },
  cancelled: {
    label: "Cancelled",
    icon: XCircle,
    className: "text-red-400",
  },
};

const paymentPresentation = {
  pending: { label: "Payment pending", className: "text-amber-400" },
  paid: { label: "Paid", className: "text-emerald-400" },
  failed: { label: "Payment failed", className: "text-red-400" },
  refunded: { label: "Refunded", className: "text-violet-400" },
} as const;

const formatCurrency = (value: number) =>
  `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function OrderCard({ order }: OrderCardProps) {
  const [copied, setCopied] = useState(false);
  const reference = formatOrderReference(order._id);
  const status = statusPresentation[order.orderStatus];
  const StatusIcon = status.icon;
  const payment = paymentPresentation[order.paymentStatus];
  const itemCount = order.items.reduce((total, item) => total + item.quantity, 0);
  const displayedItems = order.items.slice(0, 3);
  const extraProductCount = Math.max(0, order.items.length - displayedItems.length);
  const primaryItem = order.items.length === 1 ? order.items[0] : null;
  const variant = primaryItem?.attributes
    ? Object.entries(primaryItem.attributes)
        .filter(([, value]) => value)
        .map(([name, value]) => `${name}: ${value}`)
        .join(" · ")
    : "";

  const copyReference = async () => {
    try {
      await navigator.clipboard.writeText(reference);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (error) {
      console.error("Unable to copy the order reference.", error);
    }
  };

  return (
    <article className="group relative min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#111827] transition-colors hover:border-white/15">
      <Link
        to={`/orders/${order._id}`}
        aria-label={`View ${reference}, ${status.label.toLowerCase()}`}
        className="absolute inset-0 z-0 rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400"
      />

      <div className="pointer-events-none relative z-[1] p-3.5 sm:p-4">
        <div className="flex min-w-0 items-center gap-2">
          <StatusIcon
            aria-hidden="true"
            className={`h-[18px] w-[18px] shrink-0 ${status.className}`}
            strokeWidth={2}
          />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-5 text-white">
              {status.label}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {new Date(order.createdAt).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </p>
          </div>
          <ChevronRight
            aria-hidden="true"
            className="h-5 w-5 shrink-0 text-slate-500 transition-transform group-hover:translate-x-0.5"
          />
        </div>

        <div className="mt-3">
          {primaryItem ? (
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#151B2B]">
                {primaryItem.image ? (
                  <img
                    src={primaryItem.image}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <PackageCheck aria-hidden="true" className="h-6 w-6 text-slate-500" />
                )}
              </div>
              <div className="min-w-0">
                <p className="line-clamp-2 text-sm font-medium leading-5 text-white">
                  {primaryItem.title}
                </p>
                {variant && (
                  <p className="mt-0.5 break-words text-xs text-slate-400">{variant}</p>
                )}
                <p className="mt-1 text-xs text-slate-400">
                  {itemCount} {itemCount === 1 ? "item" : "items"}
                </p>
              </div>
            </div>
          ) : (
            <div>
              <div
                className="flex items-center gap-1.5"
                aria-label={`${order.items.length} product images`}
              >
                {displayedItems.map((item, index) => (
                  <div
                    key={`${item.product}-${index}`}
                    className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#151B2B]"
                  >
                    {item.image ? (
                      <img src={item.image} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <PackageCheck aria-hidden="true" className="h-5 w-5 text-slate-500" />
                    )}
                    {index === displayedItems.length - 1 && extraProductCount > 0 && (
                      <span className="absolute inset-0 flex items-center justify-center bg-slate-950/65 text-sm font-semibold text-white">
                        +{extraProductCount}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {itemCount} {itemCount === 1 ? "item" : "items"} ·{" "}
                {order.items.length} products
              </p>
            </div>
          )}

          <div className="mt-2 flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              <span className="truncate font-mono text-xs font-medium text-violet-300">
                {reference}
              </span>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  void copyReference();
                }}
                onKeyDown={(event) => event.stopPropagation()}
                className="pointer-events-auto grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400"
                aria-label={`Copy order reference ${reference}`}
              >
                {copied ? (
                  <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Copy aria-hidden="true" className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="shrink-0 text-right text-base font-semibold tabular-nums text-white">
              {formatCurrency(order.totalAmount)}
            </p>
          </div>
        </div>

        <div className="mt-3 flex min-h-9 items-center justify-between gap-3 border-t border-white/10 pt-2.5">
          <span className={`text-xs font-medium ${payment.className}`}>
            {payment.label}
          </span>
          <span className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-violet-300">
            View order
            <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    </article>
  );
}

export default OrderCard;
