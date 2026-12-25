import { isAxiosError } from "axios";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Box,
  CheckCircle2,
  Copy,
  Edit3,
  Layers3,
  PackagePlus,
  Ruler,
  Scale,
  Search,
  Warehouse,
  X,
  XCircle,
} from "lucide-react";
import {
  archiveShippingPackagingProfile,
  createShippingPackagingProfile,
  duplicateShippingPackagingProfile,
  getShippingPackagingProfiles,
  updateShippingPackagingProfile,
  verifyShippingPackagingProfile,
  type PackingRotationPolicy,
  type PackagingProfileType,
  type ShippingPackagingProfile,
  type ShippingPackagingProfileInput,
} from "../../../api/shippingPackagingProfileApi";
import { useAllActiveAdminWarehouses } from "../../../hooks/useAdminWarehouses";

const PAGE_SIZE = 20;

const emptyForm = {
  code: "",
  name: "",
  type: "carton" as PackagingProfileType,
  internalLength: "",
  internalWidth: "",
  internalHeight: "",
  externalLength: "",
  externalWidth: "",
  externalHeight: "",
  emptyWeightGrams: "",
  payloadWeightGrams: "",
  weightUnit: "grams" as "grams" | "kilograms",
  warehouseIds: [] as string[],
  compatibleClasses: "",
  allowSingleItemPacking: true,
  rotationPolicy: "fixed" as PackingRotationPolicy,
  stackingAllowed: false,
  isActive: false,
};

const getErrorMessage = (error: unknown) =>
  isAxiosError<{ message?: string }>(error)
    ? error.response?.data?.message ?? "The packaging profile operation failed."
    : error instanceof Error
      ? error.message
      : "The packaging profile operation failed.";

const exactGrams = (kg: number) => {
  const grams = kg * 1000;
  return Number.isInteger(grams)
    ? String(grams)
    : String(Number(grams.toFixed(3)));
};

const slugCode = (name: string) =>
  name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "PACKAGE";

const profileToForm = (profile: ShippingPackagingProfile) => ({
  code: profile.code,
  name: profile.name,
  type: profile.type,
  internalLength: String(profile.internalDimensionsCm.lengthCm),
  internalWidth: String(profile.internalDimensionsCm.widthCm),
  internalHeight: String(profile.internalDimensionsCm.heightCm),
  externalLength: String(profile.externalDimensionsCm.lengthCm),
  externalWidth: String(profile.externalDimensionsCm.widthCm),
  externalHeight: String(profile.externalDimensionsCm.heightCm),
  emptyWeightGrams: exactGrams(profile.emptyPackagingWeightKg),
  payloadWeightGrams: exactGrams(profile.maxPayloadWeightKg),
  weightUnit: "grams" as const,
  warehouseIds: profile.warehouseIds,
  compatibleClasses: profile.compatiblePackingClasses.join(", "),
  allowSingleItemPacking: profile.allowSingleItemPacking,
  rotationPolicy: profile.rotationPolicy,
  stackingAllowed: profile.stackingAllowed,
  isActive: profile.isActive,
});

const formToInput = (
  form: typeof emptyForm
): ShippingPackagingProfileInput => {
  const toGrams = (value: string) =>
    form.weightUnit === "kilograms"
      ? Number(value) * 1000
      : Number(value);
  return {
    code: form.code.trim().toUpperCase(),
    name: form.name.trim(),
    type: form.type,
    internalDimensionsCm: {
      lengthCm: Number(form.internalLength),
      widthCm: Number(form.internalWidth),
      heightCm: Number(form.internalHeight),
    },
    externalDimensionsCm: {
      lengthCm: Number(form.externalLength),
      widthCm: Number(form.externalWidth),
      heightCm: Number(form.externalHeight),
    },
    emptyPackagingWeightGrams: Number(toGrams(form.emptyWeightGrams).toFixed(3)),
    maxPayloadWeightGrams: Number(toGrams(form.payloadWeightGrams).toFixed(3)),
    warehouseIds: form.warehouseIds,
    compatiblePackingClasses: form.compatibleClasses
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    allowSingleItemPacking: form.allowSingleItemPacking,
    rotationPolicy: form.rotationPolicy,
    stackingAllowed: form.stackingAllowed,
    isActive: form.isActive,
  };
};

const statusLabel = (profile: ShippingPackagingProfile) => {
  if (profile.status === "archived" || profile.archivedAt) return "Archived";
  if (profile.verificationStatus !== "verified") return "Unverified";
  if (profile.verificationStatus === "verified" && !profile.isActive)
    return "Verified but inactive";
  return "Active";
};

const statusClass = (profile: ShippingPackagingProfile) => {
  if (profile.status === "archived" || profile.archivedAt)
    return "border-slate-500/30 bg-slate-500/10 text-slate-300";
  if (profile.verificationStatus !== "verified")
    return "border-amber-500/30 bg-amber-500/10 text-amber-200";
  if (profile.isActive)
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
  return "border-violet-500/30 bg-violet-500/10 text-violet-200";
};

function ShippingPackagingProfilesPanel() {
  const queryClient = useQueryClient();
  const [profilePage, setProfilePage] = useState(1);
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<
    "all" | "active" | "inactive" | "verified" | "unverified" | "needs_reverification" | "archived"
  >("all");
  const [type, setType] = useState<PackagingProfileType | "">("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [editing, setEditing] = useState<ShippingPackagingProfile | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [modalOpen, setModalOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [weightUnit, setWeightUnit] = useState<"grams" | "kilograms">("grams");

  const warehousesQuery = useAllActiveAdminWarehouses();
  const warehouses = useMemo(() => warehousesQuery.data ?? [], [warehousesQuery.data]);
  const warehouseNames = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse._id, warehouse.name])),
    [warehouses]
  );

  const profileQuery = useQuery({
    queryKey: ["admin-shipping-packaging-profiles", profilePage, search, status, type, warehouseFilter],
    queryFn: () =>
      getShippingPackagingProfiles({
        page: profilePage,
        limit: PAGE_SIZE,
        search,
        status,
        type,
        warehouseId: warehouseFilter || undefined,
      }),
    retry: false,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchDraft.trim());
      setProfilePage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchDraft]);

  const refresh = async () =>
    queryClient.invalidateQueries({ queryKey: ["admin-shipping-packaging-profiles"] });

  const saveMutation = useMutation({
    mutationFn: ({ input, profile }: { input: ShippingPackagingProfileInput; profile: ShippingPackagingProfile | null }) =>
      profile
        ? updateShippingPackagingProfile(profile._id, { ...input, expectedRevision: profile.revision })
        : createShippingPackagingProfile(input),
    onSuccess: async (profile, variables) => {
      setEditing(profile);
      setForm(profileToForm(profile));
      setModalOpen(variables.profile === null);
      setNotice(`Package ${profile.code} saved. Verification is required before activation.`);
      await refresh();
    },
    onError: (error) => setNotice(getErrorMessage(error)),
  });

  const verifyMutation = useMutation({
    mutationFn: (profile: ShippingPackagingProfile) =>
      verifyShippingPackagingProfile(profile._id, profile.revision),
    onSuccess: async (profile) => {
      setEditing(profile);
      setForm(profileToForm(profile));
      setNotice(`Package ${profile.code} is verified at revision ${profile.revision}.`);
      await refresh();
    },
    onError: (error) => setNotice(getErrorMessage(error)),
  });

  const lifecycleMutation = useMutation({
    mutationFn: async ({ action, profile }: { action: "activate" | "deactivate" | "archive" | "duplicate"; profile: ShippingPackagingProfile }) => {
      if (action === "duplicate") return duplicateShippingPackagingProfile(profile._id);
      if (action === "archive") return archiveShippingPackagingProfile(profile._id);
      const nextForm = { ...profileToForm(profile), isActive: action === "activate" };
      return updateShippingPackagingProfile(profile._id, {
        ...formToInput(nextForm),
        expectedRevision: profile.revision,
      });
    },
    onSuccess: async (profile) => {
      setNotice(`Package ${profile.code} updated.`);
      await refresh();
    },
    onError: (error) => setNotice(getErrorMessage(error)),
  });

  const updateForm = <K extends keyof typeof emptyForm>(key: K, value: (typeof emptyForm)[K]) =>
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === "name" && !editing && (!current.code || current.code.startsWith(slugCode(current.name)))) {
        next.code = slugCode(String(value));
      }
      return next;
    });

  const submitProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("");
    saveMutation.mutate({ input: formToInput({ ...form, weightUnit }), profile: editing });
  };

  const beginCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm });
    setWeightUnit("grams");
    setAdvancedOpen(false);
    setNotice("");
    setModalOpen(true);
  };

  const beginEdit = (profile: ShippingPackagingProfile) => {
    setEditing(profile);
    setForm(profileToForm(profile));
    setWeightUnit("grams");
    setAdvancedOpen(
      !profile.compatiblePackingClasses?.length ||
      !profile.internalDimensionsCm ||
      profile.maxPayloadWeightKg <= 0
    );
    setNotice("");
    setModalOpen(true);
  };

  const verify = (profile: ShippingPackagingProfile) => {
    if (!window.confirm(`Confirm that ${profile.code} has been physically measured and all packing constraints are correct.`)) return;
    verifyMutation.mutate(profile);
  };

  const changeWeightUnit = (unit: "grams" | "kilograms") => {
    if (unit === weightUnit) return;
    setForm((current) => ({
      ...current,
      emptyWeightGrams: unit === "kilograms"
        ? String(Number((Number(current.emptyWeightGrams) / 1000).toFixed(6)))
        : String(Number((Number(current.emptyWeightGrams) * 1000).toFixed(3))),
      payloadWeightGrams: unit === "kilograms"
        ? String(Number((Number(current.payloadWeightGrams) / 1000).toFixed(6)))
        : String(Number((Number(current.payloadWeightGrams) * 1000).toFixed(3))),
    }));
    setWeightUnit(unit);
  };

  const records = profileQuery.data?.records ?? [];
  const total = profileQuery.data?.pagination.total ?? 0;
  const activeCount = records.filter((record) => record.isActive).length;
  const attentionCount = records.filter((record) =>
    record.status === "unverified" ||
    record.verificationStatus !== "verified" ||
    record.status === "needs_reverification"
  ).length;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Packaging profiles</h1>
          <p className="mt-1 max-w-2xl text-sm text-gray-400">
            Configure the boxes, envelopes and soft packages that the shipping planner can use.
          </p>
        </div>
        <button type="button" onClick={beginCreate} className="min-h-11 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500">
          <span className="flex items-center gap-2"><PackagePlus size={17} /> Add package</span>
        </button>
      </header>

      {notice && (
        <p role="status" className="rounded-lg border border-white/10 bg-slate-900/60 p-3 text-sm text-gray-200">{notice}</p>
      )}

      <section className="grid gap-3 sm:grid-cols-3" aria-label="Packaging profile summary">
        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-slate-900/60 p-4"><div className="rounded-lg bg-white/5 p-2 text-violet-300"><Box size={18} /></div><div><p className="text-xs text-gray-400">Total</p><p className="mt-1 text-xl font-semibold text-white">{total}</p></div></div>
        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-slate-900/60 p-4"><div className="rounded-lg bg-white/5 p-2 text-violet-300"><CheckCircle2 size={18} /></div><div><p className="text-xs text-gray-400">Active</p><p className="mt-1 text-xl font-semibold text-white">{activeCount}</p></div></div>
        <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-slate-900/60 p-4"><div className="rounded-lg bg-white/5 p-2 text-violet-300"><XCircle size={18} /></div><div><p className="text-xs text-gray-400">Needs attention</p><p className="mt-1 text-xl font-semibold text-white">{attentionCount}</p></div></div>
      </section>

      <section className="grid gap-3 rounded-xl border border-white/10 bg-slate-900/60 p-3 md:grid-cols-2 xl:grid-cols-4">
        <label className="relative text-xs text-gray-400">
          Search
          <Search size={15} className="absolute bottom-3 left-3 text-gray-500" />
          <input aria-label="Search profiles" type="search" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} className="product-input mt-1 pl-9" placeholder="Name or code" />
        </label>
        <label className="text-xs text-gray-400">Status
          <select aria-label="Profile status filter" value={status} onChange={(event) => { setStatus(event.target.value as typeof status); setProfilePage(1); }} className="product-input mt-1">
            <option value="all">All profiles</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="verified">Verified</option><option value="unverified">Unverified</option><option value="needs_reverification">Needs re-verification</option><option value="archived">Archived</option>
          </select>
        </label>
        <label className="text-xs text-gray-400">Type
          <select aria-label="Profile type filter" value={type} onChange={(event) => { setType(event.target.value as PackagingProfileType | ""); setProfilePage(1); }} className="product-input mt-1">
            <option value="">All types</option><option value="carton">Box</option><option value="courier_bag">Envelope or courier bag</option><option value="other">Soft package or other</option>
          </select>
        </label>
        <label className="text-xs text-gray-400">Warehouse
          <select aria-label="Warehouse profile filter" value={warehouseFilter} onChange={(event) => { setWarehouseFilter(event.target.value); setProfilePage(1); }} className="product-input mt-1">
            <option value="">All warehouses</option>{warehouses.map((warehouse) => <option key={warehouse._id} value={warehouse._id}>{warehouse.name}</option>)}
          </select>
        </label>
      </section>

      {profileQuery.isLoading ? (
        <div className="grid gap-3 lg:grid-cols-2">{[1, 2, 3, 4].map((item) => <div key={item} className="h-52 animate-pulse rounded-xl border border-white/10 bg-slate-900/40" />)}</div>
      ) : profileQuery.isError ? (
        <div role="alert" className="rounded-xl border border-red-500/20 bg-red-500/5 p-5 text-sm text-red-300">
          <p>{getErrorMessage(profileQuery.error)}</p><button type="button" onClick={() => void profileQuery.refetch()} className="mt-3 min-h-10 rounded-lg border border-white/10 px-3 text-gray-200">Retry</button>
        </div>
      ) : records.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 p-10 text-center"><Box className="mx-auto text-gray-500" /><h2 className="mt-3 font-semibold text-white">No packaging profiles</h2><p className="mt-1 text-sm text-gray-400">Add a package to make warehouse-specific packing available.</p><button type="button" onClick={beginCreate} className="mt-4 min-h-10 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white">Add package</button></div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {records.map((profile) => (
            <article key={profile._id} data-testid="shipping-packaging-profile" className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="rounded-lg border border-white/10 bg-slate-950/40 p-2.5 text-violet-300">{profile.type === "carton" ? <Box size={20} /> : <Layers3 size={20} />}</div>
                  <div className="min-w-0"><h2 className="truncate font-semibold text-white">{profile.name} ({profile.code})</h2><p className="mt-1 text-xs text-gray-400">{profile.type.replace("_", " ")} · revision {profile.revision}</p></div>
                </div>
                <span className={`shrink-0 rounded-full border px-2 py-1 text-xs ${statusClass(profile)}`}>{statusLabel(profile)}</span>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <p className="flex items-center gap-2 text-xs text-gray-300"><Ruler size={14} /> {profile.externalDimensionsCm.lengthCm} × {profile.externalDimensionsCm.widthCm} × {profile.externalDimensionsCm.heightCm} cm external</p>
                <p className="flex items-center gap-2 text-xs text-gray-300"><Scale size={14} /> {exactGrams(profile.emptyPackagingWeightKg)} g tare · {exactGrams(profile.maxPayloadWeightKg)} g payload</p>
                <p className="flex items-center gap-2 text-xs text-gray-400 sm:col-span-2"><Warehouse size={14} /> {profile.warehouseIds.map((id) => warehouseNames.get(id) || id).join(", ")}</p>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => beginEdit(profile)} className="min-h-10 rounded-lg border border-white/10 px-3 text-sm text-gray-200 hover:bg-white/5"><span className="flex items-center gap-2"><Edit3 size={14} /> Edit</span></button>
                <button type="button" disabled={lifecycleMutation.isPending} onClick={() => lifecycleMutation.mutate({ action: "duplicate", profile })} className="min-h-10 rounded-lg border border-white/10 px-3 text-sm text-gray-200 hover:bg-white/5"><span className="flex items-center gap-2"><Copy size={14} /> Duplicate</span></button>
                {profile.verificationStatus !== "verified" && <button type="button" disabled={verifyMutation.isPending} onClick={() => verify(profile)} className="min-h-10 rounded-lg border border-emerald-500/30 px-3 text-sm text-emerald-200">Verify</button>}
                {profile.isActive ? (
                  <button type="button" disabled={lifecycleMutation.isPending} onClick={() => lifecycleMutation.mutate({ action: "deactivate", profile })} className="min-h-10 rounded-lg border border-white/10 px-3 text-sm text-gray-200">Deactivate</button>
                ) : profile.verificationStatus === "verified" ? (
                  <button type="button" disabled={lifecycleMutation.isPending} onClick={() => lifecycleMutation.mutate({ action: "activate", profile })} className="min-h-10 rounded-lg border border-violet-500/30 px-3 text-sm text-violet-200">Activate</button>
                ) : (
                  <button type="button" disabled className="min-h-10 cursor-not-allowed rounded-lg border border-white/10 px-3 text-sm text-gray-500" title="Verify before activation">Verify to activate</button>
                )}
                {profile.status !== "archived" && <button type="button" disabled={lifecycleMutation.isPending} onClick={() => window.confirm(`Archive ${profile.code}? Historical snapshots will remain unchanged.`) && lifecycleMutation.mutate({ action: "archive", profile })} className="min-h-10 rounded-lg px-3 text-sm text-slate-400 hover:bg-white/5"><span className="flex items-center gap-2"><Archive size={14} /> Archive</span></button>}
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 text-sm text-gray-300">
        <span>Page {profilePage} of {profileQuery.data?.pagination.totalPages || 1}</span>
        <div className="flex gap-2"><button type="button" disabled={profilePage <= 1} onClick={() => setProfilePage((page) => page - 1)} className="min-h-10 rounded-lg border border-white/10 px-3 disabled:opacity-40">Previous</button><button type="button" disabled={!profileQuery.data || profilePage >= profileQuery.data.pagination.totalPages} onClick={() => setProfilePage((page) => page + 1)} className="min-h-10 rounded-lg border border-white/10 px-3 disabled:opacity-40">Next</button></div>
      </div>

      {modalOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="package-modal-title" className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm sm:p-6">
          <form onSubmit={submitProfile} className="my-auto max-h-[calc(100vh-1.5rem)] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 shadow-2xl">
            <header className="sticky top-0 z-10 flex items-center justify-between border-b border-white/10 bg-slate-950 px-5 py-4"><div><h2 id="package-modal-title" className="text-lg font-semibold text-white">{editing ? "Edit package" : "Add package"}</h2><p className="mt-1 text-xs text-gray-400">Use the dimensions and weight of the complete shipping package.</p></div><button type="button" aria-label="Close" onClick={() => setModalOpen(false)} className="rounded-lg p-2 text-gray-400 hover:bg-white/5"><X size={18} /></button></header>
            <div className="space-y-5 p-5">
              <fieldset><legend className="mb-2 text-sm font-medium text-gray-300">Package type</legend><div className="grid grid-cols-3 gap-2">
                {([["carton", "Box", Box], ["courier_bag", "Envelope", Layers3], ["other", "Soft", Box]] as const).map(([value, label, Icon]) =>
                  <button key={value} type="button" onClick={() => updateForm("type", value)} className={`min-h-24 rounded-xl border p-3 text-sm ${form.type === value ? "border-violet-500 bg-violet-500/10 text-violet-100" : "border-white/10 text-gray-300 hover:bg-white/5"}`}><Icon size={22} className="mx-auto" /><span className="mt-2 block">{label}</span></button>)}
              </div></fieldset>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-gray-400">Package name<input aria-label="Profile name" required maxLength={120} value={form.name} onChange={(event) => updateForm("name", event.target.value)} className="product-input mt-1" /></label>
                <label className="text-xs text-gray-400">Profile code<span className="ml-2 text-[10px] text-gray-500">(editable advanced code)</span><input aria-label="Profile code" required maxLength={48} value={form.code} onChange={(event) => updateForm("code", event.target.value.toUpperCase())} className="product-input mt-1" /></label>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {([["externalLength", "Length"], ["externalWidth", "Width"], ["externalHeight", "Height"]] as const).map(([key, label]) => <label key={key} className="text-xs text-gray-400">{label} (cm)<input aria-label={`External ${label.toLowerCase()} (cm)`} type="number" min="0.01" step="0.01" required value={form[key]} onChange={(event) => updateForm(key, event.target.value)} className="product-input mt-1" /></label>)}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-gray-400">Empty package weight
                  <div className="mt-1 flex gap-2"><input aria-label="Empty packaging weight (g)" type="number" min={weightUnit === "grams" ? "0.001" : "0.000001"} step={weightUnit === "grams" ? "0.001" : "0.000001"} required value={form.emptyWeightGrams} onChange={(event) => updateForm("emptyWeightGrams", event.target.value)} className="product-input" /><select aria-label="Weight unit" value={weightUnit} onChange={(event) => changeWeightUnit(event.target.value as "grams" | "kilograms")} className="product-input w-28"><option value="grams">grams</option><option value="kilograms">kilograms</option></select></div>
                </label>
                <label className="text-xs text-gray-400">Maximum payload weight
                  <div className="mt-1 flex gap-2"><input aria-label="Maximum payload weight (g)" type="number" min={weightUnit === "grams" ? "0.001" : "0.000001"} step={weightUnit === "grams" ? "0.001" : "0.000001"} required value={form.payloadWeightGrams} onChange={(event) => updateForm("payloadWeightGrams", event.target.value)} className="product-input" /><span className="flex items-center rounded-lg border border-white/10 px-3 text-xs text-gray-400">{weightUnit}</span></div>
                </label>
              </div>
              <fieldset><legend className="mb-2 text-sm font-medium text-gray-300">Warehouse availability</legend>{warehousesQuery.isLoading ? <p className="text-sm text-gray-400">Loading warehouses...</p> : warehouses.length === 0 ? <p className="text-sm text-amber-300">No active warehouses are available.</p> : <div className="grid gap-2 sm:grid-cols-2">{warehouses.map((warehouse) => <label key={warehouse._id} className="flex items-center gap-2 rounded-lg border border-white/10 p-3 text-sm text-gray-300"><input type="checkbox" checked={form.warehouseIds.includes(warehouse._id)} onChange={(event) => updateForm("warehouseIds", event.target.checked ? [...form.warehouseIds, warehouse._id] : form.warehouseIds.filter((id) => id !== warehouse._id))} />{warehouse.name} ({warehouse.code})</label>)}</div>}</fieldset>
              <details open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)} className="rounded-xl border border-white/10"><summary className="cursor-pointer px-4 py-3 text-sm font-medium text-gray-200">Advanced configuration</summary><div className="grid gap-3 border-t border-white/10 p-4 sm:grid-cols-3">
                {([["internalLength", "Internal length"], ["internalWidth", "Internal width"], ["internalHeight", "Internal height"]] as const).map(([key, label]) => <label key={key} className="text-xs text-gray-400">{label} (cm)<input aria-label={`${label} (cm)`} type="number" min="0.01" step="0.01" required value={form[key]} onChange={(event) => updateForm(key, event.target.value)} className="product-input mt-1" /></label>)}
                <label className="text-xs text-gray-400 sm:col-span-3">Compatible packing classes<input aria-label="Compatible packing classes" value={form.compatibleClasses} onChange={(event) => updateForm("compatibleClasses", event.target.value)} placeholder="e.g. polybag, fragile" className="product-input mt-1" /><span className="mt-1 block text-[11px] text-gray-500">Optional. Existing compatibility is never invented.</span></label>
                <label className="text-xs text-gray-400">Rotation<select aria-label="Profile rotation policy" value={form.rotationPolicy} onChange={(event) => updateForm("rotationPolicy", event.target.value as PackingRotationPolicy)} className="product-input mt-1"><option value="fixed">Fixed</option><option value="base">Base rotation</option><option value="any_orthogonal">Any 90-degree</option></select></label>
                <label className="flex items-center gap-2 text-sm text-gray-300 sm:col-span-2"><input type="checkbox" checked={form.allowSingleItemPacking} onChange={(event) => updateForm("allowSingleItemPacking", event.target.checked)} />Allow single sellable unit</label>
                <label className="flex items-center gap-2 text-sm text-gray-300 sm:col-span-3"><input type="checkbox" checked={form.stackingAllowed} onChange={(event) => updateForm("stackingAllowed", event.target.checked)} />Allow stacking inside package</label>
              </div></details>
            </div>
            <footer className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-white/10 bg-slate-950 px-5 py-4">
              {editing && editing.verificationStatus !== "verified" && (
                <button type="button" onClick={() => verify(editing)} disabled={verifyMutation.isPending} className="min-h-11 rounded-lg border border-emerald-500/30 px-4 text-sm text-emerald-200">
                  {verifyMutation.isPending ? "Verifying..." : "Verify physical profile"}
                </button>
              )}
              <button type="button" onClick={() => setModalOpen(false)} className="min-h-11 rounded-lg border border-white/10 px-4 text-sm text-gray-300">Cancel</button>
              <button type="submit" disabled={saveMutation.isPending || warehouses.length === 0} className="min-h-11 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-50">{saveMutation.isPending ? "Saving..." : editing ? "Save changes" : "Create package"}</button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}

export default ShippingPackagingProfilesPanel;
