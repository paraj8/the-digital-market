import { useEffect, useMemo, useRef, useState } from "react";
import type { ProductImage } from "../../../../../shared/types/product";
import { ArrowDown, ArrowUp, ImagePlus, Star, X } from "lucide-react";

interface ProductImageUploadProps {
  existingImages?: ProductImage[];
  onChange: (
    files: File[],
    remainingExistingImages: ProductImage[],
    imageOrder: string[]
  ) => void;
}

type ImageEntry =
  | { key: string; kind: "existing"; image: ProductImage }
  | { key: string; kind: "new"; file: File };

const existingEntry = (image: ProductImage): ImageEntry => ({
  key: `existing:${image.publicId}`,
  kind: "existing",
  image,
});

function ProductImageUpload({
  existingImages = [],
  onChange,
}: ProductImageUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const nextFileId = useRef(0);
  const [entries, setEntries] = useState<ImageEntry[]>(() =>
    existingImages.map(existingEntry)
  );
  const previewUrls = useMemo(
    () =>
      new Map(
        entries
          .filter((entry): entry is Extract<ImageEntry, { kind: "new" }> =>
            entry.kind === "new"
          )
          .map((entry) => [entry.key, URL.createObjectURL(entry.file)])
      ),
    [entries]
  );

  useEffect(
    () => () => previewUrls.forEach((url) => URL.revokeObjectURL(url)),
    [previewUrls]
  );

  const publish = (nextEntries: ImageEntry[]) => {
    const files = nextEntries
      .filter((entry): entry is Extract<ImageEntry, { kind: "new" }> =>
        entry.kind === "new"
      )
      .map((entry) => entry.file);
    const remaining = nextEntries
      .filter((entry): entry is Extract<ImageEntry, { kind: "existing" }> =>
        entry.kind === "existing"
      )
      .map((entry) => entry.image);
    const fileIndex = new Map(
      nextEntries
        .filter((entry): entry is Extract<ImageEntry, { kind: "new" }> =>
          entry.kind === "new"
        )
        .map((entry, index) => [entry.key, index])
    );
    onChange(
      files,
      remaining,
      nextEntries.map((entry) =>
        entry.kind === "existing"
          ? entry.key
          : `new:${fileIndex.get(entry.key)}`
      )
    );
  };

  const addFiles = (files: File[]) => {
    const additions = files
      .filter((file) => file.type.startsWith("image/"))
      .map((file): ImageEntry => ({
        key: `new-file-${nextFileId.current++}`,
        kind: "new",
        file,
      }));
    if (additions.length === 0) return;
    const nextEntries = [...entries, ...additions];
    setEntries(nextEntries);
    publish(nextEntries);
  };

  const moveEntry = (index: number, offset: -1 | 1) => {
    const destination = index + offset;
    if (destination < 0 || destination >= entries.length) return;
    const nextEntries = [...entries];
    [nextEntries[index], nextEntries[destination]] = [
      nextEntries[destination],
      nextEntries[index],
    ];
    setEntries(nextEntries);
    publish(nextEntries);
  };

  const removeEntry = (key: string) => {
    const nextEntries = entries.filter((entry) => entry.key !== key);
    setEntries(nextEntries);
    publish(nextEntries);
  };

  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-white">Product images</h3>
        <p className="mt-1 text-xs text-gray-400">
          Reorder images; the first image is used as the primary product image.
        </p>
      </div>

      {entries.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {entries.map((entry, index) => (
            <div
              key={entry.key}
              className="group relative aspect-square overflow-hidden rounded-xl border border-white/10 bg-slate-800"
            >
              <img
                src={
                  entry.kind === "existing"
                    ? entry.image.url
                    : previewUrls.get(entry.key)
                }
                alt={`Product image ${index + 1}`}
                className="h-full w-full object-cover"
              />
              {index === 0 && (
                <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-violet-600 px-2 py-1 text-[10px] font-medium text-white">
                  <Star size={11} /> Primary
                </span>
              )}
              <div className="absolute right-2 top-2 flex gap-1">
                <button
                  type="button"
                  aria-label={`Move image ${index + 1} earlier`}
                  disabled={index === 0}
                  onClick={() => moveEntry(index, -1)}
                  className="rounded-md bg-black/70 p-1.5 text-white disabled:opacity-40"
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  aria-label={`Move image ${index + 1} later`}
                  disabled={index === entries.length - 1}
                  onClick={() => moveEntry(index, 1)}
                  className="rounded-md bg-black/70 p-1.5 text-white disabled:opacity-40"
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  aria-label={`Remove image ${index + 1}`}
                  onClick={() => removeEntry(entry.key)}
                  className="rounded-md bg-black/70 p-1.5 text-white hover:bg-red-600"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          addFiles(Array.from(event.dataTransfer.files));
        }}
        className="flex min-h-24 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 bg-white/5 text-sm text-gray-300 transition hover:border-violet-500/50 hover:bg-violet-500/5"
      >
        <ImagePlus size={22} />
        Add or drop images
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
    </section>
  );
}

export default ProductImageUpload;
