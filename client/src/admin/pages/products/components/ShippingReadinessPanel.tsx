import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Box,
  Calculator,
  CheckCircle2,
  PackageCheck,
  PackageSearch,
  Ruler,
  Truck,
  Warehouse,
  X,
} from "lucide-react";
import {
  getShippingReadiness,
  previewShippingPackage,
  previewShippingConsolidation,
  type ShippingConsolidationPreview as ShippingConsolidationPreviewResult,
} from "../../../api/shippingReadinessApi";
import AdvancedShippingConsolidationPreview from "./ShippingConsolidationPreview";
import { getCompleteProductArrangement } from "../../../api/adminProductApi";
import { getShippingPackagingProfiles, type ShippingPackagingProfile } from "../../../api/shippingPackagingProfileApi";
import { useAllActiveAdminWarehouses } from "../../../hooks/useAdminWarehouses";

const formatStatus = (status: string) => status.replace(/_/g, " ");
type CompletePreviewDimensions = {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
};
type CompletePreviewProfile = ShippingPackagingProfile & {
  internalDimensionsCm: CompletePreviewDimensions;
  externalDimensionsCm: CompletePreviewDimensions;
  emptyPackagingWeightKg: number;
  maxPayloadWeightKg: number;
};

const hasPreviewDimensions = (
  dimensions: ShippingPackagingProfile["internalDimensionsCm"]
): dimensions is CompletePreviewDimensions =>
  Boolean(
    dimensions &&
    typeof dimensions.lengthCm === "number" &&
      Number.isFinite(dimensions.lengthCm) &&
    typeof dimensions.widthCm === "number" &&
      Number.isFinite(dimensions.widthCm) &&
    typeof dimensions.heightCm === "number" &&
      Number.isFinite(dimensions.heightCm)
  );
const isPreviewProfileComplete = (
  profile: ShippingPackagingProfile
): profile is CompletePreviewProfile =>
  hasPreviewDimensions(profile.internalDimensionsCm) &&
  hasPreviewDimensions(profile.externalDimensionsCm) &&
  typeof profile.emptyPackagingWeightKg === "number" &&
  Number.isFinite(profile.emptyPackagingWeightKg) &&
  typeof profile.maxPayloadWeightKg === "number" &&
  Number.isFinite(profile.maxPayloadWeightKg);

function ShippingReadinessPanel({
  onNavigateSection,
}: {
  onNavigateSection?: (
    section: "shipping-packaging" | "shipping-measurements"
  ) => void;
} = {}) {
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const diagnosticsQuery = useQuery({
    queryKey: ["admin", "shipping-readiness"],
    queryFn: getShippingReadiness,
    retry: false,
  });
  const diagnostics = diagnosticsQuery.data;

  const navigateSection = (
    section: "shipping-packaging" | "shipping-measurements"
  ) => onNavigateSection?.(section);

  if (diagnosticsQuery.isLoading) {
    return (
      <div className="space-y-5">
        <div className="h-10 w-64 animate-pulse rounded-lg bg-slate-900/60" />
        <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 sm:grid-cols-2 xl:grid-cols-5">
          {[1, 2, 3, 4, 5].map((item) => (
            <div key={item} className="h-28 animate-pulse rounded-xl border border-white/10 bg-slate-900/40" />
          ))}
        </div>
      </div>
    );
  }

  if (diagnosticsQuery.isError || !diagnostics) {
    return (
      <section role="alert" className="rounded-xl border border-red-500/20 bg-red-500/5 p-5">
        <h1 className="text-xl font-bold text-white">Shipping Overview</h1>
        <p className="mt-2 text-sm text-red-300">
          Shipping health could not be loaded. Try again before continuing shipping operations.
        </p>
        <button type="button" onClick={() => void diagnosticsQuery.refetch()} className="mt-4 min-h-10 rounded-lg border border-white/10 px-4 text-sm text-gray-200">
          Retry
        </button>
      </section>
    );
  }

  const overview = diagnostics.overview ?? {
    courierStatus: diagnostics.provider.runtime.status,
    courierEnvironment: diagnostics.provider.runtime.environment,
    totalWarehouses: diagnostics.warehouseOrigins.origins.length,
    readyWarehouses: diagnostics.warehouseOrigins.origins.filter((origin) =>
      origin.status === "configured" && origin.pickupLocation.status === "verified"
    ).length,
    totalPhysicalProducts: diagnostics.measurementReadiness.totalPhysicalProducts,
    shippingReadyProducts:
      diagnostics.measurementReadiness.totalPhysicalProducts -
      diagnostics.measurementReadiness.productsBlockedFromQuotePlanning,
    totalPackagingProfiles: 0,
    activePackagingProfiles: 0,
    productsRequiringAttention: diagnostics.measurementReadiness.productsBlockedFromQuotePlanning,
    profilesRequiringAttention: 0,
  };

  const courierReady =
    overview.courierStatus === "configured" &&
    diagnostics.provider.supportedModes.some((mode) => mode.enabled);

  const issues: Array<{
    title: string;
    description: string;
    action: string;
    section:
      | "shipping-measurements"
      | "shipping-packaging"
      | "warehouses"
      | "advanced";
  }> = [];
  if (diagnostics.measurementReadiness.unverifiedMeasurements > 0 ||
      diagnostics.measurementReadiness.staleVerifications > 0 ||
      diagnostics.measurementReadiness.invalidMeasurements > 0) {
    issues.push({
      title: `${diagnostics.measurementReadiness.unverifiedMeasurements + diagnostics.measurementReadiness.staleVerifications + diagnostics.measurementReadiness.invalidMeasurements} products or variants need measurement attention`,
      description: "Missing, invalid or stale weight and dimension measurements block shipping quotes.",
      action: "Review measurements",
      section: "shipping-measurements",
    });
  }
  if (overview.profilesRequiringAttention > 0) {
    issues.push({
      title: `${overview.profilesRequiringAttention} packaging profiles need verification`,
      description: "Verify their dimensions and packing constraints before activation.",
      action: "Manage packages",
      section: "shipping-packaging",
    });
  }
  if (((overview as typeof overview & { legacyPackingRules?: number }).legacyPackingRules ?? 0) > 0) {
    const legacyCount =
      (overview as typeof overview & { legacyPackingRules?: number })
        .legacyPackingRules;
    issues.push({
      title: `${legacyCount} products use legacy compatibility packing rules`,
      description:
        "Review these products and convert the rule to automatic consolidation unless a restrictive legacy rule is still required.",
      action: "Review shipping measurements",
      section: "shipping-measurements",
    });
  }
  if (overview.readyWarehouses < overview.totalWarehouses) {
    issues.push({
      title: "Warehouse pickup setup needs attention",
      description: "One or more warehouse origins are missing ready pickup configuration.",
      action: "Open warehouses",
      section: "warehouses",
    });
  }
  if (!courierReady) {
    issues.push({
      title: "Delhivery connection requires attention",
      description: "The courier connection or enabled shipping mode is not fully configured.",
      action: "View connection details",
      section: "advanced",
    });
  }

  const summaryCards = [
    {
      title: "Delhivery",
      value: courierReady ? "Ready" : "Needs attention",
      detail: overview.courierEnvironment ? `${formatStatus(overview.courierEnvironment)} environment` : "Environment not configured",
      icon: Truck,
      tone: courierReady ? "emerald" : "amber",
    },
    {
      title: "Warehouses",
      value: `${overview.readyWarehouses} of ${overview.totalWarehouses}`,
      detail: "ready for dispatch",
      icon: Warehouse,
      tone: overview.readyWarehouses === overview.totalWarehouses && overview.totalWarehouses > 0 ? "emerald" : "amber",
    },
    {
      title: "Shipping-ready products",
      value: `${overview.shippingReadyProducts} of ${overview.totalPhysicalProducts}`,
      detail: "verified and quote-ready",
      icon: PackageCheck,
      tone: overview.shippingReadyProducts === overview.totalPhysicalProducts ? "emerald" : "amber",
    },
    {
      title: "Active packages",
      value: String(overview.activePackagingProfiles),
      detail: `${overview.totalPackagingProfiles} profiles in total`,
      icon: Box,
      tone: "violet",
    },
    {
      title: "Needs attention",
      value: String(overview.productsRequiringAttention + overview.profilesRequiringAttention),
      detail: "products and package profiles",
      icon: AlertTriangle,
      tone: overview.productsRequiringAttention + overview.profilesRequiringAttention > 0 ? "amber" : "emerald",
    },
  ];

  const toneClasses: Record<string, string> = {
    emerald: "border-emerald-500/20 bg-emerald-500/5 text-emerald-300",
    amber: "border-amber-500/20 bg-amber-500/5 text-amber-200",
    violet: "border-violet-500/20 bg-violet-500/5 text-violet-200",
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Shipping Overview</h1>
          <p className="mt-1 text-sm text-gray-400">Shipping health and the next actions for your store.</p>
        </div>
        <button type="button" onClick={() => void diagnosticsQuery.refetch()} disabled={diagnosticsQuery.isFetching} className="min-h-10 rounded-lg border border-white/10 px-4 text-sm text-gray-200 disabled:opacity-50">
          {diagnosticsQuery.isFetching ? "Refreshing..." : "Refresh"}
        </button>
      </header>

      <section className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 sm:grid-cols-2 xl:grid-cols-5" aria-label="Shipping summary">
        {summaryCards.map((card) => (
          <article key={card.title} className={`min-w-0 rounded-xl border p-3 sm:p-4 ${toneClasses[card.tone]}`}>
            <div className="flex items-center justify-between gap-2">
              <card.icon size={20} />
              <CheckCircle2 size={16} className={card.tone === "emerald" ? "opacity-100" : "opacity-30"} />
            </div>
            <p className="mt-2 text-xs text-gray-400 sm:mt-3">{card.title}</p>
            <p className="mt-1 break-words text-lg font-semibold text-white sm:text-xl">{card.value}</p>
            <p className="mt-1 text-xs text-gray-400">{card.detail}</p>
          </article>
        ))}
      </section>

      <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">Needs attention</h2>
            <p className="mt-1 text-sm text-gray-400">Resolve these items before shipping is blocked.</p>
          </div>
          {issues.length === 0 && <span className="rounded-full border border-emerald-500/30 px-2.5 py-1 text-xs text-emerald-300">All clear</span>}
        </div>
        {issues.length === 0 ? (
          <p className="mt-4 text-sm text-gray-300">No immediate shipping issues were found.</p>
        ) : (
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {issues.map((issue) => (
              <article key={issue.title} className="rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-4">
                <h3 className="text-sm font-medium text-amber-100">{issue.title}</h3>
                <p className="mt-1 text-xs leading-5 text-gray-400">{issue.description}</p>
                <button type="button" onClick={() => issue.section === "advanced" ? setAdvancedOpen(true) : issue.section === "warehouses" ? window.location.assign("/admin/warehouses") : navigateSection(issue.section)} className="mt-3 min-h-9 rounded-lg border border-white/10 px-3 text-xs font-medium text-gray-200 hover:bg-white/5">
                  {issue.action}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="sr-only">Shipping tools</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <button type="button" onClick={() => setCalculatorOpen(true)} className="min-h-28 rounded-xl border border-white/10 bg-slate-900/60 p-4 text-left hover:border-violet-500/30"><Calculator size={20} className="text-violet-300" /><p className="mt-3 font-medium text-white">Shipping calculator</p><p className="mt-1 text-xs text-gray-400">Calculate package weights</p></button>
          <button type="button" onClick={() => setTestOpen(true)} className="min-h-28 rounded-xl border border-white/10 bg-slate-900/60 p-4 text-left hover:border-violet-500/30"><PackageSearch size={20} className="text-violet-300" /><p className="mt-3 font-medium text-white">Test product packaging</p><p className="mt-1 text-xs text-gray-400">Preview real product packing</p></button>
          <button type="button" onClick={() => navigateSection("shipping-packaging")} className="min-h-28 rounded-xl border border-white/10 bg-slate-900/60 p-4 text-left hover:border-violet-500/30"><Box size={20} className="text-violet-300" /><p className="mt-3 font-medium text-white">Manage packages</p><p className="mt-1 text-xs text-gray-400">Edit packaging profiles</p></button>
          <button type="button" onClick={() => navigateSection("shipping-measurements")} className="min-h-28 rounded-xl border border-white/10 bg-slate-900/60 p-4 text-left hover:border-violet-500/30"><Ruler size={20} className="text-violet-300" /><p className="mt-3 font-medium text-white">Product measurements</p><p className="mt-1 text-xs text-gray-400">Review and verify products</p></button>
          <button type="button" onClick={() => window.location.assign("/admin/warehouses")} className="min-h-28 rounded-xl border border-white/10 bg-slate-900/60 p-4 text-left hover:border-violet-500/30"><Warehouse size={20} className="text-violet-300" /><p className="mt-3 font-medium text-white">Warehouse settings</p><p className="mt-1 text-xs text-gray-400">Manage origins and pickup</p></button>
        </div>
      </section>

      <details open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)} className="rounded-xl border border-white/10 bg-slate-950/30">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-gray-300">Advanced System Diagnostics</summary>
        <div className="border-t border-white/10 p-4">
          <AdvancedShippingConsolidationPreview />
        </div>
      </details>

      {calculatorOpen && <ShippingCalculatorModal onClose={() => setCalculatorOpen(false)} />}
      {testOpen && <TestProductPackagingModal onClose={() => setTestOpen(false)} />}
    </div>
  );
}

function ShippingCalculatorModal({ onClose }: { onClose: () => void }) {
  const [unit, setUnit] = useState<"grams" | "kilograms">("grams");
  const [form, setForm] = useState({ weight: "", length: "", width: "", height: "", quantity: "1" });
  const mutation = useMutation({ mutationFn: previewShippingPackage });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const weight = Number(form.weight);
    mutation.mutate({
      weightGrams: unit === "grams" ? weight : weight * 1000,
      lengthCm: Number(form.length),
      widthCm: Number(form.width),
      heightCm: Number(form.height),
      quantity: Number(form.quantity),
    });
  };
  const preview = mutation.data;
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm sm:p-6">
      <form onSubmit={submit} className="my-auto w-full max-w-2xl rounded-2xl border border-white/10 bg-slate-950">
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4"><div><h2 className="text-lg font-semibold text-white">Shipping calculator</h2><p className="mt-1 text-xs text-gray-400">Calculations use the store's live package configuration.</p></div><button type="button" aria-label="Close" onClick={onClose} className="rounded-lg p-2 text-gray-400"><X size={18} /></button></header>
        <div className="grid gap-3 p-5 sm:grid-cols-2">
          <label className="text-xs text-gray-400">Product weight
            <div className="mt-1 flex gap-2"><input aria-label="Product weight" required type="number" min="0.001" step="0.001" value={form.weight} onChange={(event) => setForm({ ...form, weight: event.target.value })} className="product-input" /><select aria-label="Weight unit" value={unit} onChange={(event) => setUnit(event.target.value as "grams" | "kilograms")} className="product-input w-28"><option value="grams">grams</option><option value="kilograms">kg</option></select></div>
          </label>
          {(["length", "width", "height"] as const).map((field) => <label key={field} className="text-xs capitalize text-gray-400">{field} (cm)<input aria-label={`${field} (cm)`} required type="number" min="0.01" step="0.01" value={form[field]} onChange={(event) => setForm({ ...form, [field]: event.target.value })} className="product-input mt-1" /></label>)}
          <label className="text-xs text-gray-400">Quantity<input aria-label="Quantity" required type="number" min="1" step="1" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} className="product-input mt-1" /></label>
        </div>
        {preview?.packagePreview && (
          <div className="mx-5 mb-5 grid gap-3 rounded-xl border border-white/10 p-4 sm:grid-cols-2">
            <p className="text-sm text-gray-400">Actual weight <strong className="block text-white">{new Intl.NumberFormat().format(preview.packagePreview.actualWeightKgPerPackage)} kg</strong></p>
            <p className="text-sm text-gray-400">Packaging overhead <strong className="block text-white">{new Intl.NumberFormat().format(preview.packagePreview.packagingWeightOverheadKg)} kg once</strong></p>
            <p className="text-sm text-gray-400">Gross weight <strong className="block text-white">{new Intl.NumberFormat().format(preview.packagePreview.actualWeightKgPerPackage)} kg</strong></p>
            <p className="text-sm text-gray-400">Volumetric weight <strong className="block text-white">{new Intl.NumberFormat().format(preview.packagePreview.volumetricWeightKgPerPackage)} kg</strong></p>
            <p className="text-sm text-gray-400 sm:col-span-2">Chargeable weight <strong className="block text-emerald-300">{new Intl.NumberFormat().format(preview.packagePreview.chargeableWeightKgPerPackage)} kg</strong><span className="text-xs">Carrier billing weight, if applicable, is rounded separately by the courier.</span></p>
          </div>
        )}
        {preview?.ready === false && <p role="alert" className="mx-5 mb-4 text-sm text-red-300">The calculation could not be completed. Check the package configuration.</p>}
        {mutation.isError && <p role="alert" className="mx-5 mb-4 text-sm text-red-300">The calculation could not be completed. Check the package configuration.</p>}
        <footer className="flex justify-end gap-2 border-t border-white/10 px-5 py-4"><button type="button" onClick={onClose} className="min-h-10 rounded-lg border border-white/10 px-4 text-sm text-gray-300">Close</button><button type="submit" disabled={mutation.isPending} className="min-h-10 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white">{mutation.isPending ? "Calculating..." : "Calculate"}</button></footer>
      </form>
    </div>
  );
}

function TestProductPackagingModal({ onClose }: { onClose: () => void }) {
  const [search, setSearch] = useState("");
  const [productId, setProductId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [items, setItems] = useState<Array<{ productId: string; variantId: string; warehouseId: string; quantity: number }>>([]);
  const arrangement = useQuery({ queryKey: ["shipping-product-preview-products"], queryFn: () => getCompleteProductArrangement("global"), retry: false });
  const profilesQuery = useQuery({ queryKey: ["shipping-product-preview-profiles"], queryFn: () => getShippingPackagingProfiles({ page: 1, limit: 100, status: "all" }), retry: false });
  const warehouses = useAllActiveAdminWarehouses();
  const mutation = useMutation({
    mutationFn: async () => {
      const products = arrangement.data?.products ?? [];
      const profiles: ShippingPackagingProfile[] = profilesQuery.data?.records ?? [];
      const previewItems = items.map((item) => {
        const product = products.find((candidate) => candidate._id === item.productId);
        if (!product) throw new Error("The selected product could not be loaded.");
        const variant = item.variantId ? product.variants?.find((candidate) => String(candidate._id) === item.variantId) : undefined;
        const weightKg = variant?.weight ?? product.weight;
        const length = variant?.length ?? product.length;
        const width = variant?.width ?? product.width;
        const height = variant?.height ?? product.height;
        const packing = variant?.packingPolicyOverride ? variant.packingPolicy : product.packingPolicy;
        return {
          name: product.title,
          sku: variant?.sku ?? product.sku,
          productId: product._id,
          variantId: item.variantId || undefined,
          warehouseId: item.warehouseId,
          quantity: item.quantity,
          weightGrams: Math.round(weightKg * 1000),
          lengthCm: length,
          widthCm: width,
          heightCm: height,
          consolidationMode: (packing?.consolidationMode === "separate"
            ? "separate"
            : "compatible_class") as "separate" | "compatible_class",
          compatibilityClass: packing?.compatibilityClass ?? "",
          rotationPolicy: packing?.rotationPolicy ?? "fixed",
          stackingAllowed: packing?.stackingAllowed === true,
          maxStackLoadGrams: Math.round(Number(packing?.maxStackLoadKg ?? 0) * 1000),
          measurementConfirmed: true,
          packingRulesConfirmed: packing?.verification?.status === "verified",
        };
      });
      return previewShippingConsolidation({
        items: previewItems,
        profiles: profiles.filter(isPreviewProfileComplete).map((profile) => ({
          code: profile.code,
          name: profile.name,
          type: profile.type,
          warehouseIds: profile.warehouseIds,
          internalDimensionsCm: profile.internalDimensionsCm,
          externalDimensionsCm: profile.externalDimensionsCm,
          emptyPackagingWeightGrams: Math.round(profile.emptyPackagingWeightKg * 1000),
          maxPayloadWeightGrams: Math.round(profile.maxPayloadWeightKg * 1000),
          compatiblePackingClasses: profile.compatiblePackingClasses,
          allowSingleItemPacking: profile.allowSingleItemPacking,
          rotationPolicy: profile.rotationPolicy,
          stackingAllowed: profile.stackingAllowed,
          active: profile.isActive,
          verificationConfirmed: profile.verificationStatus === "verified",
          isDefault: profile.isDefault,
        })),
      });
    },
  });

  const products = arrangement.data?.products ?? [];
  const selectedProduct = products.find((product) => product._id === productId);
  const filtered = products.filter((product) => `${product.title} ${product.sku}`.toLowerCase().includes(search.toLowerCase()));
  const preview = mutation.data as ShippingConsolidationPreviewResult | undefined;
  const addItem = () => {
    if (!productId || !warehouseId || Number(quantity) < 1) return;
    setItems((current) => [...current, { productId, variantId, warehouseId, quantity: Number(quantity) }]);
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm sm:p-6">
      <div className="my-auto max-h-[calc(100vh-1.5rem)] w-full max-w-5xl overflow-y-auto rounded-2xl border border-white/10 bg-slate-950">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-white/10 bg-slate-950 px-5 py-4"><div><h2 className="text-lg font-semibold text-white">Test product packaging</h2><p className="mt-1 text-xs text-gray-400">Read-only preview using checkout's package-planning engine.</p></div><button type="button" aria-label="Close" onClick={onClose} className="rounded-lg p-2 text-gray-400"><X size={18} /></button></header>
        <div className="grid gap-4 p-5 lg:grid-cols-[1fr_1fr]">
          <div className="space-y-3">
            <label className="text-xs text-gray-400">Search products<input aria-label="Search products" type="search" value={search} onChange={(event) => setSearch(event.target.value)} className="product-input mt-1" /></label>
            <label className="text-xs text-gray-400">Product<select aria-label="Product" value={productId} onChange={(event) => { setProductId(event.target.value); setVariantId(""); }} className="product-input mt-1"><option value="">Select product</option>{filtered.map((product) => <option key={product._id} value={product._id}>{product.title}</option>)}</select></label>
            {selectedProduct?.hasVariants && <label className="text-xs text-gray-400">Variant<select aria-label="Variant" value={variantId} onChange={(event) => setVariantId(event.target.value)} className="product-input mt-1"><option value="">Select variant</option>{selectedProduct.variants?.map((variant) => <option key={variant._id} value={variant._id}>{variant.sku}</option>)}</select></label>}
            <label className="text-xs text-gray-400">Warehouse<select aria-label="Warehouse" value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)} className="product-input mt-1"><option value="">Select warehouse</option>{(warehouses.data ?? []).map((warehouse) => <option key={warehouse._id} value={warehouse._id}>{warehouse.name}</option>)}</select></label>
            <label className="text-xs text-gray-400">Quantity<input aria-label="Quantity" type="number" min="1" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} className="product-input mt-1" /></label>
            <button type="button" onClick={addItem} disabled={!productId || !warehouseId} className="min-h-10 w-full rounded-lg border border-violet-500/30 text-sm text-violet-200 disabled:opacity-40">Add to preview</button>
            {items.length > 0 && <div className="space-y-2">{items.map((item, index) => { const product = products.find((candidate) => candidate._id === item.productId); return <div key={`${item.productId}-${item.variantId}-${index}`} className="flex items-center justify-between rounded-lg border border-white/10 p-3 text-sm text-gray-300"><span>{product?.title} × {item.quantity}</span><button type="button" aria-label={`Remove item ${index + 1}`} onClick={() => setItems((current) => current.filter((_, candidateIndex) => candidateIndex !== index))} className="text-gray-500"><X size={16} /></button></div>; })}<button type="button" onClick={() => mutation.mutate()} disabled={mutation.isPending} className="min-h-11 w-full rounded-lg bg-violet-600 text-sm font-semibold text-white disabled:opacity-50">{mutation.isPending ? "Planning..." : "Preview packages"}</button></div>}
          </div>
          <div className="min-w-0">
            {mutation.isError && <p role="alert" className="rounded-lg border border-red-500/20 p-4 text-sm text-red-300">The package preview could not be calculated. Review the selected products and measurements.</p>}
            {preview && (
              <div className="space-y-3">
                <h3 className="font-semibold text-white">{preview.consolidatedStrategy.packages.length} package{preview.consolidatedStrategy.packages.length === 1 ? "" : "s"} required</h3>
                {preview.consolidatedStrategy.packages.map((pack) => (
                  <article key={pack.packageNumber} className="rounded-xl border border-white/10 p-4">
                    <div className="flex items-center gap-2 text-sm font-medium text-white"><Box size={17} /> Package {pack.packageNumber}</div>
                    <p className="mt-2 text-xs text-gray-400">{pack.packagingProfileSnapshot ? `${pack.packagingProfileSnapshot.name} profile` : "Profile-free safe packaging strategy"}</p>
                    <p className="mt-2 text-sm text-gray-300">Gross: {new Intl.NumberFormat().format(pack.actualWeightKg)} kg · Chargeable: {pack.chargeableWeightKg == null ? "Unavailable" : `${new Intl.NumberFormat().format(pack.chargeableWeightKg)} kg`}</p>
                    <p className="mt-1 text-xs text-gray-400">{pack.lengthCm} × {pack.widthCm} × {pack.heightCm} cm</p>
                    {pack.contents?.map((content) => <p key={`${content.productId}-${content.variantId}-${content.orderItemIndex}`} className="mt-1 text-xs text-gray-300">{content.sku || "Product"} × {content.quantity}</p>)}
                  </article>
                ))}
                {preview.consolidatedStrategy.blockers.length > 0 && <p className="text-xs text-amber-200">{preview.consolidatedStrategy.blockers.map((blocker) => blocker.message).join(" ")}</p>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ShippingReadinessPanel;
