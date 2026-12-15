const { ShippingError } = require("./shipping_errors");

const normalizeLowerIsBetter = (value, min, max) =>
  max === min ? 1 : (max - value) / (max - min);

const getWeightSum = (weights, candidate) =>
  Object.entries(weights).reduce(
    (sum, [key, weight]) =>
      Number.isFinite(candidate[key]) && weight > 0 ? sum + weight : sum,
    0
  );

const selectCourier = (candidates, weights) => {
  const comparisons = candidates.map((candidate) => ({
    providerId: candidate.providerId,
    serviceable: candidate.serviceable === true,
    estimatedCost: candidate.estimatedCost ?? null,
    currency: candidate.currency ?? null,
    estimatedDeliveryDays: candidate.estimatedDeliveryDays ?? null,
    historicalPerformance: candidate.historicalPerformance ?? null,
    selected: false,
    score: null,
    reason: candidate.serviceable
      ? null
      : candidate.reason || "Not serviceable for all shipment origins.",
  }));
  const serviceable = comparisons.filter(
    (candidate) => candidate.serviceable
  );
  const eligible = serviceable.filter(
    (candidate) =>
      Number.isFinite(candidate.estimatedCost) &&
      candidate.estimatedCost >= 0 &&
      typeof candidate.currency === "string" &&
      candidate.currency.trim().length > 0
  );
  for (const candidate of serviceable) {
    if (!eligible.includes(candidate)) {
      candidate.reason = "A comparable rate estimate is unavailable.";
    }
  }

  if (eligible.length === 0) {
    throw new ShippingError(
      "No courier is both serviceable and rateable for this shipment.",
      422,
      "NO_ELIGIBLE_PROVIDER",
      { comparisons }
    );
  }

  const costValues = eligible.map((candidate) => candidate.estimatedCost);
  const etaValues = eligible
    .map((candidate) => candidate.estimatedDeliveryDays)
    .filter(Number.isFinite);
  const currencies = new Set(
    eligible.map((candidate) => candidate.currency).filter(Boolean)
  );
  if (currencies.size > 1) {
    throw new ShippingError(
      "Courier rates returned in different currencies cannot be compared.",
      502,
      "SHIPPING_PROVIDER_CURRENCY_MISMATCH"
    );
  }

  for (const candidate of eligible) {
    const signals = {};
    if (Number.isFinite(candidate.estimatedCost)) {
      signals.cost = normalizeLowerIsBetter(
        candidate.estimatedCost,
        Math.min(...costValues),
        Math.max(...costValues)
      );
    }
    if (Number.isFinite(candidate.estimatedDeliveryDays)) {
      signals.eta = normalizeLowerIsBetter(
        candidate.estimatedDeliveryDays,
        Math.min(...etaValues),
        Math.max(...etaValues)
      );
    }
    if (Number.isFinite(candidate.historicalPerformance)) {
      signals.performance = candidate.historicalPerformance;
    }
    const availableWeight = getWeightSum(weights, signals);
    const weightedScore = Object.entries(weights).reduce(
      (total, [key, weight]) =>
        Number.isFinite(signals[key])
          ? total + signals[key] * weight
          : total,
      0
    );
    candidate.score =
      availableWeight > 0 ? weightedScore / availableWeight : 0;
    candidate.reason =
      "Scored using configured weights for available cost, ETA, and historical performance data.";
  }

  eligible.sort(
    (left, right) =>
      right.score - left.score ||
      (left.providerId < right.providerId
        ? -1
        : left.providerId > right.providerId
          ? 1
          : 0)
  );
  eligible[0].selected = true;
  const selected = eligible[0];
  return {
    providerId: selected.providerId,
    reason: `Selected ${selected.providerId} using the configured courier score; ties are broken by provider ID.`,
    comparisons,
  };
};

module.exports = { selectCourier };
