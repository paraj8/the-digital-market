export const formatOrderReference = (
  orderId: string | null | undefined
): string => {
  const normalized = String(orderId || "").trim();
  if (!normalized) return "N/A";
  return `#${normalized.slice(-8).toUpperCase()}`;
};
