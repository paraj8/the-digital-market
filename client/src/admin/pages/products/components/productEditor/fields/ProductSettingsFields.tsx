import type { ChangeEvent } from "react";
import type { AdminProduct } from "../types";

interface ProductSettingsFieldsProps {
  form: Partial<AdminProduct>;
  section?: "all" | "general" | "tax";
  onChange: (
    event: ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ) => void;
}

function ProductSettingsFields({
  form,
  section = "all",
  onChange,
}: ProductSettingsFieldsProps) {
  const showGeneral = section === "all" || section === "general";
  const showTax = section === "all" || section === "tax";
  return (
    <section className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {showGeneral && (
          <>
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" name="isActive" checked={form.isActive ?? true} onChange={onChange} className="h-4 w-4 accent-violet-600" />
              <span className="text-sm text-gray-300">Active product</span>
            </label>
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" name="isFeatured" checked={form.isFeatured ?? false} onChange={onChange} className="h-4 w-4 accent-violet-600" />
              <span className="text-sm text-gray-300">Featured product</span>
            </label>
          </>
        )}
        {showTax && (
          <>
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" name="returnable" checked={form.returnable ?? false} onChange={onChange} className="h-4 w-4 accent-violet-600" />
              <span className="text-sm text-gray-300">Returnable</span>
            </label>
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" name="isDigital" checked={form.isDigital ?? false} onChange={onChange} className="h-4 w-4 accent-violet-600" />
              <span className="text-sm text-gray-300">Digital product</span>
            </label>
          </>
        )}
      </div>

      {/* Download URL */}
      {showTax && form.isDigital && (
        <div>
          <label className="mb-2 block text-sm font-medium text-gray-300">
            Download URL
          </label>

          <input
            type="url"
            name="downloadUrl"
            value={form.downloadUrl ?? ""}
            onChange={onChange}
            placeholder="https://..."
            className="product-input"
          />
        </div>
      )}
    </section>
  );
}

export default ProductSettingsFields;