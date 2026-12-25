import type { Order } from "../../../../features/orders/types/order";

interface OrderPaymentDetailsProps {
  order: Order;
}

function OrderPaymentDetails({
  order,
}: OrderPaymentDetailsProps) {
  const paymentStatusStyles = {
    pending:
      "bg-amber-500/10 text-amber-400 border-amber-500/20",

    paid:
      "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",

    failed:
      "bg-red-500/10 text-red-400 border-red-500/20",

    refunded:
      "bg-violet-500/10 text-violet-400 border-violet-500/20",
  };

  return (
    <section className="rounded-2xl border border-white/10 bg-[#111827] p-4 sm:p-5">
      <h2 className="text-base font-semibold text-white sm:text-lg">
        Payment
      </h2>

      <div className="mt-3 space-y-3">
        {/* Payment Method */}
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-slate-400">
            Payment Method
          </span>

          <span className="text-right text-sm font-medium text-white">
            {order.paymentMethod}
          </span>
        </div>

        {/* Payment Status */}
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-slate-400">
            Payment Status
          </span>

          <span
            className={`rounded-full border px-3 py-1 text-xs font-medium capitalize ${
              paymentStatusStyles[
                order.paymentStatus
              ]
            }`}
          >
            {order.paymentStatus}
          </span>
        </div>

      </div>
    </section>
  );
}

export default OrderPaymentDetails;