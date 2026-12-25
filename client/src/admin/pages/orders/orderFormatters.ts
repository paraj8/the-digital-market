export function formatStatusLabel(value: string | null | undefined): string {
  if (!value) return "Not available";
  const operatorLabels: Record<string, string> = {
    booking_unknown: "Shipment confirmation required",
    cancellation_unknown: "Cancellation confirmation required",
    deducted: "Stock allocated",
  };
  if (operatorLabels[value]) return operatorLabels[value];
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function formatInrAmount(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatCurrencyAmount(
  amount: number,
  currency: string | null | undefined
): string {
  const resolvedCurrency = currency || "INR";
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: resolvedCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${resolvedCurrency} ${amount.toFixed(2)}`;
  }
}

export function formatPackageWeight(weightKg: number): string {
  if (weightKg < 1) {
    return `${Math.round(weightKg * 1000)} g`;
  }
  return `${new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 2,
  }).format(weightKg)} kg`;
}

export function formatCentimeters(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 2,
  }).format(value);
}
export { formatOrderReference } from "../../../shared/orderReference";

