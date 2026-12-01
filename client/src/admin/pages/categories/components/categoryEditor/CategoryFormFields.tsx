import { useState, type ChangeEvent, type FocusEvent, type KeyboardEvent } from "react";
import { FiChevronDown } from "react-icons/fi";

import CategoryImageUpload from "./CategoryImageUpload";
import {
  CATEGORY_ICON_OPTIONS,
  getCategoryIconOption,
} from "../../../../../shared/utils/categoryIcons";

interface CategoryFormFieldsProps {
  name: string;
  description: string;
  icon: string;
  isActive: boolean;
  sortOrder: number;
  image: File | null;
  existingImageUrl?: string;

  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onIconChange: (value: string) => void;
  onIsActiveChange: (value: boolean) => void;
  onSortOrderChange: (value: number) => void;
  onImageChange: (file: File | null) => void;

  disabled?: boolean;
}

function CategoryFormFields({
  name,
  description,
  icon,
  isActive,
  sortOrder,
  image,
  existingImageUrl,
  onNameChange,
  onDescriptionChange,
  onIconChange,
  onIsActiveChange,
  onSortOrderChange,
  onImageChange,
  disabled = false,
}: CategoryFormFieldsProps) {
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const selectedIconOption = getCategoryIconOption(icon);
  const SelectedIcon = selectedIconOption.Icon;

  const handleIconPickerBlur = (
    event: FocusEvent<HTMLDivElement>
  ) => {
    if (
      !(event.relatedTarget instanceof Node) ||
      !event.currentTarget.contains(event.relatedTarget)
    ) {
      setIconPickerOpen(false);
    }
  };

  const handleIconPickerKeyDown = (
    event: KeyboardEvent<HTMLDivElement>
  ) => {
    if (event.key === "Escape") {
      setIconPickerOpen(false);
    }
  };

  const handleSortOrderChange = (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const value = Number(event.target.value);

    onSortOrderChange(
      Number.isNaN(value) ? 0 : Math.max(0, value)
    );
  };

  return (
    <div className="space-y-6">
      {/* Category Name */}
      <div>
        <label
          htmlFor="category-name"
          className="mb-2 block text-sm font-medium text-gray-300"
        >
          Category Name
        </label>

        <input
          id="category-name"
          type="text"
          value={name}
          onChange={(event) =>
            onNameChange(event.target.value)
          }
          placeholder="e.g. Electronics"
          disabled={disabled}
          required
          className="
            w-full rounded-xl
            border border-white/10
            bg-slate-800/70
            px-4 py-3
            text-sm text-white
            outline-none
            placeholder:text-gray-500
            transition
            focus:border-violet-500
            focus:ring-1
            focus:ring-violet-500/30
            disabled:cursor-not-allowed
            disabled:opacity-50
          "
        />
      </div>

      {/* Description */}
      <div>
        <label
          htmlFor="category-description"
          className="mb-2 block text-sm font-medium text-gray-300"
        >
          Description
        </label>

        <textarea
          id="category-description"
          value={description}
          onChange={(event) =>
            onDescriptionChange(event.target.value)
          }
          placeholder="Enter a short description for this category..."
          rows={4}
          disabled={disabled}
          className="
            w-full resize-none rounded-xl
            border border-white/10
            bg-slate-800/70
            px-4 py-3
            text-sm text-white
            outline-none
            placeholder:text-gray-500
            transition
            focus:border-violet-500
            focus:ring-1
            focus:ring-violet-500/30
            disabled:cursor-not-allowed
            disabled:opacity-50
          "
        />
      </div>

      {/* Category Icon */}
      <div>
        <label
          id="category-icon-label"
          className="mb-2 block text-sm font-medium text-gray-300"
        >
          Category Icon
        </label>

        <div
          className="relative"
          onBlur={handleIconPickerBlur}
          onKeyDown={handleIconPickerKeyDown}
        >
          <button
            type="button"
            aria-labelledby="category-icon-label"
            aria-haspopup="listbox"
            aria-expanded={iconPickerOpen}
            aria-controls="category-icon-options"
            disabled={disabled}
            onClick={() => setIconPickerOpen((open) => !open)}
            className="
              flex w-full items-center gap-3
              rounded-xl border border-white/10
              bg-slate-800/70 px-4 py-3
              text-left text-sm text-white
              transition hover:bg-slate-800
              disabled:cursor-not-allowed disabled:opacity-50
            "
          >
            <SelectedIcon size={20} className="text-violet-300" />
            <span className="flex-1">{selectedIconOption.label}</span>
            <span className="text-xs text-gray-500">
              {selectedIconOption.id}
            </span>
            <FiChevronDown
              aria-hidden="true"
              className={`transition-transform ${iconPickerOpen ? "rotate-180" : ""}`}
            />
          </button>

          {iconPickerOpen && (
            <div
              id="category-icon-options"
              role="listbox"
              aria-labelledby="category-icon-label"
              className="
                absolute z-30 mt-2 grid max-h-64 w-full
                grid-cols-1 gap-1 overflow-y-auto
                rounded-xl border border-white/10
                bg-slate-900 p-2 shadow-xl
                sm:grid-cols-2
              "
            >
              {CATEGORY_ICON_OPTIONS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="option"
                  aria-selected={icon === id}
                  disabled={disabled}
                  onClick={() => {
                    onIconChange(id);
                    setIconPickerOpen(false);
                  }}
                  className="
                    flex min-w-0 items-center gap-3
                    rounded-lg px-3 py-2
                    text-left text-sm text-gray-300
                    transition hover:bg-white/10 hover:text-white
                    aria-selected:bg-violet-500/15
                    aria-selected:text-violet-200
                    disabled:cursor-not-allowed disabled:opacity-50
                  "
                >
                  <Icon size={18} className="shrink-0 text-violet-300" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  <span className="text-[11px] text-gray-500">{id}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Image */}
      <CategoryImageUpload
        value={image}
        existingImageUrl={existingImageUrl}
        onChange={onImageChange}
        disabled={disabled}
      />

      {/* Sort Order + Status */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        {/* Sort Order */}
        <div>
          <label
            htmlFor="category-sort-order"
            className="mb-2 block text-sm font-medium text-gray-300"
          >
            Sort Order
          </label>

          <input
            id="category-sort-order"
            type="number"
            min={0}
            value={sortOrder}
            onChange={handleSortOrderChange}
            disabled={disabled}
            className="
              w-full rounded-xl
              border border-white/10
              bg-slate-800/70
              px-4 py-3
              text-sm text-white
              outline-none
              transition
              focus:border-violet-500
              focus:ring-1
              focus:ring-violet-500/30
              disabled:cursor-not-allowed
              disabled:opacity-50
            "
          />

          <p className="mt-1.5 text-xs text-gray-500">
            Lower numbers appear first.
          </p>
        </div>

        {/* Status */}
        <div>
          <label
            htmlFor="category-status"
            className="mb-2 block text-sm font-medium text-gray-300"
          >
            Status
          </label>

          <button
            id="category-status"
            type="button"
            role="switch"
            aria-checked={isActive}
            aria-label="Category status"
            onClick={() =>
              onIsActiveChange(!isActive)
            }
            disabled={disabled}
            className="
              flex w-full items-center justify-between
              rounded-xl
              border border-white/10
              bg-slate-800/70
              px-4 py-3
              text-sm
              transition
              hover:bg-slate-800
              disabled:cursor-not-allowed
              disabled:opacity-50
            "
          >
            <span className="text-gray-300">
              {isActive ? "Active" : "Inactive"}
            </span>

            <span
              className={`
                relative h-6 w-11 rounded-full
                transition-colors
                ${
                  isActive
                    ? "bg-violet-600"
                    : "bg-gray-600"
                }
              `}
            >
              <span
                className={`
                  absolute left-1 top-1 h-4 w-4
                  rounded-full bg-white
                  shadow-sm transition-transform
                  ${
                    isActive
                      ? "translate-x-5"
                      : "translate-x-0"
                  }
                `}
              />
            </span>
          </button>

          <p className="mt-1.5 text-xs text-gray-500">
            Inactive categories won't be shown to customers.
          </p>
        </div>
      </div>
    </div>
  );
}

export default CategoryFormFields;