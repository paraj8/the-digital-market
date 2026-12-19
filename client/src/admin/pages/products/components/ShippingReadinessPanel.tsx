import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  getShippingReadiness,
  previewShippingPackage,
  type ShippingConfigurationSetting,
  type ShippingPackageCalculatorInput,
} from "../../../api/shippingReadinessApi";
import ShippingConsolidationPreview from "./ShippingConsolidationPreview";

const statusClassNames: Record<string, string> = {
  ready: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  configured: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  supported: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  verified: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  calculated: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  blocked: "border-red-500/30 bg-red-500/10 text-red-300",
  invalid: "border-red-500/30 bg-red-500/10 text-red-300",
  missing: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  unsupported: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  awaiting_carrier_confirmation:
    "border-amber-500/30 bg-amber-500/10 text-amber-300",
  unknown: "border-slate-500/30 bg-slate-500/10 text-slate-300",
};

const formatStatus = (status: string) =>
  status
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ");

const StatusBadge = ({ status }: { status: string }) => (
  <span
    className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium capitalize ${
      statusClassNames[status] ?? statusClassNames.unknown
    }`}
  >
    {formatStatus(status)}
  </span>
);

const formatWeight = (weightKg: number) =>
  `${new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 4,
  }).format(weightKg)} kg`;

const configurationValue = (
  setting: ShippingConfigurationSetting
) => {
  if (setting.value === null) return "—";
  if (typeof setting.value === "boolean") {
    return setting.value ? "Enabled" : "Disabled";
  }
  return String(setting.value);
};

const settingLabels: Record<string, string> = {
  weightUnit: "Weight unit",
  dimensionUnit: "Dimension unit",
  maxPackageWeight: "Maximum package weight",
  maxPackageLength: "Maximum package length",
  maxPackageWidth: "Maximum package width",
  maxPackageHeight: "Maximum package height",
  volumetricDivisor: "Volumetric divisor",
  packagingWeightOverhead: "Packaging weight overhead",
  dimensionOverhead: "Dimension overhead",
  maxPackagesPerShipment: "Maximum packages per shipment",
};

function ShippingReadinessPanel() {
  const [form, setForm] = useState({
    weightGrams: "",
    lengthCm: "",
    widthCm: "",
    heightCm: "",
    quantity: "",
  });
  const diagnosticsQuery = useQuery({
    queryKey: ["admin", "shipping-readiness"],
    queryFn: getShippingReadiness,
    retry: false,
  });
  const previewMutation = useMutation({
    mutationFn: previewShippingPackage,
  });
  const diagnostics = diagnosticsQuery.data;

  const updateFormField = (
    field: keyof typeof form,
    value: string
  ) => {
    setForm((current) => ({ ...current, [field]: value }));
    previewMutation.reset();
  };

  const handlePreview = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input: ShippingPackageCalculatorInput = {
      weightGrams: Number(form.weightGrams),
      lengthCm: Number(form.lengthCm),
      widthCm: Number(form.widthCm),
      heightCm: Number(form.heightCm),
      quantity: Number(form.quantity),
    };
    previewMutation.mutate(input);
  };

  const settings = diagnostics
    ? [
        ...diagnostics.configuration.packageSettings,
        {
          key: "checkoutActivation",
          envName: diagnostics.configuration.checkoutActivation.envName,
          value: diagnostics.configuration.checkoutActivation.value,
          status: diagnostics.configuration.checkoutActivation.status,
          reason: diagnostics.configuration.checkoutActivation.reason,
        },
      ]
    : [];

  if (diagnosticsQuery.isLoading) {
    return (
      <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-6 text-sm text-gray-300">
        Loading shipping readiness diagnostics...
      </div>
    );
  }

  if (diagnosticsQuery.isError || !diagnostics) {
    return (
      <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-6">
        <p className="text-sm text-red-300">
          {diagnosticsQuery.error instanceof Error
            ? diagnosticsQuery.error.message
            : "Shipping readiness diagnostics could not be loaded."}
        </p>
        <button
          type="button"
          onClick={() => void diagnosticsQuery.refetch()}
          className="mt-4 min-h-10 rounded-lg border border-white/10 px-4 text-sm text-gray-200 hover:bg-white/5"
        >
          Retry diagnostics
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">
            Shipping readiness
          </h1>
          <p className="mt-1 text-sm text-gray-400">
            Read-only configuration and measurement checks. This page does
            not activate checkout or contact Delhivery.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void diagnosticsQuery.refetch()}
          disabled={diagnosticsQuery.isFetching}
          className="min-h-11 rounded-lg border border-white/10 px-4 text-sm font-medium text-gray-200 hover:bg-white/5 disabled:opacity-50"
        >
          {diagnosticsQuery.isFetching ? "Refreshing..." : "Refresh"}
        </button>
      </header>

      <section
        aria-label="Shipping readiness summary"
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        {[
          ["Package planning", diagnostics.readiness.packagePlanningReady],
          ["Measurements", diagnostics.readiness.measurementReady],
          ["MongoDB transactions", diagnostics.readiness.transactionReady],
          ["Shipping checkout", diagnostics.readiness.checkoutEnabled],
        ].map(([label, ready]) => (
          <div
            key={String(label)}
            className="rounded-xl border border-white/10 bg-slate-900/60 p-4"
          >
            <p className="text-xs uppercase tracking-wide text-gray-400">
              {label}
            </p>
            <div className="mt-2">
              <StatusBadge
                status={
                  label === "Shipping checkout"
                    ? ready
                      ? "configured"
                      : "blocked"
                    : ready
                      ? "ready"
                      : "blocked"
                }
              />
            </div>
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-6">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-white">
            Shipping configuration
          </h2>
          <p className="mt-1 text-sm text-gray-400">
            Values are read from the existing shipping configuration service.
            No environment values are changed or exposed.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {settings.map((setting) => (
            <article
              key={setting.key}
              className="min-w-0 rounded-xl border border-white/10 bg-slate-950/40 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-medium text-white">
                  {setting.key === "checkoutActivation"
                    ? "Shipping checkout activation"
                    : settingLabels[setting.key] ?? formatStatus(setting.key)}
                </h3>
                <StatusBadge status={setting.status} />
              </div>
              <p className="mt-2 break-all font-mono text-xs text-violet-200">
                {setting.envName}
              </p>
              <p className="mt-1 text-sm text-gray-300">
                Current: {configurationValue(setting)}
                {setting.unit && setting.value !== setting.unit
                  ? ` ${setting.unit}`
                  : ""}
              </p>
              <p className="mt-2 text-sm leading-6 text-gray-400">
                {setting.reason}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-2">
        <article className="rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-6">
          <h2 className="text-lg font-semibold text-white">
            Delhivery capabilities and modes
          </h2>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-gray-300">
            <span>Runtime:</span>
            <StatusBadge status={diagnostics.provider.runtime.status} />
            {diagnostics.provider.runtime.environment && (
              <span className="capitalize text-gray-400">
                {diagnostics.provider.runtime.environment}
              </span>
            )}
          </div>
          <p className="mt-2 text-sm text-gray-400">
            {diagnostics.provider.runtime.reason}
          </p>
          <div className="mt-4 space-y-3">
            {diagnostics.provider.supportedModes.map((mode) => (
              <div
                key={mode.code}
                className="flex flex-col gap-1 rounded-xl border border-white/10 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium text-gray-100">
                    {mode.name} ({mode.code})
                  </p>
                  <p className="mt-1 text-sm text-gray-400">
                    {mode.reason}
                  </p>
                </div>
                <StatusBadge status={mode.status} />
              </div>
            ))}
          </div>
          <div className="mt-4 rounded-xl border border-white/10 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium text-gray-100">
                Rate estimation
              </h3>
              <StatusBadge
                status={diagnostics.provider.rateEstimationStatus}
              />
            </div>
            <p className="mt-2 text-sm text-gray-400">
              {diagnostics.provider.rateEstimationReason}
            </p>
          </div>
          <ul className="mt-4 grid gap-2 text-sm text-gray-300 sm:grid-cols-2">
            {Object.entries(diagnostics.provider.capabilities)
              .filter(([key]) => key !== "expectedTatModes")
              .map(([key, value]) => (
                <li
                  key={key}
                  className="flex items-center justify-between gap-3 rounded-lg bg-slate-950/40 px-3 py-2"
                >
                  <span>{formatStatus(key)}</span>
                  <span className={value ? "text-emerald-300" : "text-gray-500"}>
                    {value ? "Available" : "Unavailable"}
                  </span>
                </li>
              ))}
          </ul>
        </article>

        <article className="rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-6">
          <h2 className="text-lg font-semibold text-white">
            Warehouse origins
          </h2>
          <div className="mt-3">
            <StatusBadge status={diagnostics.warehouseOrigins.status} />
          </div>
          <p className="mt-2 text-sm text-gray-400">
            {diagnostics.warehouseOrigins.reason}
          </p>
          {diagnostics.warehouseOrigins.origins.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-white/10 p-4 text-sm text-gray-400">
              No warehouse origin PINs are configured.
            </p>
          ) : (
            <div className="mt-4 space-y-2">
              {diagnostics.warehouseOrigins.origins.map((origin) => (
                <div
                  key={origin.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-3"
                >
                  <div>
                    <p className="font-medium text-white">
                      {origin.name}{" "}
                      <span className="text-xs text-gray-400">
                        {origin.code}
                      </span>
                    </p>
                    <p className="mt-1 text-sm text-gray-400">
                      PIN: {origin.pinCode ?? "—"} ·{" "}
                      {origin.active ? "Active" : "Inactive"}
                    </p>
                    <p className="mt-1 text-sm text-gray-400">
                      Delhivery pickup:{" "}
                      {origin.pickupLocation.name || "Not configured"} ·{" "}
                      {formatStatus(origin.pickupLocation.status)}
                    </p>
                  </div>
                  <StatusBadge status={origin.status} />
                </div>
              ))}
            </div>
          )}
        </article>
      </section>

      <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-6">
        <h2 className="text-lg font-semibold text-white">
          Measurement verification readiness
        </h2>
        <p className="mt-1 text-sm text-gray-400">
          Counts are calculated from one raw product scan using the shipping
          measurement audit classifier.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            [
              "Physical products",
              diagnostics.measurementReadiness.totalPhysicalProducts,
            ],
            [
              "Verified products",
              diagnostics.measurementReadiness.verifiedProducts,
            ],
            [
              "Variants / verified",
              `${diagnostics.measurementReadiness.verifiedVariants} / ${diagnostics.measurementReadiness.totalVariants}`,
            ],
            [
              "Unverified measurements",
              diagnostics.measurementReadiness.unverifiedMeasurements,
            ],
            [
              "Stale verification",
              diagnostics.measurementReadiness.staleVerifications,
            ],
            [
              "Invalid measurements",
              diagnostics.measurementReadiness.invalidMeasurements,
            ],
            [
              "Package-limit exceedances",
              diagnostics.measurementReadiness
                .measurementsExceedingPackageLimits,
            ],
            [
              "Products blocked from quote planning",
              diagnostics.measurementReadiness
                .productsBlockedFromQuotePlanning,
            ],
          ].map(([label, value]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-white/10 bg-slate-950/40 p-4"
            >
              <p className="text-xs uppercase tracking-wide text-gray-400">
                {label}
              </p>
              <p className="mt-2 text-xl font-semibold text-white">
                {value}
              </p>
            </div>
          ))}
        </div>
        {!diagnostics.measurementReadiness.packageLimitsAvailable && (
          <p className="mt-4 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-amber-200">
            Package-limit comparisons are unavailable until the required
            package settings are configured.
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-6">
        <div>
          <h2 className="text-lg font-semibold text-white">
            MongoDB transaction readiness
          </h2>
          <p className="mt-1 text-sm text-gray-400">
            Uses read-only topology and effective-privilege checks. No test
            records or write probes are used.
          </p>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-white/10 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-medium text-white">Transaction support</h3>
              <StatusBadge
                status={diagnostics.transactions.transactionSupport.status}
              />
            </div>
            <p className="mt-2 text-sm text-gray-300">
              Topology:{" "}
              {diagnostics.transactions.transactionSupport.topology
                ? formatStatus(
                    diagnostics.transactions.transactionSupport.topology
                  )
                : "Unknown"}
            </p>
            <p className="mt-2 text-sm text-gray-400">
              {diagnostics.transactions.transactionSupport.reason}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-medium text-white">Application role</h3>
              <StatusBadge
                status={diagnostics.transactions.permissions.status}
              />
            </div>
            <p className="mt-2 text-sm text-gray-400">
              {diagnostics.transactions.permissions.reason}
            </p>
            {diagnostics.transactions.permissions.checks && (
              <ul className="mt-3 space-y-1 text-sm">
                {Object.entries(
                  diagnostics.transactions.permissions.checks
                ).map(([key, granted]) => (
                  <li
                    key={key}
                    className="flex justify-between gap-3 text-gray-300"
                  >
                    <span>{formatStatus(key)}</span>
                    <span
                      className={
                        granted ? "text-emerald-300" : "text-red-300"
                      }
                    >
                      {granted ? "Granted" : "Missing"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-6">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-white">
            Package calculation preview
          </h2>
          <p className="mt-1 text-sm text-gray-400">
            Uses synthetic values and the backend package planner. Enter one
            packed unit's base shipping weight; configured packaging overhead
            is added. No Delhivery request or shipping price is generated.
          </p>
        </div>
        <form
          onSubmit={handlePreview}
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
        >
          {(
            [
              ["weightGrams", "Packed-unit weight (g)", "1"],
              ["lengthCm", "Length (cm)", "0.1"],
              ["widthCm", "Width (cm)", "0.1"],
              ["heightCm", "Height (cm)", "0.1"],
              ["quantity", "Quantity", "1"],
            ] as const
          ).map(([field, label, step]) => (
            <label key={field} className="block">
              <span className="mb-1 block text-sm text-gray-300">
                {label}
              </span>
              <input
                aria-label={label}
                type="number"
                min={step}
                step={step}
                required
                value={form[field]}
                onChange={(event) =>
                  updateFormField(field, event.target.value)
                }
                className="min-h-11 w-full rounded-lg border border-white/10 bg-slate-950 px-3 text-white outline-none focus:border-violet-500"
              />
            </label>
          ))}
          <div className="sm:col-span-2 xl:col-span-5">
            <button
              type="submit"
              disabled={previewMutation.isPending}
              className="min-h-11 rounded-lg bg-violet-600 px-5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {previewMutation.isPending
                ? "Calculating..."
                : "Preview package calculation"}
            </button>
          </div>
        </form>

        {previewMutation.isError && (
          <p role="alert" className="mt-4 text-sm text-red-300">
            {previewMutation.error instanceof Error
              ? previewMutation.error.message
              : "Package preview could not be calculated."}
          </p>
        )}
        {previewMutation.data && !previewMutation.data.ready && (
          <div className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
            <h3 className="font-medium text-amber-200">
              Preview unavailable: configuration is incomplete
            </h3>
            <ul className="mt-2 space-y-2 text-sm text-gray-300">
              {previewMutation.data.blockers.map((blocker) => (
                <li key={blocker.envName}>
                  <code className="font-mono text-amber-100">
                    {blocker.envName}
                  </code>{" "}
                  — {blocker.reason}
                </li>
              ))}
            </ul>
          </div>
        )}
        {previewMutation.data?.ready &&
          previewMutation.data.packagePreview && (
            <div className="mt-4 rounded-xl border border-white/10 bg-slate-950/40 p-4">
              <h3 className="font-semibold text-white">
                Synthetic planner result
              </h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  [
                    "Package count",
                    previewMutation.data.packagePreview.packageCount,
                  ],
                  [
                    "Actual weight / package",
                    formatWeight(
                      previewMutation.data.packagePreview
                        .actualWeightKgPerPackage
                    ),
                  ],
                  [
                    "Volumetric weight / package",
                    formatWeight(
                      previewMutation.data.packagePreview
                        .volumetricWeightKgPerPackage
                    ),
                  ],
                  [
                    "Chargeable weight / package",
                    formatWeight(
                      previewMutation.data.packagePreview
                        .chargeableWeightKgPerPackage
                    ),
                  ],
                  [
                    "Packaging overhead / package",
                    formatWeight(
                      previewMutation.data.packagePreview
                        .packagingWeightOverheadKg
                    ),
                  ],
                  [
                    "Total actual weight",
                    formatWeight(
                      previewMutation.data.packagePreview.totalActualWeightKg
                    ),
                  ],
                  [
                    "Measured dimensions",
                    `${previewMutation.data.packagePreview.baseLengthCm} × ${previewMutation.data.packagePreview.baseWidthCm} × ${previewMutation.data.packagePreview.baseHeightCm} cm`,
                  ],
                  [
                    "Final dimensions",
                    `${previewMutation.data.packagePreview.lengthCm} × ${previewMutation.data.packagePreview.widthCm} × ${previewMutation.data.packagePreview.heightCm} cm`,
                  ],
                  [
                    "Dimension overhead",
                    `${previewMutation.data.packagePreview.dimensionOverheadCm} cm per side`,
                  ],
                ].map(([label, value]) => (
                  <div
                    key={String(label)}
                    className="rounded-lg border border-white/10 p-3"
                  >
                    <p className="text-xs uppercase tracking-wide text-gray-400">
                      {label}
                    </p>
                    <p className="mt-2 text-sm font-medium text-white">
                      {value}
                    </p>
                  </div>
                ))}
              </div>
              <div className="mt-4 rounded-lg border border-white/10 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-medium text-white">
                    Delhivery cgm (grams)
                  </h4>
                  <StatusBadge
                    status={previewMutation.data.delhiveryCgm?.status ?? "unknown"}
                  />
                </div>
                <p className="mt-2 text-sm text-gray-300">
                  {previewMutation.data.delhiveryCgm?.value ?? "—"}
                </p>
                <p className="mt-1 text-sm text-gray-400">
                  {previewMutation.data.delhiveryCgm?.reason}
                </p>
                {!previewMutation.data.delhiveryCgm?.rateEstimationEnabled && (
                  <p className="mt-2 text-sm text-amber-200">
                    Carrier rate estimation remains disabled; this is not a
                    shipping quote.
                  </p>
                )}
              </div>
              <p className="mt-3 text-sm text-gray-400">
                {previewMutation.data.packagePreview.packingNote}
              </p>
            </div>
          )}
      </section>
      <ShippingConsolidationPreview />
    </div>
  );
}

export default ShippingReadinessPanel;
