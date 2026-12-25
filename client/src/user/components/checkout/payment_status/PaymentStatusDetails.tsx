import { formatOrderReference } from "../../../../shared/orderReference";

interface PaymentStatusDetailsProps {
  orderId: string;
  amount?: number;
  paymentMethod?: string;
  status:
    | "pending"
    | "paid"
    | "failed"
    | "cancelled"
    | "expired"
    | null;
  reconciliationRequired?: boolean;
}

function PaymentStatusDetails({
  orderId,
  amount,
  paymentMethod,
}: PaymentStatusDetailsProps) {

  return (
    <div className="mt-6 w-full">
      {/* Details */}

      <div
        className="
          mt-6
          rounded-xl
          border
          border-white/10
          bg-white/[0.02]
          p-4
        "
      >
        {/* Order ID */}

        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-slate-400">
            Order
          </span>

          <span
            className="
              max-w-[65%]
              truncate
              text-right
              text-sm
              font-medium
              text-white
            "
            title={orderId}
          >
            {formatOrderReference(orderId)}
          </span>
        </div>

        {paymentMethod && (
          <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3">
            <span className="text-sm text-slate-400">Payment method</span>
            <span className="text-sm font-medium text-white">
              {paymentMethod}
            </span>
          </div>
        )}

        {/* Amount */}

        {amount !== undefined && (
          <div
            className="
              mt-3
              flex
              items-center
              justify-between
              border-t
              border-white/10
              pt-3
            "
          >
            <span className="text-sm text-slate-400">
              Amount
            </span>

            <span className="text-sm font-semibold text-white">
              ₹
              {amount.toLocaleString(
                "en-IN"
              )}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default PaymentStatusDetails;