export const parseTags = (value: string, existingTags: string[] = []) => {
  const tags = [...existingTags];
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
