interface ProductFormActionsProps {
  onClose: () => void;
  isSubmitting: boolean;
  mode: "create" | "edit";
}

function ProductFormActions({
  onClose,
  isSubmitting,
  mode,
}: ProductFormActionsProps) {
  return (
    <div className="flex w-full min-w-0 shrink-0 items-center justify-end gap-3 border-t border-white/10 bg-slate-950/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:px-5">
      <button
        type="button"
        onClick={onClose}
        disabled={isSubmitting}
        className="
          shrink-0
          rounded-xl
          border border-white/10
          bg-white/5
          px-4 py-2.5
          sm:px-5
          text-sm font-medium
          text-gray-300
          transition
          hover:bg-white/10
          hover:text-white
          disabled:cursor-not-allowed
          disabled:opacity-50
        "
      >
        Cancel
      </button>

      <button
        type="submit"
        disabled={isSubmitting}
        className="
          inline-flex
          min-w-0
          flex-1
          items-center
          justify-center
          rounded-xl
          bg-violet-600
          px-4 py-2.5
          sm:min-w-[140px]
          sm:flex-none
          sm:px-5
          text-sm font-semibold
          text-white
          transition
          hover:bg-violet-500
          disabled:cursor-not-allowed
          disabled:opacity-50
        "
      >
        {isSubmitting
          ? mode === "create"
            ? "Creating..."
            : "Updating..."
          : mode === "create"
            ? "Create Product"
            : "Update Product"}
      </button>
    </div>
  );
}

export default ProductFormActions;