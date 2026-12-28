import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { isAxiosError } from "axios";
import {
  FiEdit2,
  FiMapPin,
  FiPackage,
  FiPlus,
  FiSearch,
  FiTrash2,
} from "react-icons/fi";
import {
  useAdminWarehouses,
  useCreateAdminWarehouse,
  useUpdateAdminWarehouse,
  useDeleteAdminWarehouse,
} from "../../hooks/useAdminWarehouses";
import type {
  AdminWarehouse,
  WarehouseInput,
} from "../../api/adminWarehouseApi";
import { getWarehouseDeletionPreview } from "../../api/adminWarehouseApi";

const EMPTY_WAREHOUSE: WarehouseInput = {
  name: "",
  code: "",
  contactPerson: "",
  phone: "",
  email: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  postalCode: "",
  country: "India",
  delhiveryPickupLocationName: "",
  delhiveryPickupLocationVerified: false,
  isActive: true,
};

const PAGE_SIZE = 20;

function getErrorMessage(error: unknown) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message ?? "Unable to save warehouse.";
  }
  return error instanceof Error ? error.message : "Unable to save warehouse.";
}

function WarehouseForm({
  initialValue,
  isSaving,
  onClose,
  onSubmit,
}: {
  initialValue: WarehouseInput;
  isSaving: boolean;
  onClose: () => void;
  onSubmit: (input: WarehouseInput) => Promise<void>;
}) {
  const [form, setForm] = useState(initialValue);
  const [error, setError] = useState("");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    try {
      await onSubmit(form);
    } catch (submitError) {
      setError(getErrorMessage(submitError));
    }
  };

  const updateText = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
  };

  const fields: Array<{
    name: Exclude<
      keyof WarehouseInput,
      "isActive" | "delhiveryPickupLocationVerified"
    >;
    label: string;
    required?: boolean;
    wide?: boolean;
    type?: string;
  }> = [
    { name: "name", label: "Warehouse name", required: true },
    { name: "code", label: "Unique code", required: true },
    { name: "contactPerson", label: "Contact person", required: true },
    { name: "phone", label: "Phone number", required: true, type: "tel" },
    { name: "email", label: "Email (optional)", type: "email" },
    { name: "addressLine1", label: "Address line 1", required: true, wide: true },
    { name: "addressLine2", label: "Address line 2", wide: true },
    { name: "city", label: "City", required: true },
    { name: "state", label: "State", required: true },
    { name: "postalCode", label: "PIN code", required: true },
    { name: "country", label: "Country", required: true },
    {
      name: "delhiveryPickupLocationName",
      label: "Exact Delhivery registered pickup location name",
      wide: true,
    },
  ];

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6">
      <form
        onSubmit={handleSubmit}
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 p-5 shadow-2xl sm:p-7"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-white">
              {initialValue.name ? "Edit warehouse" : "Create warehouse"}
            </h2>
            <p className="mt-1 text-sm text-gray-400">
              Enter the complete pickup address and warehouse contact details.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close warehouse form"
            className="rounded-lg border border-white/10 px-3 py-1 text-gray-300 hover:bg-white/5"
          >
            ×
          </button>
        </div>

        <div className="mt-4 rounded-lg border border-white/10 p-3">
          <label className="flex items-start gap-3 text-sm text-gray-300">
            <input
              type="checkbox"
              checked={form.delhiveryPickupLocationVerified}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  delhiveryPickupLocationVerified: event.target.checked,
                }))
              }
              className="mt-1 accent-violet-500"
            />
            <span>
              I independently checked this exact pickup location name against
              the Delhivery account. This records my administrator attestation;
              the system does not perform live provider verification.
            </span>
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map((field) => (
            <label
              key={field.name}
              className={`text-sm text-gray-300 ${field.wide ? "sm:col-span-2" : ""}`}
            >
              {field.label}
              <input
                name={field.name}
                type={field.type ?? "text"}
                value={form[field.name]}
                required={field.required}
                maxLength={
                  field.name === "code"
                    ? 32
                    : field.name === "delhiveryPickupLocationName"
                      ? 120
                      : 200
                }
                onChange={updateText}
                className="mt-1.5 w-full rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-white outline-none focus:border-violet-500"
              />
            </label>
          ))}
        </div>

        {error && (
          <p role="alert" className="mt-4 text-sm text-red-300">
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="rounded-lg border border-white/10 px-4 py-2 text-sm text-gray-300 hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
          >
            {isSaving ? "Saving…" : "Save warehouse"}
          </button>
        </div>
      </form>
    </div>
  );
}

function WarehouseCard({
  warehouse,
  onEdit,
  onToggle,
  onInventory,
  onDelete,
}: {
  warehouse: AdminWarehouse;
  onEdit: () => void;
  onToggle: () => void;
  onInventory: () => void;
  onDelete: () => void;
}) {
  return (
    <article className="rounded-xl border border-white/10 bg-slate-900/70 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-base font-semibold text-white">
              {warehouse.name}
            </h2>
            <span className="rounded-md bg-violet-500/10 px-2 py-0.5 text-xs font-medium text-violet-300">
              {warehouse.code}
            </span>
          </div>
          <p className="mt-1 text-sm text-gray-400">
            {warehouse.contactPerson} · {warehouse.phone}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
            warehouse.isActive
              ? "bg-emerald-500/10 text-emerald-300"
              : "bg-gray-500/15 text-gray-300"
          }`}
        >
          {warehouse.isActive ? "Active" : "Inactive"}
        </span>
      </div>

      <p className="mt-4 flex gap-2 text-sm leading-6 text-gray-300">
        <FiMapPin className="mt-1 shrink-0 text-gray-500" />
        <span>
          {warehouse.addressLine1}
          {warehouse.addressLine2 ? `, ${warehouse.addressLine2}` : ""}
          {`, ${warehouse.city}, ${warehouse.state} ${warehouse.postalCode}, ${warehouse.country}`}
        </span>
      </p>

      <div className="mt-3 rounded-lg border border-white/5 bg-slate-950/40 p-3 text-sm">
        <p className="text-xs uppercase tracking-wide text-gray-500">
          Delhivery pickup location
        </p>
        <p className="mt-1 break-words text-gray-200">
          {warehouse.delhiveryPickupLocationName || "Not configured"}
        </p>
        <p className="mt-1 text-xs text-gray-400">
          {warehouse.delhiveryPickupLocationReviewRequiredAt
            ? "Administrator review required after provider rejection"
            : warehouse.delhiveryPickupLocationVerifiedAt
              ? "Administrator-attested; not live provider-verified"
            : warehouse.delhiveryPickupLocationName
              ? "Not verified"
              : "Missing"}
        </p>
        {warehouse.delhiveryPickupLocationReviewRequiredAt && (
          <p role="alert" className="mt-2 text-xs text-amber-200">
            Check the exact pickup name in Delhivery before re-attesting. A
            saved verification timestamp does not confirm the provider mapping.
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-white/5 pt-4">
        <button
          type="button"
          onClick={onInventory}
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-200 hover:bg-white/5"
        >
          <FiPackage /> View inventory
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-gray-200 hover:bg-white/5"
        >
          <FiEdit2 /> Edit
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="rounded-lg px-3 py-2 text-sm text-red-300 hover:bg-red-500/10"
        >
          <FiTrash2 /> Archive
        </button>
        <button
          type="button"
          onClick={onToggle}
          className={`rounded-lg px-3 py-2 text-sm ${
            warehouse.isActive
              ? "text-amber-300 hover:bg-amber-500/10"
              : "text-emerald-300 hover:bg-emerald-500/10"
          }`}
        >
          {warehouse.isActive ? "Deactivate" : "Activate"}
        </button>
      </div>
    </article>
  );
}

function AdminWarehousesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const createRequested = searchParams.get("create") === "true";
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("all");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<AdminWarehouse | null>(null);
  const [isCreatingState, setIsCreatingState] = useState(false);
  const isCreating = isCreatingState || createRequested;
  const setIsCreating = setIsCreatingState;
  const [pageError, setPageError] = useState("");
  const query = useAdminWarehouses({
    search: debouncedSearch,
    status,
    page,
    limit: PAGE_SIZE,
  });
  const createMutation = useCreateAdminWarehouse();
  const updateMutation = useUpdateAdminWarehouse();
  const deleteMutation = useDeleteAdminWarehouse();
  const warehouses = query.data?.data ?? [];
  const pagination = query.data?.pagination;

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      250
    );
    return () => window.clearTimeout(timer);
  }, [search]);

  const saveWarehouse = async (input: WarehouseInput) => {
    setPageError("");
    if (editing) {
      await updateMutation.mutateAsync({ id: editing._id, input });
    } else {
      await createMutation.mutateAsync(input);
      setPage(1);
    }
    setEditing(null);
    setIsCreating(false);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("create");
        return next;
      },
      { replace: true }
    );
  };

  const toggleWarehouse = async (warehouse: AdminWarehouse) => {
    const action = warehouse.isActive ? "deactivate" : "activate";
    if (
      !window.confirm(
        `${action[0].toUpperCase()}${action.slice(1)} ${warehouse.name}? Stock in an inactive warehouse will not be available for new orders.`
      )
    ) {
      return;
    }
    setPageError("");
    try {
      await updateMutation.mutateAsync({
        id: warehouse._id,
        input: { isActive: !warehouse.isActive },
      });
    } catch (error) {
      setPageError(getErrorMessage(error));
    }
  };

  const deleteWarehouse = async (warehouse: AdminWarehouse) => {
    setPageError("");
    try {
      const preview = await getWarehouseDeletionPreview(warehouse._id);
      const dependencyText = [
        preview.stockUnits ? `${preview.stockUnits} stock units` : "",
        preview.activeReservations.length ? "active reservations" : "",
        preview.unresolvedOrders.length ? "pending fulfillment" : "",
        preview.activeShipments.length ? "existing shipments" : "",
        preview.packagingProfiles.length ? "packaging profile assignments" : "",
      ].filter(Boolean).join(", ");
      if (preview.blocked) {
        setPageError(
          `Warehouse cannot be deleted or archived. Remove dependencies: ${dependencyText}.`
        );
        return;
      }
      if (!window.confirm(
        `Archive ${warehouse.name}? This removes the warehouse from active use without deleting historical shipment snapshots or inventory audit records.`
      )) {
        return;
      }
      await deleteMutation.mutateAsync(warehouse._id);
    } catch (error) {
      setPageError(getErrorMessage(error));
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Warehouses</h1>
          <p className="mt-1 text-sm text-gray-400">
            Manage fulfilment locations and their pickup addresses.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setIsCreating(true);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500"
        >
          <FiPlus /> Add warehouse
        </button>
      </header>

      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search name, code, contact or city"
            className="w-full rounded-lg border border-white/10 bg-slate-900 py-2.5 pl-10 pr-3 text-sm text-white outline-none focus:border-violet-500"
          />
        </label>
        <select
          value={status}
          onChange={(event) =>
            {
              setStatus(event.target.value as typeof status);
              setPage(1);
            }
          }
          className="rounded-lg border border-white/10 bg-slate-900 px-3 py-2.5 text-sm text-white outline-none"
        >
          <option value="all">All warehouses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {pageError && (
        <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">
          {pageError}
        </p>
      )}
      {query.isError && (
        <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">
          Unable to load warehouses. Please try again.
        </p>
      )}
      {query.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => (
            <div
              key={index}
              className="h-52 animate-pulse rounded-xl border border-white/5 bg-slate-900/60"
            />
          ))}
        </div>
      ) : warehouses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 bg-slate-900/40 px-6 py-14 text-center">
          <FiPackage className="mx-auto text-3xl text-gray-500" />
          <h2 className="mt-3 font-semibold text-white">
            {search || status !== "all"
              ? "No warehouses match these filters"
              : "No warehouses yet"}
          </h2>
          <p className="mt-1 text-sm text-gray-400">
            Create a real warehouse address before assigning product stock.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {warehouses.map((warehouse) => (
            <WarehouseCard
              key={warehouse._id}
              warehouse={warehouse}
              onEdit={() => setEditing(warehouse)}
              onToggle={() => void toggleWarehouse(warehouse)}
              onInventory={() =>
                navigate(`/admin/inventory?warehouseId=${warehouse._id}`)
              }
              onDelete={() => void deleteWarehouse(warehouse)}
            />
          ))}
        </div>
      )}

      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-white/10 pt-4 text-sm text-gray-400">
          <span>
            {pagination.total} warehouses · page {page} of{" "}
            {pagination.totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((current) => current - 1)}
              className="rounded-lg border border-white/10 px-3 py-2 text-gray-200 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((current) => current + 1)}
              className="rounded-lg border border-white/10 px-3 py-2 text-gray-200 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {(isCreating || editing) && (
        <WarehouseForm
          initialValue={
            editing
              ? {
                  name: editing.name,
                  code: editing.code,
                  contactPerson: editing.contactPerson,
                  phone: editing.phone,
                  email: editing.email ?? "",
                  addressLine1: editing.addressLine1,
                  addressLine2: editing.addressLine2 ?? "",
                  city: editing.city,
                  state: editing.state,
                  postalCode: editing.postalCode,
                  country: editing.country,
                  delhiveryPickupLocationName:
                    editing.delhiveryPickupLocationName ?? "",
                  delhiveryPickupLocationVerified:
                    !editing.delhiveryPickupLocationReviewRequiredAt &&
                    Boolean(
                      editing.delhiveryPickupLocationVerifiedAt &&
                        editing.delhiveryPickupLocationVerifiedBy
                    ),
                  isActive: editing.isActive,
                }
              : EMPTY_WAREHOUSE
          }
          isSaving={createMutation.isPending || updateMutation.isPending}
          onClose={() => {
            setIsCreating(false);
            setEditing(null);
            setSearchParams(
              (current) => {
                const next = new URLSearchParams(current);
                next.delete("create");
                return next;
              },
              { replace: true }
            );
          }}
          onSubmit={saveWarehouse}
        />
      )}
    </div>
  );
}

export default AdminWarehousesPage;
