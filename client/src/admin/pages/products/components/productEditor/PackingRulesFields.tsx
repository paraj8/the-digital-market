import type { AdminPackingPolicy } from "./types";
import defaultPackingPolicy from "./packingPolicyDefaults";

interface PackingRulesFieldsProps {
  policy?: AdminPackingPolicy | null;
  onChange: (policy: AdminPackingPolicy) => void;
  compact?: boolean;
}

function PackingRulesFields({
  policy,
  onChange,
  compact = false,
}: PackingRulesFieldsProps) {
  const value = { ...defaultPackingPolicy, ...policy };
  const update = (updates: Partial<AdminPackingPolicy>) =>
    onChange({
      ...value,
      ...updates,
      verifyPackingRules: false,
    });

  return (
    <div
      className={`space-y-3 rounded-lg border border-white/10 bg-slate-950/30 p-3 ${
        compact ? "" : "sm:p-4"
      }`}
      data-testid="packing-rules"
    >
      <div>
        <h4 className="text-sm font-medium text-white">Packing rules</h4>
        <p className="mt-1 text-xs text-gray-400">
          Ordinary eligible products combine by warehouse. Use separate or
          compatibility rules only for special handling.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-gray-400">
          Consolidation
          <select
            aria-label="Packing consolidation"
            value={value.consolidationMode}
            onChange={(event) =>
              update({
                consolidationMode: event.target.value as
                  | "combine"
                  | "separate"
                  | "compatible_class",
                compatibilityClass:
                  event.target.value === "separate"
                    ? null
                    : value.compatibilityClass,
                measurementBasisConfirmed:
                  event.target.value === "separate"
                    ? false
                    : value.measurementBasisConfirmed,
              })
            }
            className="product-input mt-1"
          >
            <option value="combine">Combine with eligible products</option>
            <option value="separate">Ship as separate package</option>
            <option value="compatible_class">
              Consolidate with compatible class
            </option>
          </select>
        </label>

        <label className="text-xs text-gray-400">
          Permitted rotation
          <select
            aria-label="Permitted rotation"
            value={value.rotationPolicy}
            onChange={(event) =>
              update({
                rotationPolicy: event.target.value as AdminPackingPolicy["rotationPolicy"],
              })
            }
            className="product-input mt-1"
          >
            <option value="fixed">Keep fixed orientation</option>
            <option value="base">Rotate across the base only</option>
            <option value="any_orthogonal">
              Allow any 90-degree orientation
            </option>
          </select>
        </label>

        {value.consolidationMode === "compatible_class" && (
          <label className="text-xs text-gray-400 sm:col-span-2">
            Compatibility class
            <input
              aria-label="Compatibility class"
              type="text"
              maxLength={64}
              value={value.compatibilityClass ?? ""}
              onChange={(event) =>
                update({ compatibilityClass: event.target.value })
              }
              placeholder="For example: flexible-flat-packs"
              className="product-input mt-1"
            />
          </label>
        )}

        <label className="flex items-center gap-2 text-sm text-gray-300 sm:col-span-2">
          <input
            type="checkbox"
            checked={value.stackingAllowed}
            onChange={(event) =>
              update({
                stackingAllowed: event.target.checked,
                maxStackLoadGrams: event.target.checked
                  ? value.maxStackLoadGrams
                  : 0,
              })
            }
            className="h-4 w-4 accent-violet-600"
          />
          This sellable unit is verified to support items stacked on it
        </label>

        {value.stackingAllowed && (
          <label className="text-xs text-gray-400 sm:col-span-2">
            Maximum supported stack load (g)
            <input
              aria-label="Maximum supported stack load (g)"
              type="number"
              min="1"
              step="1"
              value={value.maxStackLoadGrams ?? ""}
              onChange={(event) =>
                update({
                  maxStackLoadGrams:
                    event.target.value === ""
                      ? 0
                      : Number(event.target.value),
                })
              }
              className="product-input mt-1"
            />
          </label>
        )}
      </div>

      {value.consolidationMode === "compatible_class" && (
        <label className="flex items-start gap-2 text-xs text-gray-300">
          <input
            type="checkbox"
            checked={value.measurementBasisConfirmed === true}
            onChange={(event) =>
              update({
                measurementBasisConfirmed: event.target.checked,
              })
            }
            className="mt-0.5 h-4 w-4 accent-violet-600"
          />
          These measurements describe one complete sellable unit and exclude
          the outer courier package.
        </label>
      )}

      <label className="flex items-start gap-2 text-xs text-gray-300">
        <input
          type="checkbox"
          checked={value.verifyPackingRules === true}
          onChange={(event) =>
            onChange({
              ...value,
              verifyPackingRules: event.target.checked,
            })
          }
          className="mt-0.5 h-4 w-4 accent-violet-600"
        />
        I have physically verified these packing rules and measurements.
      </label>

      {value.verification?.status === "verified" && (
        <p className="text-xs text-emerald-300">
          Previously verified rules remain eligible only while their
          measurement and policy fingerprint is unchanged.
        </p>
      )}
    </div>
  );
}

export default PackingRulesFields;
