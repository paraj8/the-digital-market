import { isAxiosError } from "axios";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createShippingPackagingProfile,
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
  emptyWeightGrams: String(
    Math.round(profile.emptyPackagingWeightKg * 1000)
  ),
  payloadWeightGrams: String(
    Math.round(profile.maxPayloadWeightKg * 1000)
  ),
  warehouseIds: profile.warehouseIds,
  compatibleClasses: profile.compatiblePackingClasses.join(", "),
  allowSingleItemPacking: profile.allowSingleItemPacking,
  rotationPolicy: profile.rotationPolicy,
  stackingAllowed: profile.stackingAllowed,
  isActive: profile.isActive,
});

const formToInput = (
  form: typeof emptyForm
): ShippingPackagingProfileInput => ({
  code: form.code.trim(),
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
  emptyPackagingWeightGrams: Number(form.emptyWeightGrams),
  maxPayloadWeightGrams: Number(form.payloadWeightGrams),
  warehouseIds: form.warehouseIds,
  compatiblePackingClasses: form.compatibleClasses
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
  allowSingleItemPacking: form.allowSingleItemPacking,
  rotationPolicy: form.rotationPolicy,
  stackingAllowed: form.stackingAllowed,
  isActive: form.isActive,
});

function ShippingPackagingProfilesPanel() {
  const queryClient = useQueryClient();
  const [profilePage, setProfilePage] = useState(1);
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<
    "all" | "active" | "inactive" | "verified" | "unverified"
  >("all");
  const [type, setType] = useState<PackagingProfileType | "">("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [editing, setEditing] =
    useState<ShippingPackagingProfile | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [notice, setNotice] = useState("");
  const warehousesQuery = useAllActiveAdminWarehouses();
  const warehouses = useMemo(
    () => warehousesQuery.data ?? [],
    [warehousesQuery.data]
  );
  const profileQuery = useQuery({
    queryKey: [
      "admin-shipping-packaging-profiles",
      profilePage,
      search,
      status,
      type,
      warehouseFilter,
    ],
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

  const warehouseNames = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse._id, warehouse.name])),
    [warehouses]
  );
  const saveMutation = useMutation({
    mutationFn: async ({
      input,
      profile,
    }: {
      input: ShippingPackagingProfileInput;
      profile: ShippingPackagingProfile | null;
    }) =>
      profile
        ? updateShippingPackagingProfile(profile._id, {
            ...input,
            expectedRevision: profile.revision,
          })
        : createShippingPackagingProfile(input),
    onSuccess: async (profile) => {
      setNotice(
        `Profile ${profile.code} saved. Verify its physical measurements before it can be used by the preview planner.`
      );
      setEditing(profile);
      setForm(profileToForm(profile));
      await queryClient.invalidateQueries({
        queryKey: ["admin-shipping-packaging-profiles"],
      });
    },
    onError: async (error) => {
      setNotice(getErrorMessage(error));
      if (
        isAxiosError<{ code?: string }>(error) &&
        error.response?.data?.code ===
          "SHIPPING_PACKAGING_PROFILE_REVISION_CONFLICT"
      ) {
        await queryClient.invalidateQueries({
          queryKey: ["admin-shipping-packaging-profiles"],
        });
      }
    },
  });
  const verifyMutation = useMutation({
    mutationFn: async (profile: ShippingPackagingProfile) =>
      verifyShippingPackagingProfile(profile._id, profile.revision),
    onSuccess: async (profile) => {
      setEditing(profile);
      setForm(profileToForm(profile));
      setNotice(`Profile ${profile.code} is verified at revision ${profile.revision}.`);
      await queryClient.invalidateQueries({
        queryKey: ["admin-shipping-packaging-profiles"],
      });
    },
    onError: async (error) => {
      setNotice(getErrorMessage(error));
      await queryClient.invalidateQueries({
        queryKey: ["admin-shipping-packaging-profiles"],
      });
    },
  });

  const updateForm = <K extends keyof typeof emptyForm>(
    key: K,
    value: (typeof emptyForm)[K]
  ) => setForm((current) => ({ ...current, [key]: value }));

  const submitProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("");
    saveMutation.mutate({ input: formToInput(form), profile: editing });
  };

  const beginCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm });
    setNotice("");
    saveMutation.reset();
    verifyMutation.reset();
  };

  const beginEdit = (profile: ShippingPackagingProfile) => {
    setEditing(profile);
    setForm(profileToForm(profile));
    setNotice("");
    saveMutation.reset();
    verifyMutation.reset();
  };

  const verify = (profile: ShippingPackagingProfile) => {
    if (
      !window.confirm(
        `Confirm that profile ${profile.code} has been physically measured and its warehouse, fit, weight, rotation, and stacking rules are correct.`
      )
    ) {
      return;
    }
    verifyMutation.mutate(profile);
  };

  const records = profileQuery.data?.records ?? [];
  const totalPages = profileQuery.data?.pagination.totalPages ?? 0;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-white">
            Packaging profiles
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-gray-400">
            Profiles are configuration only; they do not track packaging stock.
            New and edited profiles remain ineligible until explicitly verified.
          </p>
        </div>
        <button
          type="button"
          onClick={beginCreate}
          className="min-h-11 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white hover:bg-violet-500"
        >
          Create profile
        </button>
      </header>

      {notice && (
        <p role="status" className="rounded-lg border border-white/10 p-3 text-sm text-gray-200">
          {notice}
        </p>
      )}

      <form
        onSubmit={submitProfile}
        className="space-y-4 rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-6"
      >
        <h3 className="font-medium text-white">
          {editing ? `Edit ${editing.code}` : "New packaging profile"}
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="text-xs text-gray-400">
            Profile code
            <input
              aria-label="Profile code"
              required
              maxLength={48}
              value={form.code}
              onChange={(event) =>
                updateForm("code", event.target.value.toUpperCase())
              }
              className="product-input mt-1"
            />
          </label>
          <label className="text-xs text-gray-400">
            Name
            <input
              aria-label="Profile name"
              required
              maxLength={120}
              value={form.name}
              onChange={(event) => updateForm("name", event.target.value)}
              className="product-input mt-1"
            />
          </label>
          <label className="text-xs text-gray-400">
            Packaging type
            <select
              aria-label="Packaging type"
              value={form.type}
              onChange={(event) =>
                updateForm("type", event.target.value as PackagingProfileType)
              }
              className="product-input mt-1"
            >
              <option value="carton">Carton</option>
              <option value="courier_bag">Courier bag</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="text-xs text-gray-400">
            Empty packaging weight (g)
            <input
              aria-label="Empty packaging weight (g)"
              type="number"
              min="0.001"
              step="0.001"
              required
              value={form.emptyWeightGrams}
              onChange={(event) =>
                updateForm("emptyWeightGrams", event.target.value)
              }
              className="product-input mt-1"
            />
          </label>
          <label className="text-xs text-gray-400">
            Maximum payload weight (g)
            <input
              aria-label="Maximum payload weight (g)"
              type="number"
              min="0.001"
              step="1"
              required
              value={form.payloadWeightGrams}
              onChange={(event) =>
                updateForm("payloadWeightGrams", event.target.value)
              }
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
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="text-xs text-gray-400">
              {label}
              <input
                aria-label={label}
                type="number"
                min="0.01"
                step="0.01"
                required
                value={form[key]}
                onChange={(event) => updateForm(key, event.target.value)}
                className="product-input mt-1"
              />
            </label>
          ))}
          <label className="text-xs text-gray-400">
            Rotation permitted by packaging
            <select
              aria-label="Profile rotation policy"
              value={form.rotationPolicy}
              onChange={(event) =>
                updateForm(
                  "rotationPolicy",
                  event.target.value as typeof form.rotationPolicy
                )
              }
              className="product-input mt-1"
            >
              <option value="fixed">Fixed orientation</option>
              <option value="base">Base rotation only</option>
              <option value="any_orthogonal">Any 90-degree orientation</option>
            </select>
          </label>
          <label className="text-xs text-gray-400 sm:col-span-2">
            Compatible packing classes (comma separated)
            <input
              aria-label="Compatible packing classes"
              value={form.compatibleClasses}
              onChange={(event) =>
                updateForm("compatibleClasses", event.target.value)
              }
              placeholder="Leave empty for single-item use only"
              className="product-input mt-1"
            />
          </label>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-gray-300">
            Warehouse availability
          </legend>
          {warehousesQuery.isLoading ? (
            <p className="text-sm text-gray-400">Loading warehouses...</p>
          ) : warehousesQuery.isError ? (
            <p role="alert" className="text-sm text-red-300">
              Active warehouses could not be loaded.
            </p>
          ) : warehouses.length === 0 ? (
            <p className="text-sm text-amber-300">
              No active warehouses are available for this profile.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {warehouses.map((warehouse) => (
                <label
                  key={warehouse._id}
                  className="flex items-center gap-2 rounded-lg border border-white/10 p-3 text-sm text-gray-300"
                >
                  <input
                    type="checkbox"
                    checked={form.warehouseIds.includes(warehouse._id)}
                    onChange={(event) =>
                      updateForm(
                        "warehouseIds",
                        event.target.checked
                          ? [...form.warehouseIds, warehouse._id]
                          : form.warehouseIds.filter(
                              (id) => id !== warehouse._id
                            )
                      )
                    }
                    className="h-4 w-4 accent-violet-600"
                  />
                  {warehouse.name} ({warehouse.code})
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <label className="flex items-center gap-2 text-sm text-gray-300">
            <input
              type="checkbox"
              checked={form.allowSingleItemPacking}
              onChange={(event) =>
                updateForm("allowSingleItemPacking", event.target.checked)
              }
              className="h-4 w-4 accent-violet-600"
            />
            Allow a single sellable unit to use this profile
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-300">
            <input
              type="checkbox"
              checked={form.stackingAllowed}
              onChange={(event) =>
                updateForm("stackingAllowed", event.target.checked)
              }
              className="h-4 w-4 accent-violet-600"
            />
            Allow stacking inside this package
          </label>
        </div>
        <p className="text-xs text-gray-400">
          Internal dimensions are usable space. External dimensions must
          describe the verified shipped package. Empty weight is converted from
          grams to kilograms for storage.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={saveMutation.isPending || warehouses.length === 0}
            className="min-h-11 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-50"
          >
            {saveMutation.isPending ? "Saving..." : "Save profile"}
          </button>
          {editing && (
            <button
              type="button"
              onClick={() => verify(editing)}
              disabled={
                verifyMutation.isPending ||
                editing.verificationStatus === "verified"
              }
              className="min-h-11 rounded-lg border border-emerald-500/30 px-4 text-sm text-emerald-200 hover:bg-emerald-500/10 disabled:opacity-50"
            >
              {verifyMutation.isPending
                ? "Verifying..."
                : editing.verificationStatus === "verified"
                  ? "Profile verified"
                  : "Verify physical profile"}
            </button>
          )}
          <button
            type="button"
            onClick={beginCreate}
            className="min-h-11 rounded-lg border border-white/10 px-4 text-sm text-gray-300 hover:bg-white/5"
          >
            Clear form
          </button>
        </div>
      </form>

      <section className="space-y-3 rounded-2xl border border-white/10 bg-slate-900/60 p-4 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="text-xs text-gray-400">
            Search profiles
            <input
              aria-label="Search profiles"
              type="search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              className="product-input mt-1"
            />
          </label>
          <label className="text-xs text-gray-400">
            Status
            <select
              aria-label="Profile status filter"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as typeof status);
                setProfilePage(1);
              }}
              className="product-input mt-1"
            >
              <option value="all">All profiles</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="verified">Verified</option>
              <option value="unverified">Needs verification</option>
            </select>
          </label>
          <label className="text-xs text-gray-400">
            Type
            <select
              aria-label="Profile type filter"
              value={type}
              onChange={(event) => {
                setType(event.target.value as PackagingProfileType | "");
                setProfilePage(1);
              }}
              className="product-input mt-1"
            >
              <option value="">All types</option>
              <option value="carton">Carton</option>
              <option value="courier_bag">Courier bag</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="text-xs text-gray-400">
            Warehouse
            <select
              aria-label="Warehouse profile filter"
              value={warehouseFilter}
              onChange={(event) => {
                setWarehouseFilter(event.target.value);
                setProfilePage(1);
              }}
              className="product-input mt-1"
            >
              <option value="">All warehouses</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse._id} value={warehouse._id}>
                  {warehouse.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {profileQuery.isLoading ? (
          <p className="text-sm text-gray-400">Loading packaging profiles...</p>
        ) : profileQuery.isError ? (
          <div className="space-y-2 text-sm text-red-300">
            <p>
              {getErrorMessage(profileQuery.error)}
            </p>
            <button
              type="button"
              onClick={() => void profileQuery.refetch()}
              className="min-h-10 rounded-lg border border-white/10 px-3 text-gray-200"
            >
              Retry
            </button>
          </div>
        ) : records.length === 0 ? (
          <p className="text-sm text-gray-400">
            No profiles match these filters. Creating and verifying profiles is
            an administrator action; none are seeded automatically.
          </p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {records.map((profile) => (
              <article
                key={profile._id}
                className="space-y-3 rounded-xl border border-white/10 p-4"
                data-testid="shipping-packaging-profile"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h3 className="font-medium text-white">
                      {profile.name} ({profile.code})
                    </h3>
                    <p className="text-xs capitalize text-gray-400">
                      {profile.type.replace("_", " ")} · revision{" "}
                      {profile.revision}
                    </p>
                  </div>
                  <span
                    className={`w-fit rounded-full border px-2.5 py-1 text-xs ${
                      profile.verificationStatus === "verified"
                        ? "border-emerald-500/30 text-emerald-300"
                        : "border-amber-500/30 text-amber-200"
                    }`}
                  >
                    {profile.verificationStatus}
                    {profile.isActive ? " · active" : " · inactive"}
                  </span>
                </div>
                <p className="break-words text-xs text-gray-300">
                  Internal: {profile.internalDimensionsCm.lengthCm} ×{" "}
                  {profile.internalDimensionsCm.widthCm} ×{" "}
                  {profile.internalDimensionsCm.heightCm} cm · External:{" "}
                  {profile.externalDimensionsCm.lengthCm} ×{" "}
                  {profile.externalDimensionsCm.widthCm} ×{" "}
                  {profile.externalDimensionsCm.heightCm} cm
                </p>
                <p className="break-words text-xs text-gray-400">
                  Tare: {profile.emptyPackagingWeightKg * 1000} g · Payload:{" "}
                  {profile.maxPayloadWeightKg * 1000} g · Warehouses:{" "}
                  {profile.warehouseIds
                    .map((id) => warehouseNames.get(id) || id)
                    .join(", ")}
                </p>
                <p className="break-words text-xs text-gray-400">
                  Classes:{" "}
                  {profile.compatiblePackingClasses.join(", ") || "single-item only"}{" "}
                  · Rotation: {profile.rotationPolicy.replace("_", " ")} ·
                  Stacking: {profile.stackingAllowed ? "allowed by profile" : "not allowed"}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => beginEdit(profile)}
                    className="min-h-10 rounded-lg border border-white/10 px-3 text-sm text-gray-200 hover:bg-white/5"
                  >
                    Edit
                  </button>
                  {profile.verificationStatus !== "verified" && (
                    <button
                      type="button"
                      onClick={() => verify(profile)}
                      className="min-h-10 rounded-lg border border-emerald-500/30 px-3 text-sm text-emerald-200 hover:bg-emerald-500/10"
                    >
                      Verify
                    </button>
                  )}
                  {profile.isActive ? (
                    <button
                      type="button"
                      onClick={() => {
                        const nextForm = {
                          ...profileToForm(profile),
                          isActive: false,
                        };
                        setEditing(profile);
                        setForm(nextForm);
                        setNotice("");
                        saveMutation.mutate({
                          input: formToInput(nextForm),
                          profile,
                        });
                      }}
                      disabled={saveMutation.isPending}
                      className="min-h-10 rounded-lg border border-white/10 px-3 text-sm text-gray-200 hover:bg-white/5"
                    >
                      Deactivate
                    </button>
                  ) : profile.verificationStatus === "verified" ? (
                    <button
                      type="button"
                      onClick={() => {
                        const nextForm = {
                          ...profileToForm(profile),
                          isActive: true,
                        };
                        setEditing(profile);
                        setForm(nextForm);
                        setNotice("");
                        saveMutation.mutate({
                          input: formToInput(nextForm),
                          profile,
                        });
                      }}
                      disabled={saveMutation.isPending}
                      className="min-h-10 rounded-lg border border-white/10 px-3 text-sm text-gray-200 hover:bg-white/5"
                    >
                      Activate
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      title="Verify this profile before activation."
                      className="min-h-10 cursor-not-allowed rounded-lg border border-white/10 px-3 text-sm text-gray-500"
                    >
                      Verify to activate
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 text-sm text-gray-300">
          <span>
            Page {profilePage} of {totalPages || 1}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={profilePage <= 1}
              onClick={() => setProfilePage((page) => page - 1)}
              className="min-h-10 rounded-lg border border-white/10 px-3 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={!totalPages || profilePage >= totalPages}
              onClick={() => setProfilePage((page) => page + 1)}
              className="min-h-10 rounded-lg border border-white/10 px-3 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

export default ShippingPackagingProfilesPanel;
