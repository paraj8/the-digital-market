import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { useLocation } from "react-router-dom";

interface UseDismissibleDropdownResult<
  TTrigger extends HTMLElement,
  TDropdown extends HTMLElement
> {
  triggerRef: RefObject<TTrigger | null>;
  dropdownRef: RefObject<TDropdown | null>;
}

function useDismissibleDropdown<
  TTrigger extends HTMLElement = HTMLElement,
  TDropdown extends HTMLElement = HTMLElement
>(
  open: boolean,
  onClose: () => void
): UseDismissibleDropdownResult<TTrigger, TDropdown> {
  const triggerRef = useRef<TTrigger>(null);
  const dropdownRef = useRef<TDropdown>(null);
  const onCloseRef = useRef(onClose);
  const location = useLocation();
  const { key, pathname, search, hash } = location;
  const previousLocation = useRef({ key, pathname, search, hash });

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      const path = event.composedPath();
      const isInside = [triggerRef.current, dropdownRef.current].some(
        (element) =>
          element !== null &&
          (element === target ||
            (target instanceof Node && element.contains(target)) ||
            path.includes(element))
      );

      if (!isInside) {
        onCloseRef.current();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    const previous = previousLocation.current;
    if (
      open &&
      (previous.key !== key ||
        previous.pathname !== pathname ||
        previous.search !== search ||
        previous.hash !== hash)
    ) {
      onCloseRef.current();
    }
    previousLocation.current = { key, pathname, search, hash };
  }, [hash, key, open, pathname, search]);

  return { triggerRef, dropdownRef };
}

export default useDismissibleDropdown;
