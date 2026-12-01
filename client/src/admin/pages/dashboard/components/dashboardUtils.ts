const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
});

export const formatInr = (amount: number) => inrFormatter.format(amount);

export const formatCount = (value: number) =>
  new Intl.NumberFormat("en-IN").format(value);

export const formatDashboardDate = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));

export const formatRelativeTime = (value: string) => {
  const timestamp = new Date(value).getTime();
  const difference = timestamp - Date.now();
  const absoluteDifference = Math.abs(difference);
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 31_536_000_000],
    ["month", 2_592_000_000],
    ["day", 86_400_000],
    ["hour", 3_600_000],
    ["minute", 60_000],
  ];
  const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const unit = units.find(([, milliseconds]) => absoluteDifference >= milliseconds);
  if (!unit) {
    return relative.format(Math.round(difference / 1_000), "second");
  }
  return relative.format(Math.round(difference / unit[1]), unit[0]);
};

export const formatVariantLabel = (
  attributes: Record<string, string> | null,
  sku: string
) => {
  if (!attributes || Object.keys(attributes).length === 0) {
    return sku;
  }
  return Object.entries(attributes)
    .map(([name, value]) => `${name}: ${value}`)
    .join(" / ");
};

export const statusBadgeClass = (status: string) => {
  switch (status) {
    case "paid":
    case "delivered":
      return "bg-emerald-500/10 text-emerald-300";
    case "pending":
      return "bg-amber-500/10 text-amber-300";
    case "confirmed":
    case "processing":
      return "bg-blue-500/10 text-blue-300";
    case "shipped":
      return "bg-violet-500/10 text-violet-300";
    case "failed":
    case "cancelled":
    case "refunded":
      return "bg-red-500/10 text-red-300";
    default:
      return "bg-slate-500/10 text-gray-300";
  }
};
