import type { AdminPackingPolicy } from "./types";
import defaultPackingPolicy from "./packingPolicyDefaults";

interface PackingRulesFieldsProps {
  policy?: AdminPackingPolicy | null;
  onChange: (policy: AdminPackingPolicy) => void;
  compact?: boolean;
  error?: string;
}

function PackingRulesFields({
  policy,
  onChange,
  compact = false,
  error,
}: PackingRulesFieldsProps) {
  const value = { ...defaultPackingPolicy, ...policy };
  const update = (updates: Partial<AdminPackingPolicy>) =>
    onChange({
      ...value,
      ...updates,
      verifyPackingRules: false,
    });

  const legacyCompatibilityClass =
    value.consolidationMode === "compatible_class" &&
    value.compatibilityClass
      ? value.compatibilityClass
      : null;

  return (
    <div
      className={`space-y-3 rounded-lg border bg-slate-950/30 p-3 ${
        error ? "border-red-500/40" : "border-white/10"
      } ${
        compact ? "" : "sm:p-4"
      }`}
      data-testid="packing-rules"
    >
      <div className="grid gap-3 sm:grid-cols-2">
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
              value={value.maxStackLoadGrams || ""}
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

      {legacyCompatibilityClass && (
        <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 p-3">
          <p className="text-xs leading-5 text-amber-100">
            Legacy compatibility rule detected:{" "}
            <strong>{legacyCompatibilityClass}</strong>. This rule is not part
            of the normal automatic packaging workflow.
          </p>
          <button
            type="button"
            onClick={() => {
              if (
                !window.confirm(
                  "Review and convert this legacy compatibility rule to automatic consolidation? This changes packing eligibility and invalidates prior packing-rule verification."
                )
              ) {
                return;
              }
              update({
                consolidationMode: "combine",
                combineWithOthers: true,
                requiresSeparatePackaging: false,
                compatibilityClass: null,
                measurementBasisConfirmed: false,
              });
            }}
            className="mt-2 min-h-9 rounded-lg border border-amber-300/30 px-3 text-xs font-medium text-amber-100 hover:bg-amber-500/10"
          >
            Review and convert legacy rule
          </button>
        </div>
      )}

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
      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}

export default PackingRulesFields;
