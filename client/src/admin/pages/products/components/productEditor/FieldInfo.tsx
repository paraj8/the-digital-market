import { useEffect, useId, useRef, useState } from "react";
import { Info } from "lucide-react";

interface FieldInfoProps {
  content: string;
}

function FieldInfo({ content }: FieldInfoProps) {
  const id = useId();
  const containerRef = useRef<HTMLSpanElement>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const dismiss = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };

    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [isOpen]);

  return (
    <span ref={containerRef} className="relative inline-flex">
      <button
        type="button"
        aria-label="More information"
        aria-describedby={isOpen ? id : undefined}
        aria-expanded={isOpen}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setIsOpen(true);
        }}
        onMouseEnter={() => setIsOpen(true)}
        onMouseLeave={() => setIsOpen(false)}
        onFocus={() => setIsOpen(true)}
        onBlur={() => setIsOpen(false)}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-gray-500 hover:bg-white/10 hover:text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
      >
        <Info size={13} aria-hidden="true" />
      </button>
      {isOpen && (
        <span
          id={id}
          role="tooltip"
          className="fixed inset-x-4 bottom-4 z-50 max-w-[calc(100vw-2rem)] break-words rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-left text-xs leading-5 text-gray-200 shadow-xl sm:absolute sm:inset-x-auto sm:bottom-full sm:left-1/2 sm:mb-2 sm:w-64 sm:-translate-x-1/2"
        >
          {content}
        </span>
      )}
    </span>
  );
}

export default FieldInfo;
