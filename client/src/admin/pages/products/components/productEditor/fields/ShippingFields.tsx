import type { ChangeEvent } from "react";
import { Box, Mail } from "lucide-react";
import type { AdminProduct } from "../types";
import { PACKING_CLASSES } from "../../../../../../shared/packingClasses";

interface ShippingFieldsProps {
  form: Partial<AdminProduct>;
  onChange: (
    event: ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ) => void;
}

function ShippingFields({
  form,
  onChange,
}: ShippingFieldsProps) {
  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-white">
          Shipping and dimensions
        </h3>

        <p className="mt-1 text-xs text-gray-400">
          Measure one complete sellable unit without the outer shipping
          carton. Enter weight in grams and dimensions in centimetres; package
          overhead is added by the shipping planner.
        </p>
        <p className="mt-2 text-xs text-amber-200">
          Saving measurements does not verify them. Use the verification
          review below before shipping is enabled for this product.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Weight */}
        <div>
          <label className="mb-2 block text-sm font-medium text-gray-300">
            Weight (g)
          </label>

          <input
            type="number"
            name="weightInGrams"
            min="1"
            step="1"
            value={form.weightInGrams || ""}
            onChange={(event) =>
              onChange({
                target: {
                  name: "weightInGrams",
                  value: event.target.value,
                  type: "number",
                },
              } as ChangeEvent<HTMLInputElement>)
            }
            placeholder="0"
            className="product-input"
          />
        </div>

        {/* Length */}
        <div>
          <label className="mb-2 block text-sm font-medium text-gray-300">
            Length (cm)
          </label>

          <input
            type="number"
            name="length"
            min="0"
            value={form.length ?? ""}
            onChange={onChange}
            placeholder="0"
            className="product-input"
          />
        </div>

        {/* Width */}
        <div>
          <label className="mb-2 block text-sm font-medium text-gray-300">
            Width (cm)
          </label>

          <input
            type="number"
            name="width"
            min="0"
            value={form.width ?? ""}
            onChange={onChange}
            placeholder="0"
            className="product-input"
          />
        </div>

        {/* Height */}
        <div>
          <label className="mb-2 block text-sm font-medium text-gray-300">
            Height (cm)
          </label>

          <input
            type="number"
            name="height"
            min="0"
            value={form.height ?? ""}
            onChange={onChange}
            placeholder="0"
            className="product-input"
          />
        </div>

      </div>

      <label className="block max-w-sm text-sm font-medium text-gray-300">
        Packaging class
        <select
          name="shippingClass"
          value={form.shippingClass ?? "light"}
          onChange={onChange}
          className="product-input mt-2"
        >
          {PACKING_CLASSES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-gray-300">
          Packaging type
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            {
              value: "envelope",
              title: "Packaging Polybag",
              description: "Flexible polybags for compatible products.",
              Icon: Mail,
            },
            {
              value: "carton",
              title: "Corrugated Box",
              description: "Rigid corrugated boxes for products needing structure or protection.",
              Icon: Box,
            },
          ].map(({ value, title, description, Icon }) => (
            <label
              key={value}
              className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition ${
                form.packagingType === value
                  ? "border-violet-400 bg-violet-500/10"
                  : "border-white/10 bg-white/[0.02] hover:border-white/20"
              }`}
            >
              <input
                type="radio"
                name="packagingType"
                value={value}
                checked={form.packagingType === value}
                onChange={onChange}
                className="sr-only"
              />
              <Icon
                aria-hidden="true"
                className={
                  form.packagingType === value
                    ? "mt-0.5 shrink-0 text-violet-300"
                    : "mt-0.5 shrink-0 text-gray-400"
                }
                size={20}
              />
              <span>
                <span className="block text-sm font-medium text-white">
                  {title}
                </span>
                <span className="mt-1 block text-xs text-gray-400">
                  {description}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={
            form.packingPolicy?.requiresSeparatePackaging === true ||
            form.packingPolicy?.consolidationMode === "separate"
          }
          onChange={(event) =>
            onChange({
              target: {
                name: "requiresSeparatePackaging",
                value: event.target.checked ? "true" : "false",
                type: "checkbox",
                checked: event.target.checked,
              },
            } as ChangeEvent<HTMLInputElement>)
          }
          className="mt-0.5 h-4 w-4 accent-violet-600"
        />
        <span className="text-sm text-gray-300">
          Pack each product unit separately
        </span>
      </label>

      <p className="text-xs text-slate-400">
        Measurement verification:{" "}
        <span className="font-medium text-amber-200">
          {form.shippingMeasurementVerification?.status === "verified"
            ? "Verified"
            : "Not verified"}
        </span>
      </p>
    </section>
  );
}

export default ShippingFields;