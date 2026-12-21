import { FiStar } from "react-icons/fi";

type RatingValue = number | string | null | undefined;

interface ProductRatingProps {
  ratingsAverage?: RatingValue;
  ratingsCount?: RatingValue;
  size?: "compact" | "regular" | "large";
  className?: string;
  showLabel?: boolean;
}

const DEFAULT_RATING = 4.5;

function toFiniteNumber(value: RatingValue): number | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }

  if (typeof value !== "string" || value.trim() === "") {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function getStarFills(rating: number): ("full" | "half" | "empty")[] {
  const roundedRating = Math.round(rating * 2) / 2;

  return Array.from({ length: 5 }, (_, index) => {
    const starValue = index + 1;
    if (roundedRating >= starValue) {
      return "full";
    }
    if (roundedRating >= starValue - 0.5) {
      return "half";
    }
    return "empty";
  });
}

function ProductRating({
  ratingsAverage,
  ratingsCount,
  size = "regular",
  className = "",
  showLabel = true,
}: ProductRatingProps) {
  const average = toFiniteNumber(ratingsAverage);
  const count = toFiniteNumber(ratingsCount);
  const hasCustomerRatings = count !== undefined && count > 0;
  const hasValidAverage =
    average !== undefined && average >= 0 && average <= 5;
  const displayRating = hasCustomerRatings
    ? hasValidAverage
      ? average
      : 0
    : DEFAULT_RATING;
  const reviewCount = count?.toLocaleString();
  const reviewLabel = `${reviewCount} review${count === 1 ? "" : "s"}`;
  const visibleLabel = hasCustomerRatings
    ? hasValidAverage
      ? `${average.toFixed(1)}/5 · ${reviewLabel}`
      : `Rating unavailable · ${reviewLabel}`
    : "4.5/5 · Default score · Not yet reviewed";
  const accessibleLabel = hasCustomerRatings
    ? hasValidAverage
      ? `${average.toFixed(1)} out of 5 stars; ${reviewLabel}`
      : `Rating unavailable; ${reviewLabel}`
    : "4.5 out of 5 stars. Default score; not yet reviewed.";
  const starSize = size === "compact" ? 12 : size === "large" ? 24 : 16;
  const starDimensions =
    size === "compact"
      ? "h-3 w-3"
      : size === "large"
        ? "h-6 w-6"
        : "h-4 w-4";
  const fills = getStarFills(displayRating);

  return (
    <div
      role="img"
      aria-label={accessibleLabel}
      className={`flex min-w-0 flex-col items-start gap-0.5 ${className}`}
    >
      <span aria-hidden="true" className="inline-flex shrink-0 items-center gap-0.5">
        {fills.map((fill, index) => (
          <span
            key={index}
            data-star-fill={fill}
            className={`relative inline-flex ${starDimensions} shrink-0`}
          >
            <FiStar
              size={starSize}
              className="absolute inset-0 text-[var(--customer-text-muted)]"
            />
            {fill === "full" && (
              <FiStar
                size={starSize}
                fill="currentColor"
                className="absolute inset-0 text-amber-400"
              />
            )}
            {fill === "half" && (
              <span className="absolute inset-y-0 left-0 w-1/2 overflow-hidden">
                <FiStar
                  size={starSize}
                  fill="currentColor"
                  className="absolute left-0 top-0 max-w-none text-amber-400"
                />
              </span>
            )}
          </span>
        ))}
      </span>
      {showLabel && (
        <span
          aria-hidden="true"
          className={`break-words text-[var(--customer-text-muted)] ${
            size === "compact"
              ? "text-[10px] leading-tight md:text-xs"
              : size === "large"
                ? "text-base"
                : "text-sm"
          }`}
        >
          {visibleLabel}
        </span>
      )}
    </div>
  );
}

export default ProductRating;
