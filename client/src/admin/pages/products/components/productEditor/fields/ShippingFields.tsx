import type { ChangeEvent } from "react";
import { Box, Mail } from "lucide-react";
import type { AdminProduct } from "../types";
import { PACKING_CLASSES } from "../../../../../../shared/packingClasses";
import FieldInfo from "../FieldInfo";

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
      {Number(form.weight) > 0 && !form.weightUnit && (
        <p role="alert" className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          Legacy weight unit metadata is missing. Enter the verified weight in
          grams and complete the existing measurement verification workflow.
        </p>
      )}
      <div className="grid min-w-0 grid-cols-2 gap-4 lg:grid-cols-4">
        {/* Weight */}
        <div>
          <div className="mb-2 flex items-center gap-1">
          <label
            htmlFor="product-weight"
            className="text-sm font-medium text-gray-300"
          >
            Weight (g)
          </label>
          <FieldInfo content="Measure one complete sellable unit without the outer shipping carton. Package overhead is added later." />
          </div>

          <input
            id="product-weight"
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

      <div className="block max-w-sm text-sm font-medium text-gray-300">
        <div className="flex items-center gap-1">
          <label htmlFor="product-shipping-class">Packaging class</label>
          <FieldInfo content="Choose the product's general handling class. Central packaging profiles define the physical specifications." />
        </div>
        <select
          id="product-shipping-class"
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
      </div>

      <fieldset className="space-y-2">
        <legend className="flex items-center gap-1 text-sm font-medium text-gray-300">
          Packaging type
          <FieldInfo content="Choose the normal outer packaging type used for automatic package selection." />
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
          ].map(({ value, title, Icon }) => (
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
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex cursor-pointer items-start gap-3">
        <input
          id="pack-each-unit"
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
        <div className="flex items-center gap-1">
          <label htmlFor="pack-each-unit" className="text-sm text-gray-300">
            Pack each product unit separately
          </label>
          <FieldInfo content="Use this when each sellable unit must be packed independently instead of combining with other units." />
        </div>
      </div>

      <p className="flex items-center gap-1 text-xs text-slate-400">
        Measurement verification
        <FieldInfo content="Saving measurements does not verify them. Complete the existing verification workflow before shipping is enabled." />
        :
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