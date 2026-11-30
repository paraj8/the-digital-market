import { useState } from "react";
import { isAxiosError } from "axios";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  type DragEndEvent,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  FiAlertCircle,
  FiArrowLeft,
  FiCheck,
  FiLoader,
  FiMenu,
  FiRefreshCw,
  FiSave,
} from "react-icons/fi";
import { useQueryClient } from "@tanstack/react-query";

import type { Category } from "../../../../shared/types/category";
import {
  type ArrangedProduct,
  type ProductArrangement,
  type ProductArrangementScope,
} from "../../../api/adminProductApi";
import {
  useAdminProductArrangement,
  useSaveProductArrangement,
} from "../../../hooks/useAdminProductArrangement";

interface ProductArrangementPanelProps {
  categories: Category[];
  onCancel: () => void;
}

interface SortableProductRowProps {
  product: ArrangedProduct;
  position: number;
}

function SortableProductRow({
  product,
  position,
}: SortableProductRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: product._id });

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={`grid grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-3 border-b border-white/5 px-3 py-3 last:border-0 sm:px-5 ${
        isDragging
          ? "relative z-10 rounded-xl border border-violet-500/40 bg-slate-800 shadow-xl"
          : "bg-transparent"
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${product.title}`}
        className="flex h-11 w-11 touch-none items-center justify-center rounded-xl border border-white/10 bg-slate-800/80 text-gray-400 transition hover:border-violet-500/40 hover:text-violet-300 active:scale-95"
      >
        <FiMenu size={19} />
      </button>

      <span className="w-8 text-center text-sm font-semibold tabular-nums text-gray-500">
        {position + 1}
      </span>

      <div className="flex min-w-0 items-center gap-3">
        {product.images[0]?.url ? (
          <img
            src={product.images[0].url}
            alt=""
            loading="lazy"
            className="h-12 w-12 shrink-0 rounded-lg border border-white/10 object-cover"
          />
        ) : (
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-slate-800 text-xs text-gray-600">
            No image
          </div>
        )}

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-white">
            {product.title}
          </p>
          <p className="mt-1 truncate text-xs text-gray-500">
            {product.category?.name ?? "Uncategorized"}
            <span className="px-1.5 text-gray-700">·</span>
            {product.sku}
          </p>
        </div>

        <div className="hidden shrink-0 items-center gap-4 sm:flex">
          <span className="text-sm text-gray-300">
            ₹{product.salePrice > 0 ? product.salePrice : product.price}
          </span>
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${
              product.isActive
                ? "bg-emerald-500/10 text-emerald-300"
                : "bg-gray-500/10 text-gray-400"
            }`}
          >
            {product.isActive ? "Active" : "Inactive"}
          </span>
        </div>

        <span
          className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-medium sm:hidden ${
            product.isActive
              ? "bg-emerald-500/10 text-emerald-300"
              : "bg-gray-500/10 text-gray-400"
          }`}
        >
          {product.isActive ? "Active" : "Inactive"}
        </span>
      </div>
    </li>
  );
}

function ProductArrangementPanel({
  categories,
  onCancel,
}: ProductArrangementPanelProps) {
  const queryClient = useQueryClient();
  const [scope, setScope] =
    useState<ProductArrangementScope>("global");
  const [categoryId, setCategoryId] = useState("");
  const scopeKey = `${scope}:${scope === "category" ? categoryId : ""}`;
  const arrangementQuery = useAdminProductArrangement(
    scope,
    scope === "category" ? categoryId : undefined
  );
  const saveMutation = useSaveProductArrangement();

  const original = arrangementQuery.data ?? null;
  const [draftState, setDraftState] = useState<{
    scopeKey: string;
    products: ArrangedProduct[];
  } | null>(null);
  const draft =
    draftState?.scopeKey === scopeKey
      ? draftState.products
      : original?.products ?? [];
  const [saveError, setSaveError] = useState<string | null>(null);
  const [hasConflict, setHasConflict] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 180, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const isDirty = Boolean(
    original &&
      (draft.length !== original.products.length ||
        draft.some(
          (product, index) =>
            product._id !== original.products[index]?._id
        ))
  );

  const confirmDiscard = () =>
    !isDirty ||
    window.confirm(
      "Discard your unsaved product order changes?"
    );

  const handleScopeChange = (
    event: React.ChangeEvent<HTMLSelectElement>
  ) => {
    const nextScope = event.target.value as ProductArrangementScope;
    if (nextScope === scope || !confirmDiscard()) {
      return;
    }

    setDraftState(null);
    setSaveError(null);
    setHasConflict(false);
    setScope(nextScope);
  };

  const handleCategoryChange = (
    event: React.ChangeEvent<HTMLSelectElement>
  ) => {
    const nextCategoryId = event.target.value;
    if (nextCategoryId === categoryId || !confirmDiscard()) {
      return;
    }

    setDraftState(null);
    setSaveError(null);
    setHasConflict(false);
    setCategoryId(nextCategoryId);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }

    const oldIndex = draft.findIndex(
        (product) => product._id === active.id
      );
    const newIndex = draft.findIndex(
        (product) => product._id === over.id
      );
    if (oldIndex < 0 || newIndex < 0) {
      return;
    }

    setDraftState({
      scopeKey,
      products: arrayMove(draft, oldIndex, newIndex),
    });
    setSaveError(null);
  };

  const handleReload = async () => {
    if (isDirty && !confirmDiscard()) {
      return;
    }

    setSaveError(null);
    const result = await arrangementQuery.refetch();
    if (result.isError || !result.data) {
      setSaveError(
        result.error instanceof Error
          ? result.error.message
          : "Unable to reload the product arrangement."
      );
      return;
    }

    setDraftState(null);
    setHasConflict(false);
    queryClient.setQueryData(
      [
        "admin-product-arrangement",
        scope,
        scope === "category" ? categoryId : undefined,
      ],
      result.data
    );
  };

  const handleSave = async () => {
    if (!original || !isDirty || hasConflict) {
      return;
    }

    setSaveError(null);
    try {
      const response = await saveMutation.mutateAsync({
        scope,
        ...(scope === "category" ? { categoryId } : {}),
        expectedRevision: original.revision,
        productIds: draft.map((product) => product._id),
      });

      const saved = response.data;
      if (
        !Number.isInteger(saved?.revision) ||
        saved.total !== draft.length ||
        saved.scope.type !== scope ||
        (scope === "category" &&
          saved.scope.categoryId !== categoryId)
      ) {
        const result = await arrangementQuery.refetch();
        if (result.isError || !result.data) {
          setHasConflict(true);
          setSaveError(
            "The order was saved, but the latest arrangement could not be reloaded. Reload before continuing."
          );
          return;
        }

        setDraftState(null);
        setHasConflict(false);
        queryClient.setQueryData(
          [
            "admin-product-arrangement",
            scope,
            scope === "category" ? categoryId : undefined,
          ],
          result.data
        );
        return;
      }

      const savedProducts = draft.map((product, position) => ({
        ...product,
        position,
      }));
      const nextArrangement: ProductArrangement = {
        ...original,
        revision: saved.revision,
        products: savedProducts,
        total: saved.total,
      };

      setDraftState(null);
      setHasConflict(false);
      queryClient.setQueryData(
        [
          "admin-product-arrangement",
          scope,
          scope === "category" ? categoryId : undefined,
        ],
        nextArrangement
      );
    } catch (error: unknown) {
      if (isAxiosError(error) && error.response?.status === 409) {
        setHasConflict(true);
        setSaveError(
          "Another administrator changed this order. Your draft is still here; reload the latest order before saving again."
        );
        return;
      }

      if (isAxiosError(error) && error.response?.status === 413) {
        setSaveError(
          "This arrangement exceeds the current 2,500-product save limit. Your draft has not been saved."
        );
        return;
      }

      setSaveError(
        "Unable to save the product order. Your draft is still available."
      );
    }
  };

  const handleCancel = () => {
    if (saveMutation.isPending || !confirmDiscard()) {
      return;
    }
    onCancel();
  };

  const loadError =
    arrangementQuery.error instanceof Error
      ? arrangementQuery.error.message
      : "Unable to load the product arrangement.";
  const isLoading =
    arrangementQuery.isLoading || arrangementQuery.isFetching;
  const canSave =
    Boolean(original) &&
    isDirty &&
    !hasConflict &&
    !arrangementQuery.isError &&
    !isLoading &&
    !saveMutation.isPending;
  const selectedCategory = categories.find(
    (category) => category._id === categoryId
  );

  return (
    <section className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">
            Arrange Products
          </h1>
          <p className="mt-1 text-sm text-gray-400">
            Drag products into the order you want. Changes are saved only when
            you choose Save Order.
          </p>
        </div>

        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={handleCancel}
            disabled={saveMutation.isPending}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/10 bg-slate-800/70 px-4 py-2.5 text-sm font-medium text-gray-300 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FiArrowLeft size={16} />
            Back
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!canSave}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saveMutation.isPending ? (
              <FiLoader className="animate-spin" size={16} />
            ) : (
              <FiSave size={16} />
            )}
            {saveMutation.isPending ? "Saving..." : "Save Order"}
          </button>
        </div>
      </header>

      <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <label className="flex-1 space-y-2">
            <span className="text-xs font-medium uppercase tracking-wide text-gray-500">
              Arrangement scope
            </span>
            <select
              value={scope}
              onChange={handleScopeChange}
              disabled={saveMutation.isPending}
              className="w-full rounded-xl border border-white/10 bg-slate-800/70 px-3.5 py-3 text-sm text-white outline-none focus:border-violet-500 disabled:opacity-60 sm:max-w-xs"
            >
              <option value="global">Global products</option>
              <option value="category">One category</option>
            </select>
          </label>

          {scope === "category" && (
            <label className="flex-1 space-y-2">
              <span className="text-xs font-medium uppercase tracking-wide text-gray-500">
                Category
              </span>
              <select
                value={categoryId}
                onChange={handleCategoryChange}
                disabled={saveMutation.isPending || categories.length === 0}
                className="w-full rounded-xl border border-white/10 bg-slate-800/70 px-3.5 py-3 text-sm text-white outline-none focus:border-violet-500 disabled:opacity-60 sm:max-w-sm"
              >
                <option value="">Choose a category</option>
                {categories.map((category) => (
                  <option key={category._id} value={category._id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="flex min-h-11 items-center gap-2 text-sm">
            {isDirty ? (
              <>
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                <span className="font-medium text-amber-300">
                  Unsaved changes
                </span>
              </>
            ) : original ? (
              <>
                <FiCheck className="text-emerald-400" size={16} />
                <span className="text-gray-400">Order saved</span>
              </>
            ) : null}
          </div>
        </div>
      </div>

      {scope === "category" && categories.length === 0 && (
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-8 text-center text-sm text-gray-400">
          No categories are available to arrange.
        </div>
      )}

      {scope === "category" &&
        categories.length > 0 &&
        !categoryId && (
          <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-8 text-center text-sm text-gray-400">
            Choose a category to load its products.
          </div>
        )}

      {scope === "category" &&
        categoryId &&
        selectedCategory &&
        !isLoading &&
        !arrangementQuery.isError &&
        original && (
          <p className="text-sm text-gray-400">
            Showing all products in{" "}
            <span className="font-medium text-gray-200">
              {selectedCategory.name}
            </span>
            , including inactive products.
          </p>
        )}

      {isLoading && (
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-12 text-center">
          <FiLoader
            className="mx-auto animate-spin text-violet-400"
            size={24}
          />
          <p className="mt-3 text-sm text-gray-400">
            Loading the complete arrangement...
          </p>
        </div>
      )}

      {arrangementQuery.isError && !isLoading && (
        <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-6 text-center">
          <FiAlertCircle className="mx-auto text-red-400" size={22} />
          <p className="mt-3 text-sm text-red-300">{loadError}</p>
          <button
            type="button"
            onClick={handleReload}
            disabled={arrangementQuery.isFetching}
            className="mt-4 inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-red-400/20 px-4 py-2 text-sm text-red-200 transition hover:bg-red-500/10 disabled:opacity-50"
          >
            <FiRefreshCw size={14} />
            Retry loading
          </button>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className={`rounded-2xl border p-4 text-sm ${
            hasConflict
              ? "border-amber-400/20 bg-amber-400/5 text-amber-200"
              : "border-red-500/20 bg-red-500/5 text-red-300"
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2">
              <FiAlertCircle className="mt-0.5 shrink-0" size={16} />
              <p>{saveError}</p>
            </div>
            {hasConflict && (
              <button
                type="button"
                onClick={handleReload}
                disabled={arrangementQuery.isFetching}
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-amber-300/20 px-3 py-2 text-sm font-medium text-amber-100 transition hover:bg-amber-300/10 disabled:opacity-50"
              >
                <FiRefreshCw size={14} />
                Reload latest order
              </button>
            )}
          </div>
        </div>
      )}

      {original && !isLoading && !arrangementQuery.isError && (
        original.total === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-10 text-center">
            <p className="text-sm font-medium text-gray-300">
              No products in this arrangement.
            </p>
            <p className="mt-1 text-xs text-gray-500">
              Products added to this scope will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900/60">
            <div className="flex items-center justify-between border-b border-white/10 bg-slate-800/40 px-4 py-3 sm:px-5">
              <p className="text-sm font-medium text-gray-300">
                {original.total}{" "}
                {original.total === 1 ? "product" : "products"}
              </p>
              <p className="text-xs text-gray-500">
                Drag using the handle to reorder
              </p>
            </div>

            <DndContext
              sensors={sensors}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={draft.map((product) => product._id)}
                strategy={verticalListSortingStrategy}
              >
                <ol className="max-h-[65vh] overflow-y-auto overscroll-contain">
                  {draft.map((product, index) => (
                    <SortableProductRow
                      key={product._id}
                      product={product}
                      position={index}
                    />
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
          </div>
        )
      )}

      {original && original.total > 2500 && (
        <p className="text-sm text-amber-300">
          This arrangement exceeds the backend save limit of 2,500 products.
          You can inspect the complete order, but it cannot be saved yet.
        </p>
      )}
    </section>
  );
}

export default ProductArrangementPanel;
