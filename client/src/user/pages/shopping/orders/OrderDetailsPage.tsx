import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

import { useOrder } from "../../../features/orders/hooks/useOrder";
import { useMyReviews } from "../../../features/reviews/hooks/useMyReviews";
import ReviewDialog from "../../../features/reviews/components/ReviewDialog";
import ReviewOrderItemAction from "../../../features/reviews/components/ReviewOrderItemAction";
import { isProductReviewed } from "../../../features/reviews/utils/reviewUtils";
import type { ReviewTarget } from "../../../features/reviews/types/review";

import OrderItems from "./components/OrderItems";
import OrderStatusBadge from "./components/OrderStatusBadge";
import OrderSummary from "./components/OrderSummary";
import OrderShippingAddress from "./components/OrderShippingAddress";
import OrderPaymentDetails from "./components/OrderPaymentDetails";
import OrderTrackingTimeline from "./components/OrderTrackingTimeline";
import { formatOrderReference } from "../../../../shared/orderReference";

function OrderDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const { data: order, isLoading, isError } = useOrder(id);
  const { data: myReviews = [] } = useMyReviews();
  const [selectedReviewTarget, setSelectedReviewTarget] =
    useState<ReviewTarget | null>(null);

  if (isLoading) {
    return (
      <section className="mx-auto max-w-6xl px-3 py-5 sm:px-5 sm:py-8">
        <div className="h-7 w-48 animate-pulse rounded-lg bg-[#151B2B]" />
        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <div className="h-28 animate-pulse rounded-2xl bg-[#151B2B]" />
            <div className="h-64 animate-pulse rounded-2xl bg-[#151B2B]" />
          </div>
          <div className="h-56 animate-pulse rounded-2xl bg-[#151B2B]" />
        </div>
      </section>
    );
  }

  if (isError || !order) {
    return (
      <section className="mx-auto max-w-6xl px-3 py-5 sm:px-5 sm:py-8">
        <Link
          to="/orders"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg pr-3 text-sm text-slate-400 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400"
        >
          <ArrowLeft aria-hidden="true" size={17} />
          My Orders
        </Link>
        <div className="mt-4 rounded-2xl border border-red-500/20 bg-red-500/10 p-6 text-center">
          <h1 className="text-lg font-semibold text-white">Order not found</h1>
          <p className="mt-2 text-sm text-slate-400">
            We couldn’t find this order or you don’t have permission to view it.
          </p>
        </div>
      </section>
    );
  }

  const reference = formatOrderReference(order._id);
  const date = new Date(order.createdAt).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const totalQuantity = order.items.reduce(
    (quantity, item) => quantity + item.quantity,
    0,
  );

  return (
    <section className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-5 sm:py-7">
      <Link
        to="/orders"
        className="inline-flex min-h-11 items-center gap-2 rounded-lg pr-3 text-sm text-slate-400 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400"
      >
        <ArrowLeft aria-hidden="true" size={17} />
        My Orders
      </Link>

      <header className="mt-2 rounded-2xl border border-white/10 bg-[#111827] p-4 sm:p-5">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
                Order {reference}
              </h1>
              <OrderStatusBadge status={order.orderStatus} />
            </div>
            <p className="mt-1.5 text-sm text-slate-400">Placed {date}</p>
          </div>
          <p className="shrink-0 rounded-lg bg-white/5 px-3 py-2 text-xs text-slate-300 sm:hidden">
            {totalQuantity} {totalQuantity === 1 ? "item" : "items"}
          </p>
        </div>
      </header>

      <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-3 lg:items-start">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <OrderTrackingTimeline orderId={order._id} />

          <section className="min-w-0 rounded-2xl border border-white/10 bg-[#111827] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-white sm:text-lg">
                Ordered products
              </h2>
              <span className="text-xs text-slate-400">
                {totalQuantity} {totalQuantity === 1 ? "item" : "items"}
              </span>
            </div>
            <div className="mt-4">
              <OrderItems items={order.items} />
            </div>
            {order.paymentStatus === "paid" &&
              order.orderStatus === "delivered" && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-3">
                  {order.items.map((item, index) => (
                    <ReviewOrderItemAction
                      key={`${item.product}-${index}`}
                      productId={item.product}
                      orderId={order._id}
                      productTitle={item.title}
                      productImage={item.image}
                      paymentStatus={order.paymentStatus}
                      orderStatus={order.orderStatus}
                      hasReviewed={isProductReviewed(item.product, myReviews)}
                      onWriteReview={setSelectedReviewTarget}
                    />
                  ))}
                </div>
              )}
          </section>

          <OrderShippingAddress address={order.shippingAddress} />
        </div>

        <aside className="min-w-0 space-y-4">
          <OrderSummary order={order} />
          <OrderPaymentDetails order={order} />
          {order.notes && (
            <section className="rounded-2xl border border-white/10 bg-[#111827] p-4 sm:p-5">
              <h2 className="text-base font-semibold text-white">Order notes</h2>
              <p className="mt-2 break-words text-sm leading-6 text-slate-400">
                {order.notes}
              </p>
            </section>
          )}
        </aside>
      </div>

      <ReviewDialog
        target={selectedReviewTarget}
        onClose={() => setSelectedReviewTarget(null)}
        onSuccess={() => setSelectedReviewTarget(null)}
      />
    </section>
  );
}

export default OrderDetailsPage;
