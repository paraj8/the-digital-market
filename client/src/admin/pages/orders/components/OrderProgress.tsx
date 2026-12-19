import type { AdminOrderStatus } from "../../../api/adminOrderApi";
import {
  getFulfilmentNotice,
  getOrderProgress,
  ORDER_PROGRESS_STAGES,
} from "../orderWorkflow";

function OrderProgress({
  orderStatus,
  fulfilmentStatus,
}: {
  orderStatus: AdminOrderStatus;
  fulfilmentStatus?: string;
}) {
  const progress = getOrderProgress(orderStatus);
  const notice = getFulfilmentNotice(fulfilmentStatus);

  if (progress.cancelled) {
    return (
      <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-4">
        <p className="font-medium text-red-300">Cancelled</p>
        <p className="mt-1 text-xs text-gray-400">
          This is a terminal order state. Cancelled orders cannot be reopened.
        </p>
      </div>
    );
  }

  return (
    <div>
      <ol
        aria-label="Order progress"
        className="grid grid-cols-2 gap-2 sm:grid-cols-5"
      >
        {ORDER_PROGRESS_STAGES.map((stage, index) => {
          const isCurrent = index === progress.currentIndex;
          const isComplete = index < progress.currentIndex;
          return (
            <li
              key={stage}
              aria-current={isCurrent ? "step" : undefined}
              className={`rounded-lg border px-3 py-2 text-xs capitalize ${
                isCurrent
                  ? "border-violet-500/40 bg-violet-500/10 text-violet-200"
                  : isComplete
                    ? "border-green-500/20 bg-green-500/5 text-green-300"
                    : "border-white/10 text-gray-500"
              }`}
            >
              {stage}
            </li>
          );
        })}
      </ol>
      {notice && (
        <p className="mt-3 text-xs text-amber-200">
          Fulfilment: {notice}
        </p>
      )}
    </div>
  );
}

export default OrderProgress;
