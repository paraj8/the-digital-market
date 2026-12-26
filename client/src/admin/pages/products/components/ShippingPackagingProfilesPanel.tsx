import { isAxiosError } from "axios";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  AlertTriangle,
  Box,
  CheckCircle2,
  Copy,
  Edit3,
  Layers3,
  Mail,
  PackagePlus,
  Ruler,
  Scale,
  Search,
  Star,
  Trash2,
  Warehouse,
  X,
  XCircle,
} from "lucide-react";
import {
  archiveShippingPackagingProfile,
  createShippingPackagingProfile,
  deleteShippingPackagingProfile,
  duplicateShippingPackagingProfile,
  getAssignedPackagingProducts,
  getShippingPackagingPolybagPresets,
  getShippingPackagingProfiles,
  reassignShippingPackagingProduct,
  setDefaultShippingPackagingProfile,
  updateShippingPackagingProfile,
  verifyShippingPackagingProfile,
  type PackingRotationPolicy,
  type PackagingProfileType,
  type PolybagPresetKey,
  type ShippingPackagingProfile,
  type ShippingPackagingProfileInput,
} from "../../../api/shippingPackagingProfileApi";
import { useAllActiveAdminWarehouses } from "../../../hooks/useAdminWarehouses";
import {
  isPackingClassValue,
  PACKING_CLASSES,
} from "../../../../shared/packingClasses";
import { STANDARD_POLYBAG_PRESETS } from "../../../../shared/polybagPresets";

const PAGE_SIZE = 20;

const emptyForm = {
  code: "",
  name: "",
  type: "courier_bag" as PackagingProfileType,
  geometry: "rigid" as "rigid" | "flexible_bag",
  polybagPresetKey: "6x8" as PolybagPresetKey | "",
  nominalLength: "",
  nominalWidth: "",
  internalLength: "",
  internalWidth: "",
  internalHeight: "",
  externalLength: "",
  externalWidth: "",
  externalHeight: "",
  usableOpeningWidth: "",
  usableBagLength: "",
  sealingAllowance: "",
  maximumFillThickness: "",
  maximumGirth: "",
  externalAllowanceLength: "",
  externalAllowanceWidth: "",
  externalAllowanceHeight: "",
  emptyWeightGrams: "",
  payloadWeightGrams: "",
  warehouseIds: [] as string[],
  compatibleClasses: [] as string[],
  allowSingleItemPacking: true,
  rotationPolicy: "fixed" as PackingRotationPolicy,
  stackingAllowed: false,
  isActive: false,
  isDefaultForSize: false,
};

const getErrorMessage = (error: unknown) =>
  isAxiosError<{ message?: string }>(error)
    ? error.response?.data?.message ?? "The packaging profile operation failed."
    : error instanceof Error
      ? error.message
      : "The packaging profile operation failed.";

const exactGrams = (kg: number | null | undefined) => {
  if (kg === null || kg === undefined) return "";
  if (!Number.isFinite(kg)) return "";
  const grams = kg * 1000;
  return Number.isInteger(grams)
    ? String(grams)
    : String(Number(grams.toFixed(3)));
};

const optionalFormNumber = (value: string) =>
  value.trim() ? Number(value) : undefined;
const formValue = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);
const formatCm = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : `${value} cm`;

const slugCode = (name: string) =>
  name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "PACKAGE";
let suggestedCodeSequence = 0;
const uniqueSuggestedCode = (name: string) => {
  suggestedCodeSequence += 1;
  const base = slugCode(name).slice(0, 30);
  return `${base}-${Date.now().toString(36).toUpperCase()}-${suggestedCodeSequence}`;
};

type ProfileFormSource = Pick<
  ShippingPackagingProfile,
  | "code"
  | "name"
  | "type"
  | "geometry"
  | "nominalSizePresetKey"
  | "nominalDimensionsCm"
  | "internalDimensionsCm"
  | "externalDimensionsCm"
  | "flexibleBagConstraints"
  | "emptyPackagingWeightKg"
  | "maxPayloadWeightKg"
  | "warehouseIds"
  | "compatiblePackingClasses"
  | "isDefaultForSize"
  | "allowSingleItemPacking"
  | "rotationPolicy"
  | "stackingAllowed"
  | "isActive"
>;

const profileToForm = (profile: ProfileFormSource): typeof emptyForm => ({
  code: profile.code,
  name: profile.name,
  type: profile.type,
  geometry: profile.geometry ?? "rigid",
  polybagPresetKey: profile.nominalSizePresetKey ?? "",
  nominalLength: formValue(profile.nominalDimensionsCm?.lengthCm),
  nominalWidth: formValue(profile.nominalDimensionsCm?.widthCm),
  internalLength: formValue(profile.internalDimensionsCm?.lengthCm),
  internalWidth: formValue(profile.internalDimensionsCm?.widthCm),
  internalHeight: formValue(profile.internalDimensionsCm?.heightCm),
  externalLength: formValue(profile.externalDimensionsCm?.lengthCm),
  externalWidth: formValue(profile.externalDimensionsCm?.widthCm),
  externalHeight: formValue(profile.externalDimensionsCm?.heightCm),
  usableOpeningWidth: String(
    profile.flexibleBagConstraints?.usableOpeningWidthCm ?? ""
  ),
  usableBagLength: String(
    profile.flexibleBagConstraints?.usableBagLengthCm ?? ""
  ),
  sealingAllowance: String(
    profile.flexibleBagConstraints?.sealingAllowanceCm ?? ""
  ),
  maximumFillThickness: String(
    profile.flexibleBagConstraints?.maximumFillThicknessCm ?? ""
  ),
  maximumGirth: String(
    profile.flexibleBagConstraints?.maximumGirthCm ?? ""
  ),
  externalAllowanceLength: String(
    profile.flexibleBagConstraints?.externalDimensionAllowanceCm?.lengthCm
      ?? ""
  ),
  externalAllowanceWidth: String(
    profile.flexibleBagConstraints?.externalDimensionAllowanceCm?.widthCm
      ?? ""
  ),
  externalAllowanceHeight: String(
    profile.flexibleBagConstraints?.externalDimensionAllowanceCm?.heightCm
      ?? ""
  ),
  emptyWeightGrams:
    profile.emptyPackagingWeightKg == null
      ? ""
      : exactGrams(profile.emptyPackagingWeightKg),
  payloadWeightGrams:
    profile.maxPayloadWeightKg == null
      ? ""
      : exactGrams(profile.maxPayloadWeightKg),
  warehouseIds: profile.warehouseIds,
  compatibleClasses: [...profile.compatiblePackingClasses],
  allowSingleItemPacking: profile.allowSingleItemPacking,
  rotationPolicy: profile.rotationPolicy,
  stackingAllowed: profile.stackingAllowed,
  isActive: profile.isActive,
  isDefaultForSize: profile.isDefaultForSize,
});

const measuredFields = [
  "nominalLength",
  "nominalWidth",
  "internalLength",
  "internalWidth",
  "internalHeight",
  "externalLength",
  "externalWidth",
  "externalHeight",
  "usableOpeningWidth",
  "usableBagLength",
  "sealingAllowance",
  "maximumFillThickness",
  "maximumGirth",
  "externalAllowanceLength",
  "externalAllowanceWidth",
  "externalAllowanceHeight",
  "emptyWeightGrams",
  "payloadWeightGrams",
] as const satisfies readonly (keyof typeof emptyForm)[];
const verificationRelevantFields = new Set<string>([
  ...measuredFields,
  "warehouseIds",
  "compatibleClasses",
  "allowSingleItemPacking",
  "rotationPolicy",
  "stackingAllowed",
]);

type ProfileForm = typeof emptyForm;
type ProfileFormField = keyof ProfileForm;

const measuredValuesWouldBeReplaced = (
  current: ProfileForm,
  next: ProfileForm,
  includeNominalDimensions = true
) =>
  measuredFields.some(
    (key) =>
      (includeNominalDimensions ||
        (key !== "nominalLength" && key !== "nominalWidth")) &&
      String(current[key]).trim() !== "" &&
      current[key] !== next[key]
  );

const formToInput = (
  form: typeof emptyForm
): ShippingPackagingProfileInput => {
  return {
    code: form.code.trim().toUpperCase(),
    name: form.name.trim(),
    type: form.type,
    geometry: form.geometry,
    nominalSizePresetKey: form.polybagPresetKey || null,
    ...(form.nominalLength.trim() || form.nominalWidth.trim()
      ? {
          nominalDimensionsCm: {
            lengthCm: optionalFormNumber(form.nominalLength),
            widthCm: optionalFormNumber(form.nominalWidth),
          },
        }
      : {}),
    ...(form.geometry === "flexible_bag"
      ? {
          flexibleBagConstraints: {
            usableOpeningWidthCm: optionalFormNumber(form.usableOpeningWidth),
            usableBagLengthCm: optionalFormNumber(form.usableBagLength),
            sealingAllowanceCm: optionalFormNumber(form.sealingAllowance),
            maximumFillThicknessCm: optionalFormNumber(form.maximumFillThickness),
            maximumGirthCm: optionalFormNumber(form.maximumGirth),
            externalDimensionAllowanceCm: {
              lengthCm: optionalFormNumber(form.externalAllowanceLength),
              widthCm: optionalFormNumber(form.externalAllowanceWidth),
              heightCm: optionalFormNumber(form.externalAllowanceHeight),
            },
          },
        }
      : {}),
    ...(form.geometry === "rigid"
      ? {
          internalDimensionsCm: {
          lengthCm: optionalFormNumber(form.internalLength),
          widthCm: optionalFormNumber(form.internalWidth),
          heightCm: optionalFormNumber(form.internalHeight),
          },
          externalDimensionsCm: {
            lengthCm: optionalFormNumber(form.externalLength),
            widthCm: optionalFormNumber(form.externalWidth),
            heightCm: optionalFormNumber(form.externalHeight),
          },
        }
      : {}),
    emptyPackagingWeightGrams: optionalFormNumber(form.emptyWeightGrams),
    maxPayloadWeightGrams: optionalFormNumber(form.payloadWeightGrams),
    warehouseIds: form.warehouseIds,
    compatiblePackingClasses: form.compatibleClasses,
    allowSingleItemPacking: form.allowSingleItemPacking,
    rotationPolicy: form.rotationPolicy,
    stackingAllowed: form.stackingAllowed,
    isActive: form.isActive,
    isDefaultForSize: form.isDefaultForSize,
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

function ShippingPackagingProfilesPanel({
  isProductEditorOpen = false,
  assignedProfileCode,
  onOpenAssignedProducts,
  onCloseAssignedProducts,
  onOpenProductEditor,
}: {
  isProductEditorOpen?: boolean;
  assignedProfileCode?: string | null;
  onOpenAssignedProducts?: (profileCode: string) => void;
  onCloseAssignedProducts?: () => void;
  onOpenProductEditor?: (productId: string) => void;
}) {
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
  const [typeDrafts, setTypeDrafts] = useState<
    Partial<Record<PackagingProfileType, ProfileForm>>
  >({});
  const [nameCustomized, setNameCustomized] = useState(false);
  const [codeCustomized, setCodeCustomized] = useState(false);
  const [editorChanged, setEditorChanged] = useState(false);
  const [formErrors, setFormErrors] = useState<
    Partial<Record<ProfileFormField, string>>
  >({});
  const [editorConfirmation, setEditorConfirmation] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    action: () => void;
  } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [localViewingAssignments, setLocalViewingAssignments] =
    useState<ShippingPackagingProfile | null>(null);
  const [assignedPage, setAssignedPage] = useState(1);
  const [assignedSearchDraft, setAssignedSearchDraft] = useState("");
  const [assignedSearch, setAssignedSearch] = useState("");
  const [assignmentTargets, setAssignmentTargets] =
    useState<Record<string, string>>({});
  const [deleting, setDeleting] =
    useState<ShippingPackagingProfile | null>(null);
  const [replacementDefaultId, setReplacementDefaultId] = useState("");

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
  const polybagPresetQuery = useQuery({
    queryKey: ["admin-shipping-packaging-polybag-presets"],
    queryFn: getShippingPackagingPolybagPresets,
    retry: false,
  });
  const eligibleProfileQuery = useQuery({
    queryKey: ["admin-shipping-packaging-profiles", "reassignment-targets"],
    queryFn: () =>
      getShippingPackagingProfiles({
        page: 1,
        limit: 100,
        status: "active",
      }),
    retry: false,
  });
  const assignmentProfileQuery = useQuery({
    queryKey: [
      "admin-shipping-packaging-profiles",
      "assignment-context",
      assignedProfileCode,
    ],
    queryFn: () =>
      getShippingPackagingProfiles({
        page: 1,
        limit: 100,
        search: assignedProfileCode!,
        status: "all",
      }),
    enabled: Boolean(assignedProfileCode && onOpenAssignedProducts),
    retry: false,
  });
  const viewingAssignments = onOpenAssignedProducts
    ? assignedProfileCode
      ? localViewingAssignments?.code === assignedProfileCode
        ? localViewingAssignments
        : assignmentProfileQuery.data?.records.find(
            (profile) => profile.code === assignedProfileCode
          ) ?? null
      : null
    : localViewingAssignments;
  const assignedQuery = useQuery({
    queryKey: [
      "admin-shipping-packaging-profile-assignments",
      viewingAssignments?._id,
      assignedPage,
      assignedSearch,
    ],
    queryFn: () =>
      getAssignedPackagingProducts(viewingAssignments!._id, {
        page: assignedPage,
        limit: PAGE_SIZE,
        search: assignedSearch,
      }),
    enabled: Boolean(viewingAssignments),
    retry: false,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchDraft.trim());
      setProfilePage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchDraft]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAssignedSearch(assignedSearchDraft.trim());
      setAssignedPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [assignedSearchDraft]);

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
      setTypeDrafts({ [profile.type]: profileToForm(profile) });
      setNameCustomized(true);
      setEditorChanged(false);
      setFormErrors({});
      setEditorConfirmation(null);
      setModalOpen(variables.profile === null);
      setNotice(`Package ${profile.code} saved. Verification is required before activation.`);
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({
          queryKey: ["admin-shipping-packaging-polybag-presets"],
        }),
      ]);
    },
    onError: (error) => setNotice(getErrorMessage(error)),
  });

  const verifyMutation = useMutation({
    mutationFn: (profile: ShippingPackagingProfile) =>
      verifyShippingPackagingProfile(profile._id, profile.revision),
    onSuccess: async (profile) => {
      setEditing(profile);
      setForm(profileToForm(profile));
      setEditorChanged(false);
      setFormErrors({});
      setEditorConfirmation(null);
      setNotice(`Package ${profile.code} is verified at revision ${profile.revision}.`);
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({
          queryKey: ["admin-shipping-packaging-polybag-presets"],
        }),
      ]);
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
  const defaultMutation = useMutation({
    mutationFn: setDefaultShippingPackagingProfile,
    onSuccess: async (profile) => {
      setNotice(`${profile.code} is now the global default profile.`);
      await refresh();
    },
    onError: (error) => setNotice(getErrorMessage(error)),
  });
  const reassignmentMutation = useMutation({
    mutationFn: ({
      sourceId,
      assignment,
    }: {
      sourceId: string;
      assignment: Parameters<typeof reassignShippingPackagingProduct>[1];
    }) => reassignShippingPackagingProduct(sourceId, assignment),
    onSuccess: async () => {
      setAssignmentTargets({});
      setNotice("Packaging assignment updated. Applicable unconsumed quotes were expired.");
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({
          queryKey: ["admin-shipping-packaging-profile-assignments"],
        }),
      ]);
    },
    onError: (error) => setNotice(getErrorMessage(error)),
  });
  const deleteMutation = useMutation({
    mutationFn: async ({
      profile,
      replacementId,
    }: {
      profile: ShippingPackagingProfile;
      replacementId: string;
    }) => {
      return deleteShippingPackagingProfile(
        profile._id,
        profile.isDefault ? replacementId : undefined
      );
    },
    onSuccess: async (_result, variables) => {
      setDeleting(null);
      setReplacementDefaultId("");
      setNotice(`${variables.profile.code} was deleted.`);
      await refresh();
    },
    onError: (error, variables) => {
      setNotice(getErrorMessage(error));
      if (
        isAxiosError<{ code?: string }>(error) &&
        error.response?.data?.code === "SHIPPING_PACKAGING_PROFILE_IN_USE"
      ) {
        setDeleting(null);
        openAssignments(variables.profile);
      }
    },
  });

  const isProfileFormUnchanged = (
    current: ProfileForm,
    saved: ProfileForm
  ) =>
    JSON.stringify({ ...current, isDefaultForSize: false }) ===
    JSON.stringify({ ...saved, isDefaultForSize: false });
  const updateForm = <K extends keyof typeof emptyForm>(
    key: K,
    value: (typeof emptyForm)[K]
  ) => {
    setEditorChanged(true);
    if (key === "name") setNameCustomized(true);
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === "name" && !editing && !codeCustomized) {
        next.code = uniqueSuggestedCode(String(value));
      }
      if (key === "code") setCodeCustomized(true);
      if (key === "nominalLength" || key === "nominalWidth") {
        next.polybagPresetKey = "";
      }
      if (verificationRelevantFields.has(String(key))) {
        next.isDefaultForSize = false;
      }
      return next;
    });
    setFormErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const createTypeDraft = (
    type: "carton" | "courier_bag",
    current: ProfileForm
  ): ProfileForm => {
    const suggestedName =
      type === "carton" ? "Corrugated Box" : "Packaging Polybag 6 × 8 in";
    return {
      ...emptyForm,
      type,
      geometry: type === "courier_bag" ? "flexible_bag" : "rigid",
      polybagPresetKey: type === "courier_bag" ? "6x8" : "",
      code: codeCustomized ? current.code : uniqueSuggestedCode(suggestedName),
      name: nameCustomized ? current.name : suggestedName,
      warehouseIds: [...current.warehouseIds],
      isActive: false,
    };
  };

  const switchPackageType = (nextType: "carton" | "courier_bag") => {
    if (form.type === nextType) return;
    let restored = typeDrafts[nextType] ?? createTypeDraft(nextType, form);
    if (nextType === "courier_bag" && !typeDrafts[nextType]) {
      restored = populatePolybagPreset(restored, "6x8");
    }
    setTypeDrafts((current) => ({ ...current, [form.type]: form }));
    setForm(restored);
    setFormErrors({});
    setEditorChanged(true);
  };

  const withSuggestedName = useCallback((
    next: ProfileForm,
    suggestion: string
  ) => {
    if (nameCustomized) return next;
    const updateCode = !editing && !codeCustomized;
    return {
      ...next,
      name: suggestion,
      ...(updateCode ? { code: uniqueSuggestedCode(suggestion) } : {}),
    };
  }, [codeCustomized, editing, nameCustomized]);

  const populatePolybagPreset = useCallback((
    current: ProfileForm,
    key: PolybagPresetKey,
    availablePresets = polybagPresetQuery.data
  ): ProfileForm => {
    const preset =
      availablePresets?.find((item) => item.key === key) ??
      STANDARD_POLYBAG_PRESETS.find((item) => item.key === key);
    if (!preset) return current;
    const specification =
      availablePresets?.find((item) => item.key === key)
        ?.reusableMeasurements ?? null;
    const constraints = specification?.flexibleBagConstraints;
    const next = withSuggestedName(
      {
        ...current,
        type: "courier_bag",
        geometry: "flexible_bag",
        polybagPresetKey: key,
        nominalLength: String(preset.nominalDimensionsCm.lengthCm),
        nominalWidth: String(preset.nominalDimensionsCm.widthCm),
        internalLength: "",
        internalWidth: "",
        internalHeight: "",
        externalLength: "",
        externalWidth: "",
        externalHeight: "",
        usableOpeningWidth: formValue(constraints?.usableOpeningWidthCm),
        usableBagLength: formValue(constraints?.usableBagLengthCm),
        sealingAllowance: formValue(constraints?.sealingAllowanceCm),
        maximumFillThickness: formValue(constraints?.maximumFillThicknessCm),
        maximumGirth: formValue(constraints?.maximumGirthCm),
        externalAllowanceLength: formValue(
          constraints?.externalDimensionAllowanceCm?.lengthCm
        ),
        externalAllowanceWidth: formValue(
          constraints?.externalDimensionAllowanceCm?.widthCm
        ),
        externalAllowanceHeight: formValue(
          constraints?.externalDimensionAllowanceCm?.heightCm
        ),
        emptyWeightGrams: exactGrams(
          specification?.emptyPackagingWeightKg
        ),
        payloadWeightGrams: exactGrams(
          specification?.maxPayloadWeightKg
        ),
        compatibleClasses: specification
          ? [...specification.compatiblePackingClasses]
          : [],
        allowSingleItemPacking:
          specification?.allowSingleItemPacking ?? true,
        rotationPolicy: specification?.rotationPolicy ?? "fixed",
        stackingAllowed: specification?.stackingAllowed ?? false,
        isDefaultForSize:
          current.polybagPresetKey === key && current.isDefaultForSize,
      },
      `Packaging Polybag ${preset.label}`
    );
    return next;
  }, [polybagPresetQuery.data, withSuggestedName]);

  const presetValuesWouldBeReplaced = (
    current: ProfileForm,
    next: ProfileForm
  ) => {
    const sourcePreset = STANDARD_POLYBAG_PRESETS.find(
      (preset) => preset.key === current.polybagPresetKey
    );
    const generatedNominalDimensions =
      !editing &&
      sourcePreset &&
      current.nominalLength ===
        String(sourcePreset.nominalDimensionsCm.lengthCm) &&
      current.nominalWidth ===
        String(sourcePreset.nominalDimensionsCm.widthCm);
    return measuredValuesWouldBeReplaced(
      current,
      next,
      !generatedNominalDimensions
    );
  };

  const applyPolybagPreset = (key: PolybagPresetKey | "") => {
    if (!key) {
      updateForm("polybagPresetKey", "");
      return;
    }
    const next = populatePolybagPreset(form, key);
    if (next === form) {
      setNotice("That envelope size is unavailable. Reload the size list and try again.");
      return;
    }
    const apply = () => {
      setForm(next);
      setFormErrors({});
      setEditorChanged(true);
    };
    if (presetValuesWouldBeReplaced(form, next)) {
      setEditorConfirmation({
        title: "Replace saved package values?",
        description:
          "This size’s saved specification will replace the current measurements and packing settings.",
        confirmLabel: "Replace values",
        action: apply,
      });
      return;
    }
    apply();
  };

  const validateProfileForm = (requireComplete = false) => {
    const errors: Partial<Record<ProfileFormField, string>> = {};
    if (!form.name.trim()) errors.name = "Enter a package name.";
    if (!/^[A-Z0-9][A-Z0-9_-]{1,47}$/.test(form.code.trim())) {
      errors.code = "Use 2–48 letters, numbers, hyphens, or underscores.";
    }
    if (requireComplete && form.warehouseIds.length === 0) {
      errors.warehouseIds = "Choose at least one warehouse.";
    }
    const positive = (key: ProfileFormField, label: string) => {
      const rawValue = String(form[key]).trim();
      const value = Number(rawValue);
      if (!rawValue && !requireComplete) return;
      if (!rawValue || !Number.isFinite(value) || value <= 0) {
        errors[key] = `${label} must be greater than zero.`;
      }
    };
    const nonNegative = (key: ProfileFormField, label: string) => {
      const rawValue = String(form[key]).trim();
      const value = Number(rawValue);
      if (!rawValue && !requireComplete) return;
      if (!rawValue || !Number.isFinite(value) || value < 0) {
        errors[key] = `${label} cannot be negative.`;
      }
    };
    positive("emptyWeightGrams", "Empty package weight");
    positive("payloadWeightGrams", "Maximum payload weight");
    if (form.geometry === "flexible_bag") {
      positive("nominalLength", "Flat length");
      positive("nominalWidth", "Flat width");
      positive("usableOpeningWidth", "Usable opening width");
      positive("usableBagLength", "Usable bag length");
      nonNegative("sealingAllowance", "Seal allowance");
      positive("maximumFillThickness", "Maximum fill thickness");
      positive("maximumGirth", "Maximum girth");
      nonNegative("externalAllowanceLength", "External length allowance");
      nonNegative("externalAllowanceWidth", "External width allowance");
      nonNegative("externalAllowanceHeight", "External height allowance");
    } else {
      positive("internalLength", "Internal length");
      positive("internalWidth", "Internal width");
      positive("internalHeight", "Internal height");
      positive("externalLength", "External length");
      positive("externalWidth", "External width");
      positive("externalHeight", "External height");
      if (
        form.internalLength.trim() &&
        form.externalLength.trim() &&
        Number(form.internalLength) > Number(form.externalLength)
      ) {
        errors.externalLength = "External length must cover internal length.";
      }
      if (
        form.internalWidth.trim() &&
        form.externalWidth.trim() &&
        Number(form.internalWidth) > Number(form.externalWidth)
      ) {
        errors.externalWidth = "External width must cover internal width.";
      }
      if (
        form.internalHeight.trim() &&
        form.externalHeight.trim() &&
        Number(form.internalHeight) > Number(form.externalHeight)
      ) {
        errors.externalHeight = "External height must cover internal height.";
      }
    }
    setFormErrors(errors);
    if (
      ["code", "usableOpeningWidth", "usableBagLength", "sealingAllowance",
        "maximumFillThickness", "maximumGirth", "externalAllowanceLength",
        "externalAllowanceWidth", "externalAllowanceHeight"].some(
        (key) => Boolean(errors[key as ProfileFormField])
      )
    ) {
      setAdvancedOpen(true);
    }
    return Object.keys(errors).length === 0;
  };

  const requestCloseEditor = () => {
    if (!editorChanged) {
      setModalOpen(false);
      return;
    }
    setEditorConfirmation({
      title: "Discard package changes?",
      description: "Your unsaved package changes will be lost.",
      confirmLabel: "Discard changes",
      action: () => {
        setModalOpen(false);
        setEditorConfirmation(null);
      },
    });
  };

  const confirmEditorAction = () => {
    const action = editorConfirmation?.action;
    setEditorConfirmation(null);
    action?.();
  };

  const submitProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotice("");
    if (!validateProfileForm(form.isActive)) {
      setNotice("Review the highlighted fields before saving.");
      return;
    }
    const save = () =>
      saveMutation.mutate({ input: formToInput(form), profile: editing });
    if (editing && editing.type !== form.type) {
      setEditorConfirmation({
        title: "Replace the saved package type?",
        description:
          "Saving changes this profile’s package type and replaces its saved geometry. The original measurements remain untouched until you confirm this save.",
        confirmLabel: "Save package type change",
        action: save,
      });
      return;
    }
    save();
  };

  const beginCreate = async () => {
    setEditing(null);
    setNameCustomized(false);
    setCodeCustomized(false);
    let availablePresets = polybagPresetQuery.data;
    let presetLoadError = "";
    if (!availablePresets && !polybagPresetQuery.isError) {
      try {
        availablePresets = await queryClient.fetchQuery({
          queryKey: ["admin-shipping-packaging-polybag-presets"],
          queryFn: getShippingPackagingPolybagPresets,
        });
      } catch (error) {
        presetLoadError = getErrorMessage(error);
      }
    }
    const suggestedName = "Packaging Polybag 6 × 8 in";
    const newForm = {
      ...populatePolybagPreset(
        { ...emptyForm, geometry: "flexible_bag" },
        "6x8",
        availablePresets
      ),
      name: suggestedName,
      code: uniqueSuggestedCode(suggestedName),
    };
    setForm(newForm);
    setTypeDrafts({ courier_bag: newForm });
    setEditorChanged(false);
    setFormErrors({});
    setEditorConfirmation(null);
    setAdvancedOpen(false);
    setNotice(
      presetLoadError
        ? `Saved measurements could not be loaded: ${presetLoadError}. Nominal size values are available.`
        : ""
    );
    setModalOpen(true);
  };

  const beginEdit = (profile: ShippingPackagingProfile) => {
    const profileForm = profileToForm(profile);
    setEditing(profile);
    setForm(profileForm);
    setTypeDrafts({ [profile.type]: profileForm });
    setNameCustomized(true);
    setCodeCustomized(true);
    setEditorChanged(false);
    setFormErrors({});
    setEditorConfirmation(null);
    setAdvancedOpen(
      profile.geometry === "flexible_bag" &&
        [
          profileForm.usableOpeningWidth,
          profileForm.usableBagLength,
          profileForm.sealingAllowance,
          profileForm.maximumFillThickness,
          profileForm.maximumGirth,
          profileForm.externalAllowanceLength,
          profileForm.externalAllowanceWidth,
          profileForm.externalAllowanceHeight,
        ].some((value) => !value.trim())
    );
    setNotice("");
    setModalOpen(true);
  };

  const verify = (profile: ShippingPackagingProfile) => {
    if (!validateProfileForm(true)) {
      setNotice("Complete all required physical measurements before verification.");
      return;
    }
    if (
      !editing ||
      editing._id !== profile._id ||
      !isProfileFormUnchanged(form, profileToForm(profile))
    ) {
      setNotice("Save the current measurements before verification.");
      return;
    }
    setEditorConfirmation({
      title: "Confirm physical measurements",
      description:
        `Confirm that ${profile.code} has been physically measured and its dimensions, package weight, payload limit and safety constraints are accurate.`,
      confirmLabel: "Verify profile",
      action: () => verifyMutation.mutate(profile),
    });
  };

  const openAssignments = (profile: ShippingPackagingProfile) => {
    setLocalViewingAssignments(profile);
    setAssignedPage(1);
    setAssignedSearch("");
    setAssignedSearchDraft("");
    setAssignmentTargets({});
    onOpenAssignedProducts?.(profile.code);
  };
  const closeAssignments = () => {
    setLocalViewingAssignments(null);
    onCloseAssignedProducts?.();
  };
  const assignmentKey = (record: {
    productId: string;
    variantId: string | null;
    assignmentType: string;
  }) =>
    `${record.productId}:${record.variantId || "product"}:${record.assignmentType}`;
  const reassign = (
    record: NonNullable<typeof assignedQuery.data>["records"][number]
  ) => {
    if (!viewingAssignments) return;
    const key = assignmentKey(record);
    const targetProfileId = assignmentTargets[key] || null;
    reassignmentMutation.mutate({
      sourceId: viewingAssignments._id,
      assignment: {
        productId: record.productId,
        variantId: record.variantId,
        assignmentType: record.assignmentType,
        targetProfileId,
      },
    });
  };
  const beginDelete = (profile: ShippingPackagingProfile) => {
    setEditorConfirmation({
      title: `Delete ${profile.code}?`,
      description: profile.isDefault
        ? "First select another global default. Direct product assignments must be reassigned."
        : "Direct product assignments must be reassigned before this profile can be deleted.",
      confirmLabel: "Continue to delete",
      action: () => {
        setDeleting(profile);
        setReplacementDefaultId("");
      },
    });
  };

  const records = profileQuery.data?.records ?? [];
  const eligibleTargets = (eligibleProfileQuery.data?.records ?? []).filter(
    (profile) =>
      profile.isActive &&
      profile.isVerified &&
      !profile.archivedAt
  );
  const total = profileQuery.data?.pagination.total ?? 0;
  const activeCount = records.filter((record) => record.isActive).length;
  const attentionCount = records.filter((record) =>
    record.status === "unverified" ||
    record.verificationStatus !== "verified" ||
    record.status === "needs_reverification"
  ).length;
  const formUnchanged =
    editing !== null &&
    isProfileFormUnchanged(form, profileToForm(editing));

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Packaging profiles</h1>
          <p className="mt-1 max-w-2xl text-sm text-gray-400">
            Configure corrugated boxes and packaging polybags for automatic package selection.
          </p>
        </div>
        <button type="button" onClick={beginCreate} className="min-h-11 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-500">
          <span className="flex items-center gap-2"><PackagePlus size={17} /> Add package</span>
        </button>
      </header>

      {notice && (
        <p role="status" className="rounded-lg border border-white/10 bg-slate-900/60 p-3 text-sm text-gray-200">{notice}</p>
      )}
      {assignedProfileCode &&
        onOpenAssignedProducts &&
        (assignmentProfileQuery.isError ||
          (assignmentProfileQuery.isSuccess && !viewingAssignments)) && (
          <p role="alert" className="rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-sm text-red-200">
            {assignmentProfileQuery.isError
              ? getErrorMessage(assignmentProfileQuery.error)
              : `Packaging profile ${assignedProfileCode} could not be found.`}
          </p>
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
            <option value="">All types</option><option value="carton">Corrugated box</option><option value="courier_bag">Packaging polybag</option><option value="other">Legacy package type</option>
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
                  <div className="min-w-0">
                    <h2 className="truncate font-semibold text-white">{profile.name} ({profile.code})</h2>
                    <p className="mt-1 text-xs text-gray-400">
                      {profile.type === "carton"
                        ? "Corrugated box"
                        : profile.type === "courier_bag"
                          ? "Packaging polybag"
                          : "Legacy package type"}{" "}
                      · revision {profile.revision}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className={`rounded-full border px-2 py-1 text-xs ${statusClass(profile)}`}>{statusLabel(profile)}</span>
                  {profile.isDefault && <span className="text-xs text-amber-200">Global default</span>}
                  {profile.isDefaultForSize && <span className="text-xs text-cyan-200">Default size specification</span>}
                </div>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <p className="flex items-center gap-2 text-xs text-gray-300">
                  <Ruler size={14} />
                  {profile.geometry === "flexible_bag"
                    ? `${formatCm(profile.nominalDimensionsCm?.widthCm)} × ${formatCm(profile.nominalDimensionsCm?.lengthCm)} flat`
                    : `${formatCm(profile.externalDimensionsCm?.lengthCm)} × ${formatCm(profile.externalDimensionsCm?.widthCm)} × ${formatCm(profile.externalDimensionsCm?.heightCm)} external`}
                </p>
                <p className="flex items-center gap-2 text-xs text-gray-300"><Scale size={14} /> {exactGrams(profile.emptyPackagingWeightKg)} g tare · {exactGrams(profile.maxPayloadWeightKg)} g payload</p>
                <p className="text-xs text-gray-300 sm:col-span-2">
                  {profile.assignedProductCount} assigned entries
                  {" · "}{profile.directAssignedProductCount} direct
                  {" · "}{profile.variantOverrideCount} variant overrides
                  {" · "}{profile.inheritedProductCount} inherited
                </p>
                <p className="flex items-center gap-2 text-xs text-gray-400 sm:col-span-2"><Warehouse size={14} /> {profile.warehouseIds.map((id) => warehouseNames.get(id) || id).join(", ")}</p>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => openAssignments(profile)} className="min-h-10 rounded-lg border border-cyan-500/30 px-3 text-sm text-cyan-100 hover:bg-cyan-500/10">
                  View assigned products ({profile.assignedProductCount})
                </button>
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
                {!profile.isDefault && profile.isActive && profile.isVerified && (
                  <button
                    type="button"
                    disabled={defaultMutation.isPending}
                    onClick={() =>
                      setEditorConfirmation({
                        title: `Set ${profile.code} as the global default?`,
                        description:
                          "This changes the default package used when no more specific profile is selected.",
                        confirmLabel: "Set global default",
                        action: () => defaultMutation.mutate(profile._id),
                      })
                    }
                    className="min-h-10 rounded-lg border border-amber-500/30 px-3 text-sm text-amber-200"
                  >
                    <span className="flex items-center gap-2"><Star size={14} /> Set as default</span>
                  </button>
                )}
                {profile.status !== "archived" && (
                  <button
                    type="button"
                    disabled={deleteMutation.isPending}
                    onClick={() => beginDelete(profile)}
                    className="min-h-10 rounded-lg border border-red-500/30 px-3 text-sm text-red-200"
                  >
                    <span className="flex items-center gap-2"><Trash2 size={14} /> Delete</span>
                  </button>
                )}
                {profile.status !== "archived" && <button type="button" disabled={lifecycleMutation.isPending} onClick={() => setEditorConfirmation({
                  title: `Archive ${profile.code}?`,
                  description: "Historical order, quote, and shipment snapshots will remain unchanged.",
                  confirmLabel: "Archive profile",
                  action: () => lifecycleMutation.mutate({ action: "archive", profile }),
                })} className="min-h-10 rounded-lg px-3 text-sm text-slate-400 hover:bg-white/5"><span className="flex items-center gap-2"><Archive size={14} /> Archive</span></button>}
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
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="package-modal-title"
          className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm sm:p-6"
        >
          <form
            noValidate
            onSubmit={submitProfile}
            className="my-auto flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950 shadow-2xl"
          >
            <header className="sticky top-0 z-10 flex shrink-0 items-center justify-between border-b border-white/10 bg-slate-950 px-4 py-3 sm:px-5">
              <div>
                <h2 id="package-modal-title" className="text-lg font-semibold text-white">
                  {editing ? "Edit package" : "Add package"}
                </h2>
                <p className="mt-1 text-xs text-gray-400">
                  Configure measured packaging available to the shipping planner.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={requestCloseEditor}
                disabled={saveMutation.isPending || verifyMutation.isPending}
                className="rounded-lg p-2 text-gray-400 hover:bg-white/5 disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </header>

            <div className="space-y-4 overflow-y-auto p-4 sm:space-y-5 sm:p-5">
              {notice && (
                <p role="status" className="rounded-lg border border-white/10 bg-slate-900 p-3 text-sm text-gray-200">
                  {notice}
                </p>
              )}
              {Object.keys(formErrors).length > 0 && (
                <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-200">
                  Fix the highlighted fields before saving.
                </div>
              )}

              <fieldset>
                <legend className="mb-2 text-sm font-medium text-gray-300">Package type</legend>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    ["carton", "Corrugated Box", Box],
                    ["courier_bag", "Packaging Polybag", Mail],
                  ] as const).map(([value, label, Icon]) => (
                    <button
                      key={value}
                      type="button"
                      disabled={saveMutation.isPending || verifyMutation.isPending}
                      aria-pressed={form.type === value}
                      onClick={() => switchPackageType(value)}
                      className={`flex min-h-14 items-center justify-center gap-2 rounded-xl border p-3 text-sm font-medium transition ${
                        form.type === value
                          ? "border-violet-500 bg-violet-500/10 text-violet-100"
                          : "border-white/10 text-gray-300 hover:bg-white/5"
                      }`}
                    >
                      <Icon size={20} aria-hidden="true" />
                      {label}
                    </button>
                  ))}
                </div>
                {form.type === "other" && (
                  <p className="mt-2 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200">
                    Legacy “Other” type retained. Choose Carton or Envelope only if you intend to change the saved profile type.
                  </p>
                )}
              </fieldset>

              <label className="block text-xs text-gray-400">
                Package name
                <input
                  aria-label="Profile name"
                  aria-invalid={Boolean(formErrors.name)}
                  maxLength={120}
                  value={form.name}
                  onChange={(event) => updateForm("name", event.target.value)}
                  className="product-input mt-1"
                />
                {formErrors.name && <span className="mt-1 block text-red-300">{formErrors.name}</span>}
              </label>

              {form.type === "courier_bag" ? (
                <label className="block text-xs text-gray-400">
                  Packaging polybag size
                  <select
                    aria-label="Nominal polybag size"
                    value={form.polybagPresetKey}
                    onChange={(event) =>
                      applyPolybagPreset(
                        event.target.value as PolybagPresetKey | ""
                      )
                    }
                    className="product-input mt-1"
                  >
                    {editing &&
                      form.polybagPresetKey &&
                      !STANDARD_POLYBAG_PRESETS.some(
                        (preset) => preset.key === form.polybagPresetKey
                      ) && (
                        <option value={form.polybagPresetKey}>
                          Saved legacy size ({form.polybagPresetKey})
                        </option>
                      )}
                    {editing && !form.polybagPresetKey && (
                      <option value="">Saved custom size</option>
                    )}
                    {STANDARD_POLYBAG_PRESETS.map((preset) => (
                      <option key={preset.key} value={preset.key}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                  {polybagPresetQuery.isError && (
                    <span role="status" className="mt-1 block text-amber-200">
                      Saved physical specifications are unavailable; nominal dimensions are still available.
                    </span>
                  )}
                  {STANDARD_POLYBAG_PRESETS.some(
                    (preset) => preset.key === form.polybagPresetKey
                  ) && (
                    <button
                      type="button"
                      onClick={() => applyPolybagPreset(form.polybagPresetKey)}
                      className="mt-2 min-h-9 rounded-lg border border-white/10 px-3 text-xs text-gray-300 hover:bg-white/5"
                    >
                      Reset dimensions to preset
                    </button>
                  )}
                </label>
              ) : form.type === "carton" ? (
                <div className="text-xs text-gray-400">
                  <span className="block">Package size</span>
                  <span className="mt-1 block text-sm text-gray-200">
                    Corrugated box · Free size / Custom dimensions
                  </span>
                </div>
              ) : (
                <p className="text-xs text-gray-400">
                  Legacy package dimensions are preserved below. Standard carton presets are available after changing the package type.
                </p>
              )}

              <section className="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 sm:p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-14 w-20 shrink-0 items-center justify-center rounded-lg border border-violet-500/20 bg-violet-500/5 text-violet-200">
                    {form.geometry === "flexible_bag" ? (
                      <svg aria-hidden="true" viewBox="0 0 64 48" className="h-10 w-14">
                        <path d="M12 8h40l-3 34H15L12 8Z" fill="none" stroke="currentColor" strokeWidth="2" />
                        <path d="M12 13h40M23 5h18" fill="none" stroke="currentColor" strokeWidth="2" />
                        <path d="M20 26h24M32 20v13" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 2" />
                      </svg>
                    ) : (
                      <svg aria-hidden="true" viewBox="0 0 64 48" className="h-10 w-14">
                        <path d="m8 14 24-9 24 9v25l-24 8-24-8V14Z" fill="none" stroke="currentColor" strokeWidth="2" />
                        <path d="m8 14 24 9 24-9M32 23v24M20 9l24 9" fill="none" stroke="currentColor" strokeWidth="1.5" />
                      </svg>
                    )}
                  </div>
                  <div>
                    <h3 className="text-sm font-medium text-gray-200">Package dimensions</h3>
                    <p className="mt-1 text-xs leading-5 text-gray-400">
                      {form.geometry === "flexible_bag"
                        ? "Polybag dimensions are measured flat. Opening direction and packed thickness come from measured constraints."
                        : "Box internal dimensions define usable space; external dimensions are used for shipping."}
                    </p>
                  </div>
                </div>

                {form.geometry === "flexible_bag" ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs text-gray-400">
                        Flat width (cm)
                        <input
                          aria-label="Nominal width (cm)"
                          aria-invalid={Boolean(formErrors.nominalWidth)}
                          type="number"
                          step="0.01"
                          value={form.nominalWidth}
                          onChange={(event) => updateForm("nominalWidth", event.target.value)}
                          className="product-input mt-1"
                        />
                        {formErrors.nominalWidth && <span className="mt-1 block text-red-300">{formErrors.nominalWidth}</span>}
                      </label>
                      <label className="text-xs text-gray-400">
                        Flat length (cm)
                        <input
                          aria-label="Nominal length (cm)"
                          aria-invalid={Boolean(formErrors.nominalLength)}
                          type="number"
                          step="0.01"
                          value={form.nominalLength}
                          onChange={(event) => updateForm("nominalLength", event.target.value)}
                          className="product-input mt-1"
                        />
                        {formErrors.nominalLength && <span className="mt-1 block text-red-300">{formErrors.nominalLength}</span>}
                      </label>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <h4 className="mb-2 text-xs font-medium text-gray-300">Internal usable dimensions (cm)</h4>
                      <div className="grid gap-3 sm:grid-cols-3">
                        {([
                          ["internalLength", "Internal length"],
                          ["internalWidth", "Internal width"],
                          ["internalHeight", "Internal height"],
                        ] as const).map(([key, label]) => (
                          <label key={key} className="text-xs text-gray-400">
                            {label}
                            <input
                              aria-label={`${label} (cm)`}
                              aria-invalid={Boolean(formErrors[key])}
                              type="number"
                              step="0.01"
                              value={form[key]}
                              onChange={(event) => updateForm(key, event.target.value)}
                              className="product-input mt-1"
                            />
                            {formErrors[key] && <span className="mt-1 block text-red-300">{formErrors[key]}</span>}
                          </label>
                        ))}
                      </div>
                    </div>
                    <div>
                      <h4 className="mb-2 text-xs font-medium text-gray-300">External shipping dimensions (cm)</h4>
                      <div className="grid gap-3 sm:grid-cols-3">
                        {([
                          ["externalLength", "External length"],
                          ["externalWidth", "External width"],
                          ["externalHeight", "External height"],
                        ] as const).map(([key, label]) => (
                          <label key={key} className="text-xs text-gray-400">
                            {label}
                            <input
                              aria-label={`${label} (cm)`}
                              aria-invalid={Boolean(formErrors[key])}
                              type="number"
                              step="0.01"
                              value={form[key]}
                              onChange={(event) => updateForm(key, event.target.value)}
                              className="product-input mt-1"
                            />
                            {formErrors[key] && <span className="mt-1 block text-red-300">{formErrors[key]}</span>}
                          </label>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </section>

              <fieldset>
                <legend className="mb-2 text-sm font-medium text-gray-300">
                  Packaging class
                </legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {PACKING_CLASSES.map((packingClass) => (
                    <label
                      key={packingClass.value}
                      className="flex min-h-11 items-center gap-2 rounded-lg border border-white/10 px-3 text-sm text-gray-300"
                    >
                      <input
                        type="checkbox"
                        checked={form.compatibleClasses.includes(
                          packingClass.value
                        )}
                        onChange={(event) => {
                          const legacyClasses =
                            form.compatibleClasses.filter(
                              (value) => !isPackingClassValue(value)
                            );
                          const selectedClasses = PACKING_CLASSES
                            .map(({ value }) => value)
                            .filter(
                              (value) =>
                                value === packingClass.value
                                  ? event.target.checked
                                  : form.compatibleClasses.includes(value)
                            );
                          updateForm("compatibleClasses", [
                            ...legacyClasses,
                            ...selectedClasses,
                          ]);
                        }}
                      />
                      {packingClass.label}
                    </label>
                  ))}
                </div>
                {form.compatibleClasses.some(
                  (value) => !isPackingClassValue(value)
                ) && (
                  <p className="mt-2 text-xs text-gray-500">
                    Existing legacy compatibility labels are preserved.
                  </p>
                )}
              </fieldset>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-gray-400">
                  Empty package weight (g)
                  <input
                    aria-label="Empty packaging weight (g)"
                    aria-invalid={Boolean(formErrors.emptyWeightGrams)}
                    type="number"
                    step="0.001"
                    value={form.emptyWeightGrams}
                    onChange={(event) => updateForm("emptyWeightGrams", event.target.value)}
                    className="product-input mt-1"
                  />
                  {formErrors.emptyWeightGrams && <span className="mt-1 block text-red-300">{formErrors.emptyWeightGrams}</span>}
                </label>
                <label className="text-xs text-gray-400">
                  Maximum payload weight (g)
                  <input
                    aria-label="Maximum payload weight (g)"
                    aria-invalid={Boolean(formErrors.payloadWeightGrams)}
                    type="number"
                    step="0.001"
                    value={form.payloadWeightGrams}
                    onChange={(event) => updateForm("payloadWeightGrams", event.target.value)}
                    className="product-input mt-1"
                  />
                  {formErrors.payloadWeightGrams && <span className="mt-1 block text-red-300">{formErrors.payloadWeightGrams}</span>}
                </label>
              </div>

              <fieldset>
                <legend className="mb-2 text-sm font-medium text-gray-300">Warehouse availability</legend>
                {warehousesQuery.isLoading ? (
                  <p className="text-sm text-gray-400">Loading warehouses…</p>
                ) : warehouses.length === 0 ? (
                  <p className="text-sm text-amber-300">No active warehouses are available.</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {warehouses.map((warehouse) => (
                      <label key={warehouse._id} className="flex items-center gap-2 rounded-lg border border-white/10 p-3 text-sm text-gray-300">
                        <input
                          type="checkbox"
                          checked={form.warehouseIds.includes(warehouse._id)}
                          onChange={(event) =>
                            updateForm(
                              "warehouseIds",
                              event.target.checked
                                ? [...form.warehouseIds, warehouse._id]
                                : form.warehouseIds.filter((id) => id !== warehouse._id)
                            )
                          }
                        />
                        {warehouse.name} ({warehouse.code})
                      </label>
                    ))}
                  </div>
                )}
                {formErrors.warehouseIds && <p className="mt-2 text-xs text-red-300">{formErrors.warehouseIds}</p>}
              </fieldset>

              <details
                open={advancedOpen}
                onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
                className="rounded-xl border border-white/10"
              >
                <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-gray-200">
                  Advanced configuration
                </summary>
                <div className="space-y-4 border-t border-white/10 p-4">
                  <label className="block text-xs text-gray-400">
                    Profile code
                    <input
                      aria-label="Profile code"
                      aria-invalid={Boolean(formErrors.code)}
                      maxLength={48}
                      value={form.code}
                      onChange={(event) => updateForm("code", event.target.value.toUpperCase())}
                      className="product-input mt-1"
                    />
                    {formErrors.code && <span className="mt-1 block text-red-300">{formErrors.code}</span>}
                  </label>

                  {form.geometry === "flexible_bag" && (
                    <div>
                      <h3 className="mb-2 text-xs font-medium text-gray-300">Measured envelope limits (cm)</h3>
                      <p className="mb-3 text-xs text-gray-500">
                        These values describe usable opening, filled thickness and packed external allowances. Empty-bag height is not used.
                      </p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {([
                          ["usableOpeningWidth", "Usable opening width", "positive"],
                          ["usableBagLength", "Usable bag length", "positive"],
                          ["sealingAllowance", "Seal allowance", "nonnegative"],
                          ["maximumFillThickness", "Maximum fill thickness", "positive"],
                          ["maximumGirth", "Maximum girth", "positive"],
                          ["externalAllowanceLength", "External length allowance", "nonnegative"],
                          ["externalAllowanceWidth", "External width allowance", "nonnegative"],
                          ["externalAllowanceHeight", "External height allowance", "nonnegative"],
                        ] as const).map(([key, label]) => (
                          <label key={key} className="text-xs text-gray-400">
                            {label} (cm)
                            <input
                              aria-label={`${label} (cm)`}
                              aria-invalid={Boolean(formErrors[key])}
                              type="number"
                              step="0.01"
                              value={form[key]}
                              onChange={(event) => updateForm(key, event.target.value)}
                              className="product-input mt-1"
                            />
                            {formErrors[key] && <span className="mt-1 block text-red-300">{formErrors[key]}</span>}
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs text-gray-400">
                      Rotation policy
                      <select
                        aria-label="Profile rotation policy"
                        value={form.rotationPolicy}
                        onChange={(event) => updateForm("rotationPolicy", event.target.value as PackingRotationPolicy)}
                        className="product-input mt-1"
                      >
                        <option value="fixed">Fixed orientation</option>
                        <option value="base">Base rotations</option>
                        <option value="any_orthogonal">Any 90° rotation</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-2 text-sm text-gray-300">
                      <input
                        type="checkbox"
                        checked={form.allowSingleItemPacking}
                        onChange={(event) => updateForm("allowSingleItemPacking", event.target.checked)}
                      />
                      Allow single-unit packing
                    </label>
                    <label className="flex items-center gap-2 text-sm text-gray-300 sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={form.stackingAllowed}
                        onChange={(event) => updateForm("stackingAllowed", event.target.checked)}
                      />
                      Allow stacking inside this package
                    </label>
                  </div>
                </div>
              </details>

              <section aria-label="Verification status" className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-sm font-medium text-gray-200">Verification status</h3>
                    <p className="mt-1 text-xs text-gray-400">
                      {!editing
                        ? "Drafts stay inactive until all measurements are complete and physically verified."
                        : editing.verificationStatus === "verified" && formUnchanged
                          ? `Physically verified at revision ${editing.revision}.`
                          : "Unverified or changed. Save first, then verify the physical package before activation."}
                    </p>
                  </div>
                  {editing && editing.verificationStatus !== "verified" && (
                    <button
                      type="button"
                      onClick={() => verify(editing)}
                      disabled={
                        verifyMutation.isPending ||
                        saveMutation.isPending ||
                        !formUnchanged
                      }
                      className="min-h-10 shrink-0 rounded-lg border border-emerald-500/30 px-3 text-sm text-emerald-200 disabled:opacity-50"
                    >
                      Verify physical package
                    </button>
                  )}
                </div>
                {form.type === "courier_bag" &&
                  form.polybagPresetKey &&
                  editing?.verificationStatus === "verified" &&
                  formUnchanged && (
                    <label className="mt-4 flex items-start gap-2 border-t border-white/10 pt-3 text-sm text-gray-300">
                      <input
                        type="checkbox"
                        checked={form.isDefaultForSize}
                        onChange={(event) =>
                          updateForm("isDefaultForSize", event.target.checked)
                        }
                      />
                      Use as the default verified specification for{" "}
                      {STANDARD_POLYBAG_PRESETS.find(
                        (preset) => preset.key === form.polybagPresetKey
                      )?.label ?? form.polybagPresetKey}
                    </label>
                  )}
              </section>
            </div>

            <footer className="sticky bottom-0 z-10 flex shrink-0 flex-col-reverse gap-2 border-t border-white/10 bg-slate-950 px-4 py-3 sm:flex-row sm:justify-end sm:px-5">
              <button
                type="button"
                onClick={requestCloseEditor}
                disabled={saveMutation.isPending || verifyMutation.isPending}
                className="min-h-11 rounded-lg border border-white/10 px-4 text-sm text-gray-300 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saveMutation.isPending || verifyMutation.isPending}
                className="min-h-11 rounded-lg bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
              >
                {saveMutation.isPending
                  ? "Saving…"
                  : editing
                    ? "Save changes"
                    : "Save inactive draft"}
              </button>
            </footer>
          </form>
        </div>
      )}
      {editorConfirmation && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="package-confirmation-title"
            aria-describedby="package-confirmation-description"
            className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-950 p-5 shadow-2xl"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-300">
              <AlertTriangle size={20} aria-hidden="true" />
            </div>
            <h2 id="package-confirmation-title" className="mt-4 text-lg font-semibold text-white">
              {editorConfirmation.title}
            </h2>
            <p id="package-confirmation-description" className="mt-2 text-sm leading-6 text-gray-400">
              {editorConfirmation.description}
            </p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setEditorConfirmation(null)}
                className="min-h-10 rounded-lg border border-white/10 px-4 text-sm text-gray-300"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={confirmEditorAction}
                className="min-h-10 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white"
              >
                {editorConfirmation.confirmLabel}
              </button>
            </div>
          </section>
        </div>
      )}
      {viewingAssignments && !isProductEditorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="assigned-products-title"
          className="fixed inset-0 z-[85] flex items-center justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm sm:p-6"
        >
          <section className="my-auto max-h-[calc(100vh-1.5rem)] w-full max-w-5xl overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 shadow-2xl">
            <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-white/10 bg-slate-950 px-5 py-4">
              <div>
                <h2 id="assigned-products-title" className="text-lg font-semibold text-white">
                  Products using {viewingAssignments.name}
                </h2>
                <p className="mt-1 text-xs text-gray-400">
                  Direct product assignments, variant overrides, and global-default inheritance include active and inactive products.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close assigned products"
                onClick={closeAssignments}
                className="rounded-lg p-2 text-gray-400 hover:bg-white/5"
              >
                <X size={18} />
              </button>
            </header>
            <div className="space-y-4 p-5">
              <label className="relative block text-xs text-gray-400">
                Search assigned products
                <Search size={15} className="absolute bottom-3 left-3 text-gray-500" />
                <input
                  type="search"
                  value={assignedSearchDraft}
                  onChange={(event) => setAssignedSearchDraft(event.target.value)}
                  className="product-input mt-1 pl-9"
                  placeholder="Product name or SKU"
                />
              </label>
              {assignedQuery.isLoading ? (
                <p className="text-sm text-gray-400">Loading assigned products...</p>
              ) : assignedQuery.isError ? (
                <div role="alert" className="rounded-lg border border-red-500/20 p-4 text-sm text-red-200">
                  {getErrorMessage(assignedQuery.error)}
                </div>
              ) : assignedQuery.data?.records.length ? (
                <div className="space-y-3">
                  {assignedQuery.data.records.map((record) => {
                    const key = assignmentKey(record);
                    const compatibleTargets = eligibleTargets.filter(
                      (target) =>
                        target._id !== viewingAssignments._id &&
                        (!record.compatibilityClass ||
                          target.compatiblePackingClasses.includes(
                            record.compatibilityClass
                          ))
                    );
                    const variantName = record.variantAttributes
                      ? Object.values(record.variantAttributes).join(" / ")
                      : "";
                    return (
                      <article
                        key={key}
                        className="grid gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          {record.imageUrl ? (
                            <img
                              src={record.imageUrl}
                              alt=""
                              className="h-14 w-14 rounded-lg border border-white/10 object-cover"
                            />
                          ) : (
                            <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-white/10 text-gray-500">
                              <Box size={20} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-white">
                              {record.title}
                              {variantName ? ` · ${variantName}` : ""}
                            </p>
                            <p className="mt-1 text-xs text-gray-400">SKU: {record.sku}</p>
                            <p className="mt-1 text-xs text-gray-400">
                              <span className="capitalize">{record.productStatus}</span>
                              {" · "}
                              {record.assignmentType === "variant_override"
                                ? "Variant override"
                                : record.assignmentType === "direct"
                                  ? "Direct product assignment"
                                  : "Inherited global default"}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-col justify-center gap-2">
                          <label className="text-xs text-gray-400">
                            Replacement configuration
                            <select
                              aria-label={`Replacement profile for ${record.title}`}
                              value={assignmentTargets[key] ?? ""}
                              onChange={(event) =>
                                setAssignmentTargets((current) => ({
                                  ...current,
                                  [key]: event.target.value,
                                }))
                              }
                              className="product-input mt-1"
                            >
                              <option value="">Inherit global default</option>
                              {compatibleTargets.map((target) => (
                                <option key={target._id} value={target._id}>
                                  {target.name} ({target.code})
                                </option>
                              ))}
                            </select>
                          </label>
                          {record.compatibilityClass && (
                            <span className="text-[11px] text-gray-500">
                              Required class: {record.compatibilityClass}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenProductEditor?.(record.productId)
                            }
                            disabled={!onOpenProductEditor}
                            className="inline-flex min-h-10 items-center rounded-lg border border-white/10 px-3 text-sm text-gray-200 hover:bg-white/5 disabled:opacity-50"
                          >
                            Open product editor
                          </button>
                          <button
                            type="button"
                            disabled={reassignmentMutation.isPending}
                            onClick={() => reassign(record)}
                            className="min-h-10 rounded-lg bg-violet-600 px-3 text-sm font-medium text-white disabled:opacity-50"
                          >
                            Reassign
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed border-white/10 p-6 text-center text-sm text-gray-400">
                  No matching product or variant assignments.
                </p>
              )}
              <div className="flex items-center justify-between gap-3 text-sm text-gray-300">
                <span>
                  {assignedQuery.data?.pagination.total ?? 0} entries · page {assignedPage} of {assignedQuery.data?.pagination.totalPages || 1}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={assignedPage <= 1}
                    onClick={() => setAssignedPage((page) => page - 1)}
                    className="min-h-10 rounded-lg border border-white/10 px-3 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={!assignedQuery.data || assignedPage >= assignedQuery.data.pagination.totalPages}
                    onClick={() => setAssignedPage((page) => page + 1)}
                    className="min-h-10 rounded-lg border border-white/10 px-3 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
      {deleting && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-profile-title"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <section className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-950 p-5 shadow-2xl">
            <h2 id="delete-profile-title" className="text-lg font-semibold text-white">
              Delete {deleting.name}?
            </h2>
            <p className="mt-2 text-sm text-gray-300">
              Historical orders, completed quotes, and shipment snapshots will remain unchanged. Direct product and variant assignments must be reassigned before deletion.
            </p>
            <p className="mt-2 text-xs text-gray-400">
              {deleting.directAssignedProductCount} direct assignments · {deleting.variantOverrideCount} variant overrides
              {deleting.isDefault
                ? ` · ${deleting.inheritedProductCount} products inherit this default`
                : ""}
            </p>
            {deleting.isDefault && (
              <label className="mt-4 block text-xs text-gray-400">
                Replacement global default
                <select
                  value={replacementDefaultId}
                  onChange={(event) => setReplacementDefaultId(event.target.value)}
                  className="product-input mt-1"
                >
                  <option value="">Select an active, verified profile</option>
                  {eligibleTargets
                    .filter((profile) => profile._id !== deleting._id)
                    .map((profile) => (
                      <option key={profile._id} value={profile._id}>
                        {profile.name} ({profile.code})
                      </option>
                    ))}
                </select>
                <span className="mt-1 block text-[11px] text-gray-500">
                  The replacement must cover every active warehouse.
                </span>
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleting(null)}
                className="min-h-10 rounded-lg border border-white/10 px-4 text-sm text-gray-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  deleteMutation.isPending ||
                  (deleting.isDefault && !replacementDefaultId)
                }
                onClick={() =>
                  deleteMutation.mutate({
                    profile: deleting,
                    replacementId: replacementDefaultId,
                  })
                }
                className="min-h-10 rounded-lg bg-red-600 px-4 text-sm font-medium text-white disabled:opacity-50"
              >
                {deleteMutation.isPending ? "Deleting..." : "Confirm delete"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default ShippingPackagingProfilesPanel;
