import { FiAlertTriangle } from "react-icons/fi";

import type { AdminCustomer } from "../../../api/adminCustomerApi";

interface CustomerStatusConfirmDialogProps {
  customer: AdminCustomer | null;
  isPending: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

function CustomerStatusConfirmDialog({
  customer,
  isPending,
  error,
  onCancel,
  onConfirm,
}: CustomerStatusConfirmDialogProps) {
  if (!customer) {
    return null;
  }

  const willBlock = !customer.isBlocked;
  const action = willBlock ? "Block" : "Unblock";

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isPending) {
          onCancel();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !isPending) {
          onCancel();
        }
      }}
    >
      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="customer-status-dialog-title"
        aria-describedby="customer-status-dialog-description"
        className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-950 p-6 shadow-2xl"
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/10 text-amber-300">
          <FiAlertTriangle size={20} aria-hidden="true" />
        </div>
        <h2
          id="customer-status-dialog-title"
          className="mt-4 text-lg font-semibold text-white"
        >
          {action} {customer.fullName}?
        </h2>
        <p
          id="customer-status-dialog-description"
          className="mt-2 text-sm leading-6 text-gray-400"
        >
          {willBlock
            ? "They will no longer be able to access protected customer features. Their profile and order history will be retained."
            : "They will be able to sign in and use protected customer features again."}
        </p>
        {error && (
          <p role="alert" className="mt-3 text-sm text-rose-300">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            className="rounded-xl border border-white/10 px-4 py-2.5 text-sm text-gray-300 transition hover:bg-white/5 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            className={`rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition disabled:cursor-wait disabled:opacity-50 ${
              willBlock
                ? "bg-rose-600 hover:bg-rose-500"
                : "bg-emerald-600 hover:bg-emerald-500"
            }`}
          >
            {isPending ? "Saving..." : `${action} customer`}
          </button>
        </div>
      </section>
    </div>
  );
}

export default CustomerStatusConfirmDialog;
