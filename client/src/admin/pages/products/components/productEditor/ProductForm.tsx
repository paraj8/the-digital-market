import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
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
import PackingRulesFields from "./PackingRulesFields";
import FieldInfo from "./FieldInfo";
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
  ) => Promise<void>;

  onClose: () => void;
}

type ProductTab =
  | "general"
  | "media"
  | "pricing"
  | "inventory"
  | "variants"
  | "shipping"
  | "tax";

const tabs: {
  id: ProductTab;
  label: string;
  Icon: typeof FileText;
}[] = [
  { id: "general", label: "General", Icon: FileText },
  { id: "media", label: "Media", Icon: Image },
  { id: "pricing", label: "Pricing", Icon: CircleDollarSign },
  { id: "inventory", label: "Inventory", Icon: Warehouse },
  { id: "variants", label: "Variants", Icon: Layers3 },
  { id: "shipping", label: "Shipping", Icon: Truck },
  { id: "tax", label: "Tax & More", Icon: ReceiptText },
];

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
          : 0,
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
        variant.weightUnit === "kg"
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
  const [packingRuleError, setPackingRuleError] =
    useState("");
  const [advancedPackingOpen, setAdvancedPackingOpen] =
    useState(false);
  const [activeTab, setActiveTab] = useState<ProductTab>("general");
  const [invalidTabs, setInvalidTabs] = useState<Set<ProductTab>>(
    () => new Set()
  );
  const tabRefs = useRef<
    Partial<Record<ProductTab, HTMLButtonElement>>
  >({});
  const tabListRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pendingFocusRef = useRef<{
    tab: ProductTab;
    selector: string;
  } | null>(null);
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
  const compatibleProfilesForProduct = profilesForSelectedType.filter(
    (profile) => {
      const compatibilityClass =
        form.packingPolicy?.compatibilityClass
          ? String(form.packingPolicy.compatibilityClass)
              .trim()
              .toLowerCase()
          : null;
      if (
        compatibilityClass &&
        !profile.compatiblePackingClasses.includes(compatibilityClass)
      ) {
        return false;
      }
      const profileClasses = profile.compatiblePackingClasses
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean);
      return (
        profileClasses.length === 0 ||
        profileClasses.includes(String(form.shippingClass ?? "light"))
      );
    }
  );

  const showValidationError = (
    message: string,
    selector?: string,
    tab: ProductTab = activeTab
  ) => {
    setValidationError(message);
    setInvalidTabs((previous) => new Set(previous).add(tab));
    setActiveTab(tab);
    if (selector) {
      pendingFocusRef.current = { tab, selector };
    }
  };

  const showPackingRuleError = (message: string) => {
    setPackingRuleError(message);
    setAdvancedPackingOpen(true);
    showValidationError(
      message,
      "[data-packing-rules]",
      "shipping"
    );
  };

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending || pending.tab !== activeTab) return;
    const frame = window.requestAnimationFrame(() => {
      const element = document.querySelector<HTMLElement>(pending.selector);
      element?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      element?.focus();
      pendingFocusRef.current = null;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTab]);

  useEffect(() => {
    const isDesktop =
      typeof window.matchMedia !== "function" ||
      window.matchMedia("(min-width: 768px)").matches;
    if (isDesktop) {
      tabRefs.current[activeTab]?.scrollIntoView?.({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });
      return;
    }

    if (!pendingFocusRef.current) {
      contentRef.current?.scrollTo?.({ top: 0 });
    }

    const container = tabListRef.current;
    const selectedTab = tabRefs.current[activeTab];
    if (!container || !selectedTab) return;

    const containerRect = container.getBoundingClientRect();
    const tabRect = selectedTab.getBoundingClientRect();
    if (tabRect.left < containerRect.left) {
      container.scrollLeft -= containerRect.left - tabRect.left;
    } else if (tabRect.right > containerRect.right) {
      container.scrollLeft += tabRect.right - containerRect.right;
    }
  }, [activeTab]);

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

    if (name === "inventoryMode" && value === "legacy") {
      const currentStock = (form.warehouseInventory ?? []).reduce(
        (sum, assignment) => sum + Number(assignment.quantity || 0),
        0
      );
      const fallbackStock =
        form.hasVariants
          ? (form.variants ?? []).reduce(
              (sum, variant) =>
                sum +
                Number(
                  variant.legacyStock ?? variant.stock ?? 0
                ),
              0
            )
          : Number(form.legacyStock ?? form.stock ?? 0);
      const resultingStock =
        currentStock > 0 ? currentStock : fallbackStock;
      const variantSummary =
        form.hasVariants
          ? (form.variants ?? [])
              .map((variant) => {
                const warehouseStock = (form.warehouseInventory ?? [])
                  .filter((assignment) =>
                    assignment.variantId
                      ? assignment.variantId === variant._id
                      : assignment.variantAttributes &&
                        Object.entries(assignment.variantAttributes).every(
                          ([name, value]) =>
                            variant.attributes[name] === value
                        )
                  )
                  .reduce(
                    (sum, assignment) =>
                      sum + Number(assignment.quantity || 0),
                    0
                  );
                const proposed =
                  warehouseStock > 0
                    ? warehouseStock
                    : Number(
                        variant.legacyStock ?? variant.stock ?? 0
                      );
                return `${variant.sku}: ${proposed}`;
              })
              .join("\n")
          : "";
      if (
        form.inventoryMode === "warehouse" &&
        !window.confirm(
          `Switch to product-level inventory?\nCurrent warehouse stock: ${currentStock} units\nProposed product-level stock: ${resultingStock} units${variantSummary ? `\n\nVariant quantities:\n${variantSummary}` : ""}\nAny active reservations or unresolved fulfillment will block this transition.`
        )
      ) {
        return;
      }
      setForm((previous) => ({
        ...previous,
        inventoryMode: "legacy",
        stock: resultingStock,
        legacyStock: resultingStock,
        warehouseInventory: [],
        trackInventory: previous.trackInventory ?? true,
      }));
      return;
    }

    if (name === "inventoryMode" && value === "warehouse") {
      const currentStock =
        form.hasVariants
          ? (form.variants ?? []).reduce(
              (sum, variant) =>
                sum + Number(variant.legacyStock ?? variant.stock ?? 0),
              0
            )
          : Number(form.legacyStock ?? form.stock ?? 0);
      const proposedStock = (form.warehouseInventory ?? []).reduce(
        (sum, assignment) => sum + Number(assignment.quantity || 0),
        0
      );
      if (
        form.inventoryMode !== "warehouse" &&
        !window.confirm(
          `Switch to warehouse inventory?\nCurrent product-level stock: ${currentStock} units\nProposed assigned warehouse stock: ${proposedStock} units\nAssign exact stock without adding or losing units before saving.`
        )
      ) {
        return;
      }
      setForm((previous) => ({
        ...previous,
        inventoryMode: "warehouse",
        legacyStock: previous.legacyStock ?? previous.stock ?? 0,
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

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (isSubmitting) return;
    setValidationError("");
    setInvalidTabs(new Set());
    setPackingRuleError("");

    if (!form.title?.trim()) {
      showValidationError(
        "Enter a product title.",
        '[name="title"]',
        "general"
      );
      return;
    }
    const categoryId =
      typeof form.category === "object"
        ? form.category?._id
        : form.category;
    if (!categoryId) {
      showValidationError(
        "Select a category.",
        '[name="category"]',
        "general"
      );
      return;
    }

    if (!form.isDigital) {
      const weightInGrams = form.weightInGrams;
      if (
        !Number.isFinite(weightInGrams) ||
        (weightInGrams ?? 0) <= 0
      ) {
        showValidationError(
          "Physical products require a positive weight in grams.",
          '[name="weightInGrams"]',
          "shipping"
        );
        return;
      }

      if (
        form.packingPolicy?.consolidationMode === "compatible_class" &&
        !form.packingPolicy.compatibilityClass
      ) {
        showPackingRuleError(
          "This legacy packing rule requires a compatibility class. Review the existing rule before saving."
        );
        return;
      }
      if (form.packagingType !== "envelope" && form.packagingType !== "carton") {
        showValidationError(
          "Choose Envelope or Carton packaging for this physical product.",
          '[name="packagingType"]',
          "shipping"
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
        showValidationError(
          "Add unique attribute names and at least one unique value for each.",
          "[data-variant-attribute]",
          "variants"
        );
        return;
      }

      if (!variants.some((variant) => variant.isActive)) {
        showValidationError(
          "At least one variant must be active.",
          "[data-variant-active]",
          "variants"
        );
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
        showValidationError(
          "Generate combinations again so every variant matches the current attributes.",
          "[data-variant-attribute]",
          "variants"
        );
        return;
      }

      const variantSkus = variants
        .map((variant) => variant.sku.trim().toUpperCase())
        .filter(Boolean);

      if (new Set(variantSkus).size !== variantSkus.length) {
        showValidationError(
          "Variant SKUs must be unique.",
          "[data-variant-sku]",
          "variants"
        );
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
        showValidationError(
          "Each variant needs valid pricing and a whole-number stock quantity. Sale price cannot exceed regular price.",
          "[data-variant-pricing]",
          "variants"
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
          "[data-variant-shipping]",
          "variants"
        );
        return;
      }
    }

    if (form.inventoryMode === "warehouse") {
      const assignments = form.warehouseInventory ?? [];
      if (assignments.length === 0) {
        showValidationError(
          "Assign at least one warehouse before enabling warehouse inventory.",
          "[data-warehouse-assignment]",
          "inventory"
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
        showValidationError(
          "Each warehouse and variant must have a unique assignment with a whole-number quantity of zero or more.",
          "[data-warehouse-assignment]",
          "inventory"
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
        showValidationError(
          "Every warehouse assignment must reference an existing product variant.",
          "[data-warehouse-assignment]",
          "inventory"
        );
        return;
      }
    }

    const submittedTags = tagInputRef.current?.commitPendingTag() ?? form.tags ?? [];
    try {
      await onSubmit(
        {
          ...form,
          tags: submittedTags,
        },
        selectedFiles,
        remainingExistingImages,
        imageOrder
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "The product could not be saved.";
      if (
        message.includes("Compatible-class consolidation") ||
        message.toLowerCase().includes("packing policy")
      ) {
        showPackingRuleError(message);
        return;
      }
      showValidationError(
        message,
        undefined,
        activeTab
      );
    }
  };

  /*
   * Existing Cloudinary images.
   *
   * ProductImageUpload displays and manages
   * these images.
   */
  const existingImages =
    product?.images ?? [];

  const categoryId =
    typeof form.category === "object"
      ? form.category?._id
      : form.category;
  const tabIncomplete: Record<ProductTab, boolean> = {
    general: !form.title?.trim() || !categoryId,
    media: false,
    pricing: !form.hasVariants && Number(form.price) <= 0,
    inventory:
      form.inventoryMode === "warehouse" &&
      (form.warehouseInventory ?? []).length === 0,
    variants:
      Boolean(form.hasVariants) &&
      (!(form.variantAttributes ?? []).length ||
        !(form.variants ?? []).some((variant) => variant.isActive)),
    shipping:
      !form.isDigital &&
      (Number(form.weightInGrams) <= 0 ||
        !form.packagingType ||
        compatibleProfilesForProduct.length === 0),
    tax: false,
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex min-h-0 w-full min-w-0 max-w-full flex-1 flex-col overflow-hidden"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6 sm:py-3">
        <div className="hidden min-w-0 sm:block">
          <h2 className="truncate text-base font-semibold text-white sm:text-lg">
            {mode === "create"
              ? "Add Product"
              : product?.title || "Edit Product"}
          </h2>
          <div className="mt-1 flex items-center gap-2 text-xs text-gray-400">
            {product?.sku && <span className="truncate">SKU {product.sku}</span>}
            {mode === "edit" && (
              <span className={product?.isActive ? "text-emerald-300" : "text-amber-300"}>
                {product?.isActive ? "Active" : "Inactive"}
              </span>
            )}
          </div>
        </div>
        <div className="min-w-0 flex-1 pr-3 sm:hidden">
          <h2 className="truncate text-sm font-semibold text-white">
            {mode === "create" ? "Add Product" : "Edit Product"}
          </h2>
          {mode === "edit" && product?.title && (
            <p className="truncate text-xs text-gray-300">{product.title}</p>
          )}
          <div className="mt-1 flex min-w-0 items-center gap-2 text-[11px] text-gray-400">
            {product?.sku && <span className="truncate">SKU {product.sku}</span>}
            {mode === "edit" && (
              <span className={product?.isActive ? "text-emerald-300" : "text-amber-300"}>
                {product?.isActive ? "Active" : "Inactive"}
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={handleClose}
          disabled={isSubmitting}
          aria-label="Close"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-gray-400 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>

      <div className="flex min-h-0 w-full min-w-0 max-w-full flex-1 flex-col md:flex-row">
        <nav
          aria-label="Product editor sections"
          className="w-full min-w-0 shrink-0 border-b border-white/10 bg-slate-950/40 md:w-52 md:border-b-0 md:border-r"
        >
          <div
            ref={tabListRef}
            role="tablist"
            aria-label="Product details"
            className="flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-col md:overflow-visible"
          >
            {tabs.map(({ id, label, Icon }) => {
              const isInvalid = invalidTabs.has(id);
              const isIncomplete = tabIncomplete[id];
              return (
                <button
                  key={id}
                  ref={(element) => {
                    if (element) tabRefs.current[id] = element;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === id}
                  aria-controls={`product-tab-${id}`}
                  onClick={() => setActiveTab(id)}
                  className={`flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm transition md:min-h-12 md:w-full md:border-b-0 md:border-l-2 md:px-4 md:py-3 ${
                    activeTab === id
                      ? "border-violet-400 bg-violet-500/10 text-white"
                      : "border-transparent text-gray-400 hover:bg-white/[0.04] hover:text-gray-200"
                  }`}
                >
                  <Icon size={17} aria-hidden="true" />
                  <span>{label}</span>
                  <span
                    aria-label={
                      isInvalid
                        ? "Contains validation errors"
                        : isIncomplete
                          ? "Incomplete"
                          : "Complete"
                    }
                    className={`ml-auto h-2 w-2 rounded-full ${
                      isInvalid
                        ? "bg-red-400"
                        : isIncomplete
                          ? "bg-amber-300"
                          : "bg-emerald-400"
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </nav>

        <div
          ref={contentRef}
          className="min-h-0 w-full min-w-0 max-w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5"
        >
          {validationError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-200"
            >
              <AlertCircle size={16} className="mt-0.5 shrink-0" />
              {validationError}
            </div>
          )}

          <div
            id="product-tab-general"
            role="tabpanel"
            hidden={activeTab !== "general"}
            className="space-y-5"
          >
            <BasicInfoFields
              form={form}
              sku={product?.sku}
              onChange={handleChange}
              categories={categories}
            />
            <ProductSettingsFields
              section="general"
              form={form}
              onChange={handleChange}
            />
            <ProductTagInput
              ref={tagInputRef}
              tags={form.tags ?? []}
              onChange={(tags) =>
                setForm((previous) => ({ ...previous, tags }))
              }
            />
          </div>

          <div
            id="product-tab-media"
            role="tabpanel"
            hidden={activeTab !== "media"}
          >
            <ProductImageUpload
              existingImages={existingImages}
              onChange={handleImagesChange}
            />
          </div>

          <div
            id="product-tab-pricing"
            role="tabpanel"
            hidden={activeTab !== "pricing"}
          >
            {form.hasVariants ? (
              <p className="text-sm text-gray-400">
                Variant pricing is managed in the Variants tab.
              </p>
            ) : (
              <PricingFields form={form} onChange={handleChange} />
            )}
          </div>

          <div
            id="product-tab-inventory"
            role="tabpanel"
            hidden={activeTab !== "inventory"}
            className="space-y-5"
          >
            <InventoryFields
              form={form}
              warehouseModeLocked={false}
              hasVariants={Boolean(form.hasVariants)}
              onChange={handleChange}
            />
            {form.inventoryMode === "warehouse" && (
              <WarehouseInventoryFields
                form={form}
                warehouses={warehouses}
                isLoadingWarehouses={isLoadingWarehouses}
                warehouseError={warehouseError}
                onChange={(warehouseInventory) =>
                  setForm((previous) => ({
                    ...previous,
                    warehouseInventory,
                  }))
                }
              />
            )}
          </div>

          <div
            id="product-tab-variants"
            role="tabpanel"
            hidden={activeTab !== "variants"}
          >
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

          <div
            id="product-tab-shipping"
            role="tabpanel"
            hidden={activeTab !== "shipping"}
            className="space-y-5"
          >
            <ShippingFields form={form} onChange={handleChange} />
            <section className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-sm">
              <span className="flex items-center gap-1 text-xs font-medium text-gray-400">
                Automatic package selection
                <FieldInfo content="Verified compatible profiles are eligible for automatic package selection. Individual profile dimensions remain in Packaging Profiles." />
              </span>
              {packagingProfilesQuery.isLoading ? (
                <p className="mt-1 text-gray-300">Checking availability...</p>
              ) : packagingProfilesQuery.isError ? (
                <p role="alert" className="mt-1 text-amber-200">
                  Availability could not be checked.
                </p>
              ) : form.packagingType ? (
                <p className="mt-1 text-gray-200">
                  {compatibleProfilesForProduct.length} compatible verified profiles
                </p>
              ) : (
                <p className="mt-1 text-amber-200">
                  Select a packaging type.
                </p>
              )}
            </section>
            <details
              open={advancedPackingOpen}
              onToggle={(event) =>
                setAdvancedPackingOpen(event.currentTarget.open)
              }
              className="rounded-lg border border-white/10 bg-white/[0.02] p-3"
            >
              <summary className="cursor-pointer text-sm font-medium text-gray-200">
                Advanced packaging settings
              </summary>
              <div className="mt-4 space-y-4">
                <label className="block max-w-sm text-xs text-gray-400">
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
                <PackingRulesFields
                  compact
                  policy={form.packingPolicy}
                  error={packingRuleError}
                  onChange={(packingPolicy) => {
                    setPackingRuleError("");
                    setForm((previous) => ({ ...previous, packingPolicy }))
                  }}
                />
              </div>
            </details>
          </div>

          <div
            id="product-tab-tax"
            role="tabpanel"
            hidden={activeTab !== "tax"}
            className="space-y-5"
          >
            <ComplianceFields form={form} onChange={handleChange} />
            <ProductSettingsFields
              section="tax"
              form={form}
              onChange={handleChange}
            />
          </div>
        </div>
      </div>

      <ProductFormActions
        onClose={handleClose}
        isSubmitting={isSubmitting}
        mode={mode}
      />
    </form>
  );
}

export default ProductForm;