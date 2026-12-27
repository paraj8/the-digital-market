import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

interface CategoryOption {
  _id: string;
  name: string;
}

interface SearchableCategorySelectProps {
  categories: CategoryOption[];
  value: string;
  selectedName?: string;
  onChange: (categoryId: string) => void;
}

interface DropdownPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

function SearchableCategorySelect({
  categories,
  value,
  selectedName,
  onChange,
}: SearchableCategorySelectProps) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const triggerContainerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [position, setPosition] = useState<DropdownPosition>({
    top: 0,
    left: 0,
    width: 0,
    maxHeight: 288,
  });

  const filteredCategories = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return categories;
    return categories.filter((category) =>
      category.name.toLowerCase().includes(normalizedQuery)
    );
  }, [categories, query]);

  const selectedCategory = categories.find(
    (category) => category._id === value
  );
  const displayName =
    selectedCategory?.name ?? selectedName ?? "Select category";

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const panelWidth = Math.min(rect.width, viewportWidth - 16);
    const spaceAbove = rect.top - 8;
    const spaceBelow = viewportHeight - rect.bottom - 8;
    const availableHeight = Math.max(spaceAbove, spaceBelow);
    const maxHeight = Math.min(288, availableHeight, viewportHeight - 16);
    const left = Math.max(
      8,
      Math.min(rect.left, viewportWidth - panelWidth - 8)
    );
    const openBelow = spaceBelow >= Math.min(220, maxHeight);
    const top = openBelow
      ? rect.bottom + 8
      : spaceAbove >= Math.min(220, maxHeight)
        ? rect.top - maxHeight - 8
        : 8;

    setPosition({
      top,
      left,
      width: panelWidth,
      maxHeight,
    });
  }, []);

  const closeDropdown = useCallback((restoreFocus = false) => {
    setIsOpen(false);
    setQuery("");
    setHighlightedIndex(0);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const openDropdown = useCallback(() => {
    const selectedIndex = categories.findIndex(
      (category) => category._id === value
    );
    setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setQuery("");
    setIsOpen(true);
  }, [categories, value]);

  useEffect(() => {
    if (!isOpen) return;

    updatePosition();
    searchRef.current?.focus();

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !triggerContainerRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        closeDropdown();
      }
    };
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") closeDropdown(true);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [closeDropdown, isOpen, updatePosition]);

  const selectCategory = (categoryId: string) => {
    onChange(categoryId);
    closeDropdown();
  };

  const handleSearchKeyDown = (
    event: ReactKeyboardEvent<HTMLInputElement>
  ) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((index) =>
        Math.min(index + 1, filteredCategories.length - 1)
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && filteredCategories.length > 0) {
      event.preventDefault();
      const activeIndex = Math.min(
        highlightedIndex,
        filteredCategories.length - 1
      );
      selectCategory(filteredCategories[activeIndex]._id);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeDropdown(true);
    }
  };

  const handleTriggerKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>
  ) => {
    if (
      event.key === "ArrowDown" ||
      event.key === "ArrowUp" ||
      event.key === "Enter" ||
      event.key === " "
    ) {
      event.preventDefault();
      openDropdown();
    } else if (event.key === "Escape") {
      closeDropdown();
    }
  };

  const listboxId = `${id}-listbox`;

  return (
    <div ref={triggerContainerRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        type="button"
        name="category"
        role="combobox"
        aria-label="Category"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        onClick={() => (isOpen ? closeDropdown() : openDropdown())}
        onKeyDown={handleTriggerKeyDown}
        className="flex min-h-11 w-full min-w-0 items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-left text-sm text-white outline-none transition hover:bg-white/[0.07] focus:border-violet-500"
      >
        <span className="min-w-0 flex-1 truncate">{displayName}</span>
        <ChevronDown
          size={17}
          aria-hidden="true"
          className={`shrink-0 text-gray-400 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={panelRef}
            id={listboxId}
            role="listbox"
            aria-label="Categories"
            style={{
              position: "fixed",
              top: position.top,
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
              zIndex: 70,
            }}
            className="overflow-hidden rounded-xl border border-white/10 bg-slate-900 shadow-2xl"
          >
            <div className="border-b border-white/10 p-2">
              <input
                ref={searchRef}
                type="search"
                role="combobox"
                aria-label="Search categories"
                aria-autocomplete="list"
                aria-expanded={isOpen}
                aria-controls={listboxId}
                aria-activedescendant={
                  filteredCategories.length > 0
                    ? `${id}-option-${highlightedIndex}`
                    : undefined
                }
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setHighlightedIndex(0);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search categories..."
                className="product-input min-w-0"
              />
            </div>

            <div className="max-h-56 overflow-y-auto p-2">
              {filteredCategories.length > 0 ? (
                filteredCategories.map((category, index) => {
                  const isSelected = category._id === value;
                  return (
                    <button
                      key={category._id}
                      id={`${id}-option-${index}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setHighlightedIndex(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => selectCategory(category._id)}
                      className={`flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${
                        highlightedIndex === index
                          ? "bg-white/10 text-white"
                          : "text-gray-300 hover:bg-white/[0.06]"
                      } ${isSelected ? "text-violet-200" : ""}`}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {category.name}
                      </span>
                      {isSelected && (
                        <Check
                          size={16}
                          aria-hidden="true"
                          className="shrink-0 text-violet-300"
                        />
                      )}
                    </button>
                  );
                })
              ) : (
                <p className="px-3 py-4 text-sm text-gray-400">
                  No categories found.
                </p>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export default SearchableCategorySelect;
