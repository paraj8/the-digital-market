import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CircleDollarSign,
  FileText,
  Image,
  Layers3,
  ReceiptText,
  Truck,
  Warehouse,
} from "lucide-react";

import type { Product } from "../../../../../shared/types/product";
import type {
  AdminPackingPolicy,
  AdminProduct,
} from "./types";
import type { AdminWarehouse } from "../../../../api/adminWarehouseApi";

import ProductImageUpload from "./ProductImageUpload";
import ProductFormActions from "./ProductFormActions";
import ProductVariantsFields from "./ProductVariantsFields";
import WarehouseInventoryFields from "./WarehouseInventoryFields";
import BasicInfoFields from "./fields/BasicInfoFields";
import PricingFields from "./fields/PricingFields";
import InventoryFields from "./fields/InventoryFields";
import ShippingFields from "./fields/ShippingFields";
import defaultPackingPolicy from "./packingPolicyDefaults";
import ProductSettingsFields from "./fields/ProductSettingsFields";
import ComplianceFields from "./fields/ComplianceFields";
import ProductTagInput, {
  type ProductTagInputHandle,
} from "./ProductTagInput";
import { getShippingPackagingProfiles } from "../../../../api/shippingPackagingProfileApi";
import { normalizeTags } from "./tagUtils";

interface ProductFormProps {
  product?: Product | null;
  mode: "create" | "edit";
  isSubmitting?: boolean;

  categories?: {
    _id: string;
    name: string;
  }[];
  warehouses?: AdminWarehouse[];
  isLoadingWarehouses?: boolean;
  warehouseError?: boolean;

  onSubmit: (
    data: Partial<AdminProduct>,
    files: File[],
    remainingExistingImages: Product["images"],
    imageOrder?: string[]
  ) => void;

  onClose: () => void;
}

const defaultForm: Partial<AdminProduct> = {
  title: "",
  brand: "",
  shortDescription: "",
  description: "",

  costPrice: 0,
  price: 0,
  salePrice: 0,

  gstRate: 18,
  gstIncluded: true,

  stock: 0,
  inventoryMode: "legacy",
  legacyStock: null,
  warehouseInventory: [],
  lowStockThreshold: 5,
  trackInventory: true,
  allowBackorder: false,

  weight: 0,
  weightInGrams: 0,
  length: 0,
  width: 0,
  height: 0,

  shippingRequired: true,
  shippingClass: "light",
  shippingChargeType: "free",
  packagingType: null,

  isActive: true,
  isFeatured: false,
  returnable: false,
  codAvailable: true,

  isDigital: false,
  downloadUrl: "",

  hsnCode: "",

  tags: [],
  hasVariants: false,
  variantAttributes: [],
  variants: [],
  packingPolicy: { ...defaultPackingPolicy },
  packagingProfileId: null,
};

const toEditorPackingPolicy = (
  policy?: Product["packingPolicy"] | null
): AdminPackingPolicy => ({
  ...defaultPackingPolicy,
  ...(policy ?? {}),
  maxStackLoadGrams: Math.round(
    Number(policy?.maxStackLoadKg || 0) * 1000
  ),
  measurementBasisConfirmed:
    policy?.measurementBasis ===
    "sellable_unit_excluding_outer_packaging",
  verifyPackingRules: false,
});

const getInitialForm = (
  product?: Product | null
): Partial<AdminProduct> => {
  if (!product) {
    return { ...defaultForm };
  }

  return {
    ...defaultForm,
    ...product,
    tags: normalizeTags(product.tags),
    packingPolicy: toEditorPackingPolicy(product.packingPolicy),
    weightInGrams:
      product.isDigital
        ? 0
        : product.weightUnit === "kg"
          ? Math.round((product.weight || 0) * 1000)
          : Math.round((product.weight || 0) * 1000),
    hasVariants:
      product.hasVariants ??
      Boolean(product.variants?.length),
    variantAttributes:
      product.variantAttributes ?? [],
    variants: (product.variants ?? []).map((variant) => ({
      ...variant,
      packingPolicy: variant.packingPolicy
        ? toEditorPackingPolicy(variant.packingPolicy)
        : undefined,
      weightInGrams:
        variant.weightUnit === "kg" || variant.weight !== undefined
          ? Math.round((variant.weight || 0) * 1000)
          : 0,
    })),
    inventoryMode: product.inventoryMode ?? "legacy",
    warehouseInventory: (product.warehouseInventory ?? []).map(
      (assignment) => ({
        ...assignment,
        initialQuantity: assignment.quantity,
      })
    ),
  };
};

function ProductForm({
  product,
  mode,
  isSubmitting = false,
  categories = [],
  warehouses = [],
  isLoadingWarehouses = false,
  warehouseError = false,
  onSubmit,
  onClose,
}: ProductFormProps) {
  /*
   * ProductForm is remounted by ProductFormModal
   * whenever the product or mode changes.
   */
  const [form, setForm] =
    useState<Partial<AdminProduct>>(() =>
      getInitialForm(product)
    );
  const [initialFormSnapshot] = useState(() =>
    JSON.stringify(getInitialForm(product))
  );
  const [validationError, setValidationError] =
    useState("");
  const tagInputRef = useRef<ProductTagInputHandle>(null);
  const packagingProfilesQuery = useQuery({
    queryKey: ["admin-shipping-packaging-profiles", "product-editor"],
    queryFn: () =>
      getShippingPackagingProfiles({
        page: 1,
        limit: 100,
        status: "all",
      }),
    retry: false,
  });
  const packagingProfiles = useMemo(
    () => packagingProfilesQuery.data?.records ?? [],
    [packagingProfilesQuery.data?.records]
  );
  const availablePackagingProfiles = packagingProfiles.filter(
    (profile) =>
      profile.isActive &&
      profile.isVerified &&
      !profile.archivedAt
  );
  const profilesForSelectedType = availablePackagingProfiles.filter((profile) =>
    form.packagingType === "envelope"
      ? profile.type === "courier_bag" && profile.geometry === "flexible_bag"
      : form.packagingType === "carton"
        ? profile.type === "carton" && profile.geometry !== "flexible_bag"
        : false
  );

  const showValidationError = (
    message: string,
    selector?: string
  ) => {
    setValidationError(message);
    if (selector) {
      window.requestAnimationFrame(() => {
        const element = document.querySelector<HTMLElement>(selector);
        element?.scrollIntoView({ behavior: "smooth", block: "center" });
        element?.focus();
      });
    }
  };

  /*
   * New image files selected by the user.
   */
  const [selectedFiles, setSelectedFiles] =
    useState<File[]>([]);
  const [imageOrder, setImageOrder] = useState<string[]>();

  /*
   * Existing images that the user has kept.
   *
   * In edit mode, this allows the parent component
   * to tell the backend which existing images remain.
   */
  const [
    remainingExistingImages,
    setRemainingExistingImages,
  ] = useState<Product["images"]>(
    product?.images ?? []
  );
  const [initialImagesSnapshot] = useState(() =>
    JSON.stringify(product?.images ?? [])
  );
  const hasUnsavedChanges =
    JSON.stringify(form) !== initialFormSnapshot ||
    selectedFiles.length > 0 ||
    JSON.stringify(remainingExistingImages) !== initialImagesSnapshot;

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [form, hasUnsavedChanges]);

  /*
   * =========================================
   * HANDLE FIELD CHANGE
   * =========================================
   */

  const handleChange = (
    event: ChangeEvent<
      HTMLInputElement |
        HTMLTextAreaElement |
        HTMLSelectElement
    >
  ) => {
    const target = event.target;

    const {
      name,
      value,
      type,
    } = target;

    /*
     * Checkbox
     */
    if (type === "checkbox") {
      const checked = (
        target as HTMLInputElement
      ).checked;
      if (name === "combineWithOthers" || name === "requiresSeparatePackaging") {
        setForm((previous) => {
          const policy = previous.packingPolicy ?? defaultPackingPolicy;
          if (name === "combineWithOthers") {
            return {
              ...previous,
              packingPolicy: {
                ...policy,
                combineWithOthers: checked,
                consolidationMode: checked ? "combine" : "separate",
                requiresSeparatePackaging: checked ? false : policy.requiresSeparatePackaging,
              },
            };
          }
          return {
            ...previous,
            packingPolicy: {
              ...policy,
              requiresSeparatePackaging: checked,
              consolidationMode: checked ? "separate" : "combine",
              combineWithOthers: !checked,
            },
          };
        });
        return;
      }

      setForm((previous) => ({
        ...previous,
        [name]: checked,
      }));

      return;
    }

    if (name === "inventoryMode" && value === "warehouse") {
      setForm((previous) => ({
        ...previous,
        inventoryMode: "warehouse",
        legacyStock: previous.legacyStock ?? previous.stock ?? 0,
        trackInventory: true,
        allowBackorder: false,
      }));
      return;
    }

    /*
     * Number input
     */
    if (type === "number") {
      setForm((previous) => ({
        ...previous,
        [name]:
          value === ""
            ? 0
            : Number(value),
      }));

      return;
    }

    /*
     * Text / select / textarea
     */
    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  /*
   * =========================================
   * HANDLE IMAGE CHANGE
   * =========================================
   */

  const handleImagesChange = (
    files: File[],
    remainingImages: Product["images"],
    order: string[]
  ) => {
    setSelectedFiles(files);
    setRemainingExistingImages(
      remainingImages
    );
    setImageOrder(order);
  };

  const handleClose = () => {
    if (
      hasUnsavedChanges &&
      !window.confirm("Discard unsaved product changes?")
    ) {
      return;
    }
    onClose();
  };

  /*
   * =========================================
   * HANDLE SUBMIT
   * =========================================
   */

  const handleSubmit = (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (isSubmitting) return;
    setValidationError("");

    if (!form.isDigital) {
      const weightInGrams = form.weightInGrams;
      if (
        !Number.isFinite(weightInGrams) ||
        (weightInGrams ?? 0) <= 0
      ) {
        showValidationError(
          "Physical products require a positive weight in grams.",
          '[name="weightInGrams"]'
        );
        return;
      }
      if (form.packagingType !== "envelope" && form.packagingType !== "carton") {
        showValidationError(
          "Choose Envelope or Carton packaging for this physical product.",
          '[name="packagingType"]'
        );
        return;
      }
    }

    if (form.hasVariants) {
      const attributes = form.variantAttributes ?? [];
      const variants = form.variants ?? [];
      const attributeNames = attributes.map((attribute) =>
        attribute.name.trim().toLowerCase()
      );

      if (
        attributes.length === 0 ||
        attributeNames.some((name) => !name) ||
        new Set(attributeNames).size !== attributeNames.length ||
        attributes.some(
          (attribute) =>
            attribute.values.length === 0 ||
            new Set(
              attribute.values.map((value) =>
                value.trim().toLowerCase()
              )
            ).size !== attribute.values.length
        )
      ) {
        setValidationError(
          "Add unique attribute names and at least one unique value for each."
        );
        return;
      }

      if (!variants.some((variant) => variant.isActive)) {
        setValidationError("At least one variant must be active.");
        return;
      }

      const combinations = variants.map((variant) =>
        JSON.stringify(
          attributes.map(({ name }) => [
            name,
            variant.attributes[name] ?? "",
          ])
        )
      );
      if (
        variants.some(
          (variant) =>
            Object.keys(variant.attributes).length !== attributes.length ||
            attributes.some(
              ({ name, values }) =>
                !values.includes(variant.attributes[name])
            )
        ) ||
        new Set(combinations).size !== combinations.length
      ) {
        setValidationError(
          "Generate combinations again so every variant matches the current attributes."
        );
        return;
      }

      const variantSkus = variants
        .map((variant) => variant.sku.trim().toUpperCase())
        .filter(Boolean);

      if (new Set(variantSkus).size !== variantSkus.length) {
        setValidationError("Variant SKUs must be unique.");
        return;
      }

      const invalidVariant = variants.some(
        (variant) =>
          !Number.isFinite(variant.costPrice) ||
          variant.costPrice < 0 ||
          !Number.isFinite(variant.price) ||
          (variant.isActive && variant.price <= 0) ||
          !Number.isFinite(variant.salePrice) ||
          variant.salePrice < 0 ||
          (variant.salePrice > 0 &&
            variant.salePrice > variant.price) ||
          !Number.isInteger(variant.stock) ||
          variant.stock < 0
      );

      if (invalidVariant) {
        setValidationError(
          "Each variant needs valid pricing and a whole-number stock quantity. Sale price cannot exceed regular price."
        );
        return;
      }

      if (
        !form.isDigital &&
        variants.some(
          (variant) =>
            !variant._id &&
            (            !Number.isFinite(Number(variant.weightInGrams)) ||
              Number(variant.weightInGrams) <= 0 ||
              !Number.isFinite(Number(variant.length)) ||
              Number(variant.length) <= 0 ||
              !Number.isFinite(Number(variant.width)) ||
              Number(variant.width) <= 0 ||
              !Number.isFinite(Number(variant.height)) ||
              Number(variant.height) <= 0)
        )
      ) {
        showValidationError(
          "New physical variants require positive weight and dimensions.",
          "[data-variant-shipping]"
        );
        return;
      }
    }

    if (form.inventoryMode === "warehouse") {
      const assignments = form.warehouseInventory ?? [];
      if (assignments.length === 0) {
        setValidationError(
          "Assign at least one warehouse before enabling warehouse inventory."
        );
        return;
      }

      const assignmentKeys = assignments.map((assignment) => {
        const variantIdentity = assignment.variantId
          ? `id:${assignment.variantId}`
          : assignment.variantAttributes
            ? `attributes:${JSON.stringify(
                Object.entries(assignment.variantAttributes).sort(
                  ([left], [right]) => left.localeCompare(right)
                )
              )}`
            : "base";
        return `${assignment.warehouseId}:${variantIdentity}`;
      });
      if (
        assignments.some(
          (assignment) =>
            !assignment.warehouseId ||
            !Number.isInteger(assignment.quantity) ||
            assignment.quantity < 0
        ) ||
        new Set(assignmentKeys).size !== assignmentKeys.length
      ) {
        setValidationError(
          "Each warehouse and variant must have a unique assignment with a whole-number quantity of zero or more."
        );
        return;
      }

      const variantAssignmentsAreValid = assignments.every(
        (assignment) => {
          if (!form.hasVariants) {
            return !assignment.variantId && !assignment.variantAttributes;
          }
          return (form.variants ?? []).some((variant) => {
            if (
              assignment.variantId &&
              variant._id === assignment.variantId
            ) {
              return true;
            }
            if (!assignment.variantAttributes) {
              return false;
            }
            const candidateAttributes = Object.entries(
              variant.attributes
            ).sort(([left], [right]) => left.localeCompare(right));
            const assignedAttributes = Object.entries(
              assignment.variantAttributes
            ).sort(([left], [right]) => left.localeCompare(right));
            return (
              JSON.stringify(candidateAttributes) ===
              JSON.stringify(assignedAttributes)
            );
          });
        }
      );
      if (!variantAssignmentsAreValid) {
        setValidationError(
          "Every warehouse assignment must reference an existing product variant."
        );
        return;
      }
    }

    const submittedTags = tagInputRef.current?.commitPendingTag() ?? form.tags ?? [];
    onSubmit(
      {
        ...form,
        tags: submittedTags,
      },
      selectedFiles,
      remainingExistingImages,
      imageOrder
    );
  };

  /*
   * Existing Cloudinary images.
   *
   * ProductImageUpload displays and manages
   * these images.
   */
  const existingImages =
    product?.images ?? [];

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-5"
    >
      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(250px,3fr)]">
        <div className="min-w-0 space-y-5">
          <details className="rounded-xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
            <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-white">
              <Image size={17} className="text-violet-300" /> Product media
            </summary>
            <div className="mt-5">
              <ProductImageUpload
                existingImages={existingImages}
                onChange={handleImagesChange}
              />
            </div>
          </details>

          <details open className="rounded-xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
            <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-white">
              <FileText size={17} className="text-violet-300" /> General information
            </summary>
            <div className="mt-5">
              <BasicInfoFields
                form={form}
                onChange={handleChange}
                categories={categories}
              />
            </div>
          </details>

          <details open className="rounded-xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
            <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-white">
              <CircleDollarSign size={17} className="text-violet-300" /> Pricing and inventory
            </summary>
            <div className="mt-5 space-y-6">
              {form.hasVariants ? (
                <p className="text-xs text-gray-400">
                  Pricing and sellable stock are managed on each variant.
                </p>
              ) : (
                <PricingFields form={form} onChange={handleChange} />
              )}
              <InventoryFields
                form={form}
                warehouseModeLocked={product?.inventoryMode === "warehouse"}
                hasVariants={Boolean(form.hasVariants)}
                onChange={handleChange}
              />
            </div>
          </details>

          <details open className="rounded-xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
            <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-white">
              <Layers3 size={17} className="text-violet-300" /> Options and variants
            </summary>
            <div className="mt-5">
              <ProductVariantsFields
                enabled={Boolean(form.hasVariants)}
                inventoryMode={form.inventoryMode ?? "legacy"}
                hasWarehouseAssignments={(form.warehouseInventory ?? []).length > 0}
                attributes={form.variantAttributes ?? []}
                variants={form.variants ?? []}
                basePrice={form.price ?? 0}
                baseSalePrice={form.salePrice ?? 0}
                baseCostPrice={form.costPrice ?? 0}
                baseWeightInGrams={form.weightInGrams ?? 0}
                baseLength={form.length ?? 0}
                baseWidth={form.width ?? 0}
                baseHeight={form.height ?? 0}
                onEnabledChange={(hasVariants) =>
                  setForm((previous) => ({ ...previous, hasVariants }))
                }
                onAttributesChange={(variantAttributes) =>
                  setForm((previous) => ({ ...previous, variantAttributes }))
                }
                onVariantsChange={(variants) =>
                  setForm((previous) => ({ ...previous, variants }))
                }
              />
            </div>
          </details>

          {form.inventoryMode === "warehouse" && (
            <details open className="rounded-xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
              <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-white">
                <Warehouse size={17} className="text-violet-300" /> Warehouse inventory
              </summary>
              <div className="mt-5">
                <WarehouseInventoryFields
                  form={form}
                  warehouses={warehouses}
                  isLoadingWarehouses={isLoadingWarehouses}
                  warehouseError={warehouseError}
                  onChange={(warehouseInventory) =>
                    setForm((previous) => ({ ...previous, warehouseInventory }))
                  }
                />
              </div>
            </details>
          )}

          <details open className="rounded-xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
            <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-white">
              <Truck size={17} className="text-violet-300" /> Shipping and dimensions
            </summary>
            <div className="mt-5 space-y-5">
              <ShippingFields form={form} onChange={handleChange} />
              <section className="rounded-lg border border-white/10 bg-slate-950/30 p-3 text-sm">
                <p className="text-xs font-medium uppercase tracking-wide text-gray-400">
                  Automatic package selection
                </p>
                {packagingProfilesQuery.isLoading ? (
                  <p className="mt-2 text-gray-300">
                    Checking verified packaging availability...
                  </p>
                ) : packagingProfilesQuery.isError ? (
                  <p role="alert" className="mt-2 text-amber-200">
                    Packaging availability could not be checked. Shipping readiness will need review.
                  </p>
                ) : form.packagingType ? (
                  <p className="mt-2 text-gray-200">
                    The catalog has {profilesForSelectedType.length} active, verified{" "}
                    {form.packagingType === "envelope" ? "Packaging Polybag" : "Corrugated Box"}{" "}
                    profiles. Only compatible profiles are eligible for automatic selection.
                  </p>
                ) : (
                  <p className="mt-2 text-amber-200">
                    Select a packaging type. Untyped legacy products are retained for review; existing assignments are not changed here.
                  </p>
                )}
              </section>
              <details className="rounded-lg border border-white/10 bg-slate-950/20 p-3">
                <summary className="cursor-pointer text-sm font-medium text-gray-200">
                  Advanced Packaging Settings
                </summary>
                <div className="mt-3 space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs text-gray-400">
                      Shipping charge
                      <select
                        name="shippingChargeType"
                        value={form.shippingChargeType ?? "free"}
                        onChange={handleChange}
                        disabled={form.isDigital === true}
                        className="product-input mt-1"
                      >
                        <option value="free">Free shipping</option>
                        <option value="charge">Charge courier estimate</option>
                      </select>
                    </label>
                  </div>
                  <p className="text-xs text-gray-400">
                    Profile assignments, verified packing policies, and special handling are managed outside the normal product listing flow.
                  </p>
                </div>
              </details>
            </div>
          </details>

          <details className="rounded-xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
            <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-white">
              <ReceiptText size={17} className="text-violet-300" /> Tax and additional information
            </summary>
            <div className="mt-5">
              <ComplianceFields form={form} onChange={handleChange} />
            </div>
          </details>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-4 lg:self-start">
          <section className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <ProductSettingsFields form={form} onChange={handleChange} />
          </section>

          <section className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <ProductTagInput
              ref={tagInputRef}
              tags={form.tags ?? []}
              onChange={(tags) =>
                setForm((previous) => ({
                  ...previous,
                  tags,
                }))
              }
            />
          </section>

          <section className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <h3 className="text-sm font-semibold text-white">Readiness checklist</h3>
            <div className="mt-3 space-y-2 text-xs">
              {[
                ["Title", Boolean(form.title?.trim())],
                ["Category", Boolean(
                  typeof form.category === "object"
                    ? form.category?._id
                    : form.category
                )],
                ["Pricing", Number(form.price) > 0],
                ["Physical weight", Boolean(form.isDigital || Number(form.weightInGrams) > 0)],
                ["Active status", Boolean(form.isActive)],
              ].map(([label, complete]) => (
                <div key={String(label)} className="flex items-center justify-between gap-3">
                  <span className="text-gray-400">{String(label)}</span>
                  <span className={complete ? "text-emerald-400" : "text-amber-300"}>
                    {complete ? "Ready" : "Needed"}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>

      {validationError && (
        <p role="alert" className="text-sm text-red-400">
          {validationError}
        </p>
      )}

      {/* ===================================== */}
      {/* FORM ACTIONS */}
      {/* ===================================== */}

      <ProductFormActions
        onClose={handleClose}
        isSubmitting={isSubmitting}
        mode={mode}
      />
    </form>
  );
}

export default ProductForm;