import { isAxiosError } from "axios";
import { useState, type FormEvent } from "react";
const Package3DViewer = lazy(() =>
  import("../../../components/Package3DViewer")
);
import { useMutation } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import {
  previewShippingConsolidation,
  type ConsolidationPreviewInput,
  type ConsolidationPreviewItemInput,
  type ConsolidationPreviewProfileInput,
  type ShippingConsolidationPreview as ShippingConsolidationPreviewResult,
} from "../../../api/shippingReadinessApi";

type RotationPolicy = "fixed" | "base" | "any_orthogonal";

interface ItemDraft {
  name: string;
  sku: string;
  warehouseId: string;
  quantity: string;
  weightGrams: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  consolidationMode: "separate" | "compatible_class";
  compatibilityClass: string;
  rotationPolicy: RotationPolicy;
  stackingAllowed: boolean;
  maxStackLoadGrams: string;
  measurementConfirmed: boolean;
  packingRulesConfirmed: boolean;
}

interface ProfileDraft {
  code: string;
  name: string;
  type: "carton" | "courier_bag" | "other";
  warehouseIds: string;
  internalLength: string;
  internalWidth: string;
  internalHeight: string;
  externalLength: string;
  externalWidth: string;
  externalHeight: string;
  emptyPackagingWeightGrams: string;
  maxPayloadWeightGrams: string;
  compatiblePackingClasses: string;
  allowSingleItemPacking: boolean;
  rotationPolicy: RotationPolicy;
  stackingAllowed: boolean;
  active: boolean;
  verificationConfirmed: boolean;
  isDefault: boolean;
}

const emptyItem = (): ItemDraft => ({
  name: "",
  sku: "",
  warehouseId: "",
  quantity: "",
  weightGrams: "",
  lengthCm: "",
  widthCm: "",
  heightCm: "",
  consolidationMode: "separate",
  compatibilityClass: "",
  rotationPolicy: "fixed",
  stackingAllowed: false,
  maxStackLoadGrams: "",
  measurementConfirmed: false,
  packingRulesConfirmed: false,
});

const emptyProfile = (): ProfileDraft => ({
  code: "",
  name: "",
  type: "carton",
  warehouseIds: "",
  internalLength: "",
  internalWidth: "",
  internalHeight: "",
  externalLength: "",
  externalWidth: "",
  externalHeight: "",
  emptyPackagingWeightGrams: "",
  maxPayloadWeightGrams: "",
  compatiblePackingClasses: "",
  allowSingleItemPacking: true,
  rotationPolicy: "fixed",
  stackingAllowed: false,
  active: false,
  verificationConfirmed: false,
  isDefault: false,
});

const getErrorMessage = (error: unknown) =>
  isAxiosError<{ message?: string }>(error)
    ? error.response?.data?.message ?? "The consolidation preview failed."
    : error instanceof Error
      ? error.message
      : "The consolidation preview failed.";

const displayWeight = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value)
    ? `${new Intl.NumberFormat(undefined, {
        maximumFractionDigits: 4,
      }).format(value)} kg`
    : "Unavailable";

const displayDimensions = (
  item: { lengthCm?: number; widthCm?: number; heightCm?: number } | undefined
) =>
  item
    ? `${item.lengthCm ?? "—"} × ${item.widthCm ?? "—"} × ${item.heightCm ?? "—"} cm`
    : "Unavailable";

const inputNumber = (value: string) => Number(value);
const splitList = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const toPreviewInput = (
  items: ItemDraft[],
  profiles: ProfileDraft[]
): ConsolidationPreviewInput => ({
  items: items.map(
    (item, index): ConsolidationPreviewItemInput => ({
      name: item.name.trim() || `Synthetic item ${index + 1}`,
      sku: item.sku.trim() || `SYN-${index + 1}`,
      warehouseId: item.warehouseId.trim(),
      quantity: inputNumber(item.quantity),
      weightGrams: inputNumber(item.weightGrams),
      lengthCm: inputNumber(item.lengthCm),
      widthCm: inputNumber(item.widthCm),
      heightCm: inputNumber(item.heightCm),
      consolidationMode: item.consolidationMode,
      compatibilityClass: item.compatibilityClass.trim(),
      rotationPolicy: item.rotationPolicy,
      stackingAllowed: item.stackingAllowed,
      maxStackLoadGrams: item.stackingAllowed
        ? inputNumber(item.maxStackLoadGrams)
        : 0,
      measurementConfirmed: item.measurementConfirmed,
      packingRulesConfirmed: item.packingRulesConfirmed,
    })
  ),
  profiles: profiles.map(
    (profile): ConsolidationPreviewProfileInput => ({
      code: profile.code.trim(),
      name: profile.name.trim(),
      type: profile.type,
      warehouseIds: splitList(profile.warehouseIds),
      internalDimensionsCm: {
        lengthCm: inputNumber(profile.internalLength),
        widthCm: inputNumber(profile.internalWidth),
        heightCm: inputNumber(profile.internalHeight),
      },
      externalDimensionsCm: {
        lengthCm: inputNumber(profile.externalLength),
        widthCm: inputNumber(profile.externalWidth),
        heightCm: inputNumber(profile.externalHeight),
      },
      emptyPackagingWeightGrams: inputNumber(
        profile.emptyPackagingWeightGrams
      ),
      maxPayloadWeightGrams: inputNumber(profile.maxPayloadWeightGrams),
      compatiblePackingClasses: splitList(
        profile.compatiblePackingClasses
      ),
      allowSingleItemPacking: profile.allowSingleItemPacking,
      rotationPolicy: profile.rotationPolicy,
      stackingAllowed: profile.stackingAllowed,
      active: profile.active,
      verificationConfirmed: profile.verificationConfirmed,
      isDefault: profile.isDefault,
    })
  ),
});

const PreviewBlockers = ({
  blockers,
}: {
  blockers: Array<{ code: string; message: string }>;
}) =>
  blockers.length > 0 ? (
    <ul className="mt-3 space-y-2" aria-label="Preview blockers">
      {blockers.map((blocker, index) => (
        <li
          key={`${blocker.code}:${index}`}
          className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-amber-200"
        >
          <strong>{blocker.code}:</strong> {blocker.message}
        </li>
      ))}
    </ul>
  ) : null;

const StrategyResult = ({
  title,
  strategy,
}: {
  title: string;
  strategy: ShippingConsolidationPreviewResult["individualStrategy"];
}) => (
  <section className="rounded-xl border border-white/10 bg-slate-950/30 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-medium text-white">{title}</h3>
      <span className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-gray-300">
        {strategy.ready
          ? `${strategy.packageCount ?? strategy.packages.length} packages`
          : "Blocked / incomplete"}
      </span>
    </div>
    <p className="mt-1 break-all text-xs text-gray-500">
      {strategy.packingMethod}
    </p>
    <PreviewBlockers blockers={strategy.blockers} />
    {strategy.packages.map((packageItem, index) => {
      const pkg = packageItem as {
        packageNumber?: number;
        warehouseId?: string;
        packagingProfileSnapshot?: {
          code?: string;
          name?: string;
        };
        contents?: Array<{
          sku?: string;
          productId?: string;
          variantId?: string | null;
          quantity?: number;
          unitLengthCm?: number;
          unitWidthCm?: number;
          unitHeightCm?: number;
        }>;
        orderItemIndex?: number;
        quantity?: number;
        placements?: Array<{
          lengthCm: number;
          widthCm: number;
          heightCm: number;
          rotation?: string;
          xCm: number;
          yCm: number;
          zCm: number;
        }>;
        productPayloadWeightKg?: number;
        packagingTareWeightKg?: number;
        actualWeightKg?: number;
        volumetricWeightKg?: number | null;
        chargeableWeightKg?: number | null;
        lengthCm?: number;
        widthCm?: number;
        heightCm?: number;
        volumeCm3?: number;
      };
      const combinedProductDimensions = pkg.placements?.length
        ? {
            lengthCm: Math.max(...pkg.placements.map((placement) =>
              placement.xCm + placement.lengthCm
            )),
            widthCm: Math.max(...pkg.placements.map((placement) =>
              placement.yCm + placement.widthCm
            )),
            heightCm: Math.max(...pkg.placements.map((placement) =>
              placement.zCm + placement.heightCm
            )),
          }
        : null;
      const individualVolume =
        pkg.contents?.reduce(
          (total, content) =>
            total +
            (content.unitLengthCm ?? 0) *
            (content.unitWidthCm ?? 0) *
            (content.unitHeightCm ?? 0) *
            (content.quantity ?? 1),
          0
        ) ?? null;
      const volumeSavings =
        individualVolume !== null
          ? individualVolume - (pkg.volumeCm3 ?? 0)
          : null;
      return (
        <article
          key={`${pkg.packageNumber ?? index}:${pkg.warehouseId ?? ""}`}
          className="mt-3 space-y-2 rounded-lg border border-white/10 p-3"
        >
          <h4 className="text-sm font-medium text-white">
            Package {pkg.packageNumber ?? index + 1} ·{" "}
            {pkg.packagingProfileSnapshot?.name ||
              pkg.packagingProfileSnapshot?.code ||
              "Individual package"}
          </h4>
          <p className="break-all text-xs text-gray-400">
            Warehouse: {pkg.warehouseId || "—"}
          </p>
          {pkg.contents?.length ? (
            <ul className="space-y-1 text-xs text-gray-300">
              {pkg.contents.map((content, contentIndex) => (
                <li key={`${content.sku}:${contentIndex}`}>
                  {content.sku || content.productId || "Item"} ×{" "}
                  {content.quantity}
                  {content.variantId ? ` · variant ${content.variantId}` : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-gray-300">
              Order item {pkg.orderItemIndex ?? "—"} × {pkg.quantity ?? 1}
            </p>
          )}
          {pkg.contents?.map((content, contentIndex) => (
            <p
              key={`dimensions:${content.sku}:${contentIndex}`}
              className="text-xs text-gray-400"
            >
              Original {content.sku || content.productId || "Item"} dimensions:{" "}
              {content.unitLengthCm ?? "—"} × {content.unitWidthCm ?? "—"} ×{" "}
              {content.unitHeightCm ?? "—"} cm
              {pkg.placements?.[contentIndex]?.rotation
                ? ` · orientation ${pkg.placements[contentIndex].rotation}`
                : ""}
            </p>
          ))}
          {combinedProductDimensions && (
            <p className="text-xs text-gray-300">
              Combined product dimensions:{" "}
              {combinedProductDimensions.lengthCm} ×{" "}
              {combinedProductDimensions.widthCm} ×{" "}
              {combinedProductDimensions.heightCm} cm
            </p>
          )}
          <dl className="grid gap-2 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-gray-500">Product payload</dt>
              <dd className="mt-0.5 text-gray-200">
                {displayWeight(pkg.productPayloadWeightKg)}
              </dd>
            </div>
            <div>
              <dt className="text-gray-500">Packaging tare</dt>
              <dd className="mt-0.5 text-gray-200">
                {displayWeight(pkg.packagingTareWeightKg)}
              </dd>
            </div>
            <div>
              <dt className="text-gray-500">Gross actual weight</dt>
              <dd className="mt-0.5 text-gray-200">
                {displayWeight(pkg.actualWeightKg)}
              </dd>
            </div>
            <div>
              <dt className="text-gray-500">Volumetric / chargeable</dt>
              <dd className="mt-0.5 text-gray-200">
                {displayWeight(pkg.volumetricWeightKg)} /{" "}
                {displayWeight(pkg.chargeableWeightKg)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-gray-500">External dimensions</dt>
              <dd className="mt-0.5 text-gray-200">
                {displayDimensions(pkg)}
              </dd>
            </div>
            {volumeSavings !== null && (
              <div className="sm:col-span-2">
                <dt className="text-gray-500">Volume savings vs individual units</dt>
                <dd className="mt-0.5 text-gray-200">
                  {volumeSavings >= 0
                    ? `${new Intl.NumberFormat(undefined, {
                        maximumFractionDigits: 2,
                      }).format(volumeSavings)} cm³`
                    : "None in this parcel"}
                </dd>
              </div>
            )}
          </dl>
        </article>
      );
    })}
    {strategy.ready && strategy.packages.length > 0 && (
      <div className="mt-4">
        <Suspense
          fallback={
            <p className="text-xs text-gray-400">Loading 3D package viewer...</p>
          }
        >
          <Package3DViewer
            packages={strategy.packages
              .filter((pkg) => pkg.lengthCm > 0 && pkg.widthCm > 0 && pkg.heightCm > 0)
              .map((pkg) => ({
                packageNumber: pkg.packageNumber,
                lengthCm: pkg.lengthCm,
                widthCm: pkg.widthCm,
                heightCm: pkg.heightCm,
                internalDimensionsCm: pkg.packagingProfileSnapshot?.internalDimensionsCm,
                placements: pkg.placements,
                contents: pkg.contents,
              }))}
          />
        </Suspense>
      </div>
    )}
    {strategy.splitReasons?.map((reason, index) => (
      <p
        key={`${String(reason.reason)}:${index}`}
        className="mt-2 text-xs text-amber-200"
      >
        Split: {String(reason.reason)} ·{" "}
        {String(reason.remainingUnits)} remaining unit(s)
      </p>
    ))}
    {strategy.unpacked?.length ? (
      <ul className="mt-2 space-y-1 text-xs text-red-200">
        {strategy.unpacked.map((item, index) => (
          <li key={`${String(item.reason)}:${index}`}>
            Not packed: {String(item.reason)}
          </li>
        ))}
      </ul>
    ) : null}
    {"globallyOptimal" in strategy && strategy.globallyOptimal === false && (
      <p className="mt-2 text-xs text-gray-500">
        Bounded heuristic; this result is not claimed to be globally optimal.
      </p>
    )}
  </section>
);

function ShippingConsolidationPreview() {
  const [items, setItems] = useState<ItemDraft[]>([emptyItem()]);
  const [profiles, setProfiles] = useState<ProfileDraft[]>([]);
  const mutation = useMutation({
    mutationFn: previewShippingConsolidation,
  });

  const updateItem = <K extends keyof ItemDraft>(
    index: number,
    key: K,
    value: ItemDraft[K]
  ) => {
    setItems((current) =>
      current.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              [key]: value,
              ...(key !== "packingRulesConfirmed"
                ? { packingRulesConfirmed: false }
                : {}),
            }
          : item
      )
    );
    mutation.reset();
  };
  const updateProfile = <K extends keyof ProfileDraft>(
    index: number,
    key: K,
    value: ProfileDraft[K]
  ) => {
    setProfiles((current) =>
      current.map((profile, profileIndex) =>
        profileIndex === index
          ? {
              ...profile,
              [key]: value,
              ...(key !== "verificationConfirmed"
                ? { verificationConfirmed: false }
                : {}),
            }
          : key === "isDefault" && value === true
            ? { ...profile, isDefault: false }
            : profile
      )
    );
    mutation.reset();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    mutation.mutate(toPreviewInput(items, profiles));
  };

  return (
    <section className="space-y-5 rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-6">
      <header>
        <h2 className="text-lg font-semibold text-white">
          Consolidation preview
        </h2>
        <p className="mt-1 max-w-4xl text-sm text-gray-400">
          Synthetic inputs only. The backend compares the existing individual
          planner with the isolated 3D packing heuristic. Nothing is saved,
          production quotes are not changed, and no courier request or price is
          generated. Missing carrier configuration remains a blocker.
        </p>
      </header>

      <form onSubmit={submit} className="space-y-5">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium text-white">Synthetic sellable units</h3>
            <button
              type="button"
              onClick={() => setItems((current) => [...current, emptyItem()])}
              className="min-h-10 rounded-lg border border-violet-400/30 px-3 text-sm text-violet-200"
            >
              Add item / variant
            </button>
          </div>
          {items.map((item, index) => (
            <article
              key={index}
              className="space-y-3 rounded-xl border border-white/10 p-4"
              data-testid="consolidation-preview-item"
            >
              <div className="flex items-center justify-between gap-3">
                <h4 className="text-sm font-medium text-white">
                  Sellable unit {index + 1}
                </h4>
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setItems((current) =>
                        current.filter((_, itemIndex) => itemIndex !== index)
                      );
                      mutation.reset();
                    }}
                    className="min-h-10 rounded-lg border border-white/10 px-3 text-sm text-red-200"
                  >
                    Remove
                  </button>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {(
                  [
                    ["name", "Name", "text"],
                    ["sku", "SKU", "text"],
                    ["warehouseId", "Synthetic warehouse ID", "text"],
                    ["quantity", "Quantity", "number"],
                    ["weightGrams", "Weight (g)", "number"],
                    ["lengthCm", "Length (cm)", "number"],
                    ["widthCm", "Width (cm)", "number"],
                    ["heightCm", "Height (cm)", "number"],
                  ] as const
                ).map(([key, label, type]) => (
                  <label key={key} className="text-xs text-gray-400">
                    {label}
                    <input
                      aria-label={`${label} ${index + 1}`}
                      type={type}
                      min={type === "number" ? "0.001" : undefined}
                      step={type === "number" ? "any" : undefined}
                      value={item[key]}
                      onChange={(event) =>
                        updateItem(
                          index,
                          key,
                          event.target.value as ItemDraft[typeof key]
                        )
                      }
                      className="product-input mt-1"
                    />
                  </label>
                ))}
                <label className="text-xs text-gray-400">
                  Consolidation policy
                  <select
                    aria-label={`Consolidation policy ${index + 1}`}
                    value={item.consolidationMode}
                    onChange={(event) =>
                      updateItem(
                        index,
                        "consolidationMode",
                        event.target.value as ItemDraft["consolidationMode"]
                      )
                    }
                    className="product-input mt-1"
                  >
                    <option value="separate">Keep separate</option>
                    <option value="compatible_class">
                      Compatible class
                    </option>
                  </select>
                </label>
                {item.consolidationMode === "compatible_class" && (
                  <label className="text-xs text-gray-400">
                    Compatibility class
                    <input
                      aria-label={`Compatibility class ${index + 1}`}
                      value={item.compatibilityClass}
                      onChange={(event) =>
                        updateItem(
                          index,
                          "compatibilityClass",
                          event.target.value
                        )
                      }
                      className="product-input mt-1"
                    />
                  </label>
                )}
                <label className="text-xs text-gray-400">
                  Permitted rotation
                  <select
                    aria-label={`Item rotation ${index + 1}`}
                    value={item.rotationPolicy}
                    onChange={(event) =>
                      updateItem(
                        index,
                        "rotationPolicy",
                        event.target.value as RotationPolicy
                      )
                    }
                    className="product-input mt-1"
                  >
                    <option value="fixed">Fixed</option>
                    <option value="base">Base rotation</option>
                    <option value="any_orthogonal">Any 90° orientation</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-300 sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={item.stackingAllowed}
                    onChange={(event) =>
                      updateItem(index, "stackingAllowed", event.target.checked)
                    }
                    className="h-4 w-4 accent-violet-600"
                  />
                  Verified stack support
                </label>
                {item.stackingAllowed && (
                  <label className="text-xs text-gray-400 sm:col-span-2">
                    Maximum supported stack load (g)
                    <input
                      aria-label={`Maximum stack load (g) ${index + 1}`}
                      type="number"
                      min="0.001"
                      step="any"
                      value={item.maxStackLoadGrams}
                      onChange={(event) =>
                        updateItem(
                          index,
                          "maxStackLoadGrams",
                          event.target.value
                        )
                      }
                      className="product-input mt-1"
                    />
                  </label>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <label className="flex items-start gap-2 text-xs text-gray-300">
                  <input
                    type="checkbox"
                    checked={item.measurementConfirmed}
                    onChange={(event) =>
                      updateItem(
                        index,
                        "measurementConfirmed",
                        event.target.checked
                      )
                    }
                    className="mt-0.5 h-4 w-4 accent-violet-600"
                  />
                  Synthetic weight and dimensions represent one complete
                  sellable unit, excluding the courier outer package.
                </label>
                <label className="flex items-start gap-2 text-xs text-gray-300">
                  <input
                    type="checkbox"
                    checked={item.packingRulesConfirmed}
                    onChange={(event) =>
                      updateItem(
                        index,
                        "packingRulesConfirmed",
                        event.target.checked
                      )
                    }
                    className="mt-0.5 h-4 w-4 accent-violet-600"
                  />
                  Synthetic packing policy and any stacking limits are
                  physically verified for this preview.
                </label>
              </div>
            </article>
          ))}
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-medium text-white">
                Synthetic packaging profiles
              </h3>
              <p className="text-xs text-gray-400">
                These profiles are temporary calculator inputs, not saved
                records.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setProfiles((current) => [...current, emptyProfile()])
              }
              className="min-h-10 rounded-lg border border-violet-400/30 px-3 text-sm text-violet-200"
            >
              Add profile
            </button>
          </div>
          {profiles.map((profile, index) => (
            <article
              key={index}
              className="space-y-3 rounded-xl border border-white/10 p-4"
              data-testid="consolidation-preview-profile"
            >
              <div className="flex items-center justify-between gap-3">
                <h4 className="text-sm font-medium text-white">
                  Synthetic profile {index + 1}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setProfiles((current) =>
                      current.filter(
                        (_, profileIndex) => profileIndex !== index
                      )
                    );
                    mutation.reset();
                  }}
                  className="min-h-10 rounded-lg border border-white/10 px-3 text-sm text-red-200"
                >
                  Remove
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <label className="text-xs text-gray-400">
                  Code
                  <input
                    aria-label={`Synthetic profile code ${index + 1}`}
                    value={profile.code}
                    onChange={(event) =>
                      updateProfile(index, "code", event.target.value)
                    }
                    className="product-input mt-1"
                  />
                </label>
                <label className="text-xs text-gray-400">
                  Name
                  <input
                    aria-label={`Synthetic profile name ${index + 1}`}
                    value={profile.name}
                    onChange={(event) =>
                      updateProfile(index, "name", event.target.value)
                    }
                    className="product-input mt-1"
                  />
                </label>
                <label className="text-xs text-gray-400">
                  Type
                  <select
                    aria-label={`Synthetic profile type ${index + 1}`}
                    value={profile.type}
                    onChange={(event) =>
                      updateProfile(
                        index,
                        "type",
                        event.target.value as ProfileDraft["type"]
                      )
                    }
                    className="product-input mt-1"
                  >
                    <option value="carton">Carton</option>
                    <option value="courier_bag">Courier bag</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label className="text-xs text-gray-400">
                  Warehouse IDs (comma separated)
                  <input
                    aria-label={`Synthetic profile warehouse IDs ${index + 1}`}
                    value={profile.warehouseIds}
                    onChange={(event) =>
                      updateProfile(index, "warehouseIds", event.target.value)
                    }
                    placeholder="warehouse-a"
                    className="product-input mt-1"
                  />
                </label>
                {(
                  [
                    ["internalLength", "Internal length (cm)"],
                    ["internalWidth", "Internal width (cm)"],
                    ["internalHeight", "Internal height (cm)"],
                    ["externalLength", "External length (cm)"],
                    ["externalWidth", "External width (cm)"],
                    ["externalHeight", "External height (cm)"],
                    ["emptyPackagingWeightGrams", "Empty weight (g)"],
                    ["maxPayloadWeightGrams", "Maximum payload (g)"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="text-xs text-gray-400">
                    {label}
                    <input
                      aria-label={`${label} profile ${index + 1}`}
                      type="number"
                      min="0.001"
                      step="any"
                      value={profile[key]}
                      onChange={(event) =>
                        updateProfile(
                          index,
                          key,
                          event.target.value as ProfileDraft[typeof key]
                        )
                      }
                      className="product-input mt-1"
                    />
                  </label>
                ))}
                <label className="text-xs text-gray-400">
                  Compatible classes (comma separated)
                  <input
                    aria-label={`Profile compatible classes ${index + 1}`}
                    value={profile.compatiblePackingClasses}
                    onChange={(event) =>
                      updateProfile(
                        index,
                        "compatiblePackingClasses",
                        event.target.value
                      )
                    }
                    className="product-input mt-1"
                  />
                </label>
                <label className="text-xs text-gray-400">
                  Profile rotation restriction
                  <select
                    aria-label={`Profile rotation ${index + 1}`}
                    value={profile.rotationPolicy}
                    onChange={(event) =>
                      updateProfile(
                        index,
                        "rotationPolicy",
                        event.target.value as RotationPolicy
                      )
                    }
                    className="product-input mt-1"
                  >
                    <option value="fixed">Fixed</option>
                    <option value="base">Base rotation</option>
                    <option value="any_orthogonal">Any 90° orientation</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap gap-3">
                {(
                  [
                    ["allowSingleItemPacking", "Allow single-item use"],
                    ["stackingAllowed", "Allow stacking inside profile"],
                    ["active", "Profile active for preview"],
                    ["verificationConfirmed", "Confirm profile measurements and rules"],
                    ["isDefault", "Use as global default for inherited products"],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-start gap-2 text-xs text-gray-300"
                  >
                    <input
                      type="checkbox"
                      checked={profile[key]}
                      onChange={(event) =>
                        updateProfile(index, key, event.target.checked)
                      }
                      className="mt-0.5 h-4 w-4 accent-violet-600"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </article>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={mutation.isPending}
            className="min-h-11 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-50"
          >
            {mutation.isPending ? "Calculating..." : "Compare package strategies"}
          </button>
          <button
            type="button"
            onClick={() => {
              setItems([emptyItem()]);
              setProfiles([]);
              mutation.reset();
            }}
            className="min-h-11 rounded-lg border border-white/10 px-4 text-sm text-gray-300 hover:bg-white/5"
          >
            Clear synthetic inputs
          </button>
        </div>
      </form>

      {mutation.isError && (
        <p role="alert" className="rounded-lg border border-red-500/20 p-3 text-sm text-red-300">
          {getErrorMessage(mutation.error)}
        </p>
      )}
      {mutation.data && (
        <div
          className="space-y-3"
          data-testid="consolidation-preview-results"
        >
          <PreviewBlockers blockers={mutation.data.configuration.blockers} />
          <div className="grid gap-3 xl:grid-cols-2">
            <StrategyResult
              title="Current individual-package strategy"
              strategy={mutation.data.individualStrategy}
            />
            <StrategyResult
              title="Proposed consolidated strategy"
              strategy={mutation.data.consolidatedStrategy}
            />
          </div>
          <p className="text-xs text-gray-500">
            Preview only · no shipping prices, checkout quote, courier request,
            database write, or production packing decision was made.
          </p>
        </div>
      )}
    </section>
  );
}

export default ShippingConsolidationPreview;
