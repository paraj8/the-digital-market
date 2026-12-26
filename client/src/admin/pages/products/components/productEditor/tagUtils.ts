export const normalizeTags = (value: unknown): string[] => {
  const expand = (input: unknown): string[] => {
    if (Array.isArray(input)) return input.flatMap(expand);
    if (typeof input !== "string") return [];

    const tag = input.trim();
    if (!tag) return [];
    if (
      (tag.startsWith("[") && tag.endsWith("]")) ||
      (tag.startsWith('"') && tag.endsWith('"'))
    ) {
      try {
        const parsed: unknown = JSON.parse(tag);
        if (Array.isArray(parsed)) return parsed.flatMap(expand);
        if (
          typeof parsed === "string" &&
          parsed.trim().startsWith("[") &&
          parsed.trim().endsWith("]")
        ) {
          return expand(parsed);
        }
      } catch {
        // Preserve tag punctuation when it is not an encoded array.
      }
    }
    return [tag];
  };

  const seen = new Set<string>();
  return expand(value).filter((tag) => {
    const key = tag.toLocaleLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

export const parseTags = (value: string, existingTags: string[] = []) => {
  const tags = normalizeTags(existingTags);
  const seen = new Set(
    tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean)
  );

  for (const rawTag of value.split(/[,\n\r]+/)) {
    const tag = rawTag.trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }

  return tags;
};
