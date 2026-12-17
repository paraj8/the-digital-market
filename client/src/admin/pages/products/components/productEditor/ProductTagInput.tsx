import { forwardRef, useImperativeHandle, useState } from "react";
import { parseTags } from "./tagUtils";

export interface ProductTagInputHandle {
  commitPendingTag: () => string[];
}

interface ProductTagInputProps {
  tags: string[];
  onChange: (tags: string[]) => void;
}

const ProductTagInput = forwardRef<ProductTagInputHandle, ProductTagInputProps>(
  ({ tags, onChange }, ref) => {
    const [draft, setDraft] = useState("");

    const commitDraft = (rawValue = draft) => {
      const nextTags = parseTags(rawValue, tags);
      if (nextTags.length !== tags.length ||
          nextTags.some((tag, index) => tag !== tags[index])) {
        onChange(nextTags);
      }
      setDraft("");
    };

    useImperativeHandle(ref, () => ({
      commitPendingTag: () => {
        const nextTags = parseTags(draft, tags);
        if (draft.trim()) onChange(nextTags);
        setDraft("");
        return nextTags;
      },
    }));

    const removeTag = (tagToRemove: string) => {
      onChange(tags.filter((tag) => tag !== tagToRemove));
    };

    return (
      <div>
        <label className="mb-2 block text-sm font-medium text-gray-300">
          Product tags
        </label>

        <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-2 focus-within:border-violet-500">
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex min-h-8 max-w-full items-center gap-1 rounded-lg border border-violet-400/25 bg-violet-500/10 px-2.5 py-1 text-xs text-violet-200"
            >
              <span className="break-words">{tag}</span>
              <button
                type="button"
                onClick={() => removeTag(tag)}
                aria-label={`Remove ${tag}`}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-violet-200 hover:bg-violet-500/20"
              >
                <span aria-hidden="true">x</span>
              </button>
            </span>
          ))}

          <input
            type="text"
            value={draft}
            onChange={(event) => {
              const value = event.target.value;
              if (value.includes(",")) {
                const nextTags = parseTags(value, tags);
                onChange(nextTags);
                setDraft("");
                return;
              }
              setDraft(value);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                commitDraft();
              } else if (event.key === "," || event.key === "NumpadComma") {
                event.preventDefault();
                commitDraft();
              } else if (event.key === "Backspace" && draft === "" && tags.length > 0) {
                event.preventDefault();
                removeTag(tags[tags.length - 1]);
              }
            }}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData("text");
              if (/[,\n\r]/.test(pasted)) {
                event.preventDefault();
                onChange(parseTags(`${draft}${pasted}`, tags));
                setDraft("");
              }
            }}
            onBlur={() => {
              if (draft.trim()) commitDraft();
            }}
            placeholder="Type a tag..."
            className="min-h-8 min-w-[140px] flex-1 border-0 bg-transparent px-1 text-sm text-white outline-none placeholder:text-gray-500"
          />

          <button
            type="button"
            onClick={() => commitDraft()}
            disabled={!draft.trim()}
            className="min-h-11 shrink-0 rounded-lg border border-violet-400/30 px-3 text-sm text-violet-200 hover:bg-violet-500/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Add
          </button>
        </div>

        <p className="mt-2 text-xs text-gray-500">
          Separate tags using commas or press Enter to add a tag.
        </p>
      </div>
    );
  }
);

ProductTagInput.displayName = "ProductTagInput";

export default ProductTagInput;
