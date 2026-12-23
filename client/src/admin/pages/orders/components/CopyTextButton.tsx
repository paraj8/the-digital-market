import { useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyTextButtonProps {
  value: string;
  label: string;
  className?: string;
}

function CopyTextButton({
  value,
  label,
  className = "",
}: CopyTextButtonProps) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">(
    "idle"
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  };

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={`Copy ${label}`}
        title={`Copy ${label}`}
        className={`inline-flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-xs text-gray-300 transition hover:bg-white/5 ${className}`}
      >
        {copyState === "copied" ? <Check size={14} /> : <Copy size={14} />}
        <span>{copyState === "copied" ? "Copied" : "Copy"}</span>
      </button>
      {copyState === "error" && (
        <span role="alert" className="text-xs text-red-300">
          Copy unavailable
        </span>
      )}
    </span>
  );
}

export default CopyTextButton;
