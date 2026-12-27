import type { ChangeEvent } from "react";
import type { AdminProduct } from "../types";
import SearchableCategorySelect from "../SearchableCategorySelect";

interface BasicInfoFieldsProps {
  form: Partial<AdminProduct>;
  sku?: string;

  onChange: (
    event: ChangeEvent<
      HTMLInputElement |
        HTMLTextAreaElement |
        HTMLSelectElement
    >
  ) => void;

  categories?: {
    _id: string;
    name: string;
  }[];
}

function BasicInfoFields({
  form,
  sku,
  onChange,
  categories = [],
}: BasicInfoFieldsProps) {
  const selectedCategory =
    typeof form.category === "object" && form.category !== null
      ? form.category
      : null;
  return (
    <section className="space-y-4">
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        {/* Product Title */}
        <div className="min-w-0 sm:col-span-2">
          <label className="mb-2 block text-sm font-medium text-gray-300">
            Product Title
          </label>

          <input
            type="text"
            name="title"
            value={form.title ?? ""}
            onChange={onChange}
            placeholder="Enter product title"
            className="
              w-full rounded-xl
              border border-white/10
              bg-white/5 px-4 py-3
              text-sm text-white
              outline-none transition
              placeholder:text-gray-500
              focus:border-violet-500
            "
          />
        </div>

        {/* Category */}
        <div className="min-w-0">
          <label className="mb-2 block text-sm font-medium text-gray-300">
            Category
          </label>

          <SearchableCategorySelect
            categories={categories}
            value={
              selectedCategory?._id ??
              (typeof form.category === "string"
                ? form.category
                : "")
            }
            selectedName={selectedCategory?.name}
            onChange={(categoryId) =>
              onChange({
                target: {
                  name: "category",
                  value: categoryId,
                  type: "select-one",
                },
              } as ChangeEvent<HTMLSelectElement>)
            }
          />
        </div>

        {/* Brand */}
        <div className="min-w-0">
          <label className="mb-2 block text-sm font-medium text-gray-300">
            Brand
          </label>

          <input
            type="text"
            name="brand"
            value={form.brand ?? ""}
            onChange={onChange}
            placeholder="Enter brand"
            className="
              w-full rounded-xl
              border border-white/10
              bg-white/5 px-4 py-3
              text-sm text-white
              outline-none transition
              placeholder:text-gray-500
              focus:border-violet-500
            "
          />
        </div>

        {sku && (
          <div className="min-w-0 sm:col-span-2">
            <div className="inline-flex max-w-full items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
              <span className="text-xs font-medium text-gray-500">SKU</span>
              <span className="min-w-0 break-all text-sm text-gray-200">{sku}</span>
            </div>
          </div>
        )}

        {/* Short Description */}
        <div className="min-w-0 sm:col-span-2">
          <label className="mb-2 block text-sm font-medium text-gray-300">
            Short Description
          </label>

          <textarea
            name="shortDescription"
            value={form.shortDescription ?? ""}
            onChange={onChange}
            rows={3}
            placeholder="Short product description"
            className="
              w-full resize-none rounded-xl
              border border-white/10
              bg-white/5 px-4 py-3
              text-sm text-white
              outline-none transition
              placeholder:text-gray-500
              focus:border-violet-500
            "
          />
        </div>

        {/* Description */}
        <div className="min-w-0 sm:col-span-2">
          <label className="mb-2 block text-sm font-medium text-gray-300">
            Description
          </label>

          <textarea
            name="description"
            value={form.description ?? ""}
            onChange={onChange}
            rows={6}
            placeholder="Enter full product description"
            className="
              w-full resize-none rounded-xl
              border border-white/10
              bg-white/5 px-4 py-3
              text-sm text-white
              outline-none transition
              placeholder:text-gray-500
            "
          />
        </div>
      </div>
    </section>
  );
}

export default BasicInfoFields;

