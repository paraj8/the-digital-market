const MIN_REFUND_AMOUNT_PAISE = 100;

const isNonNegativePaise = (value) =>
  Number.isSafeInteger(value) && value >= 0;

const validateDeductions = ({
  forwardDeliveryDeductionPaise,
  rtoDeductionPaise,
  otherDeductionPaise,
}) => {
  const deductions = [
    forwardDeliveryDeductionPaise,
    rtoDeductionPaise,
    otherDeductionPaise,
  ];
  if (!deductions.every(isNonNegativePaise)) {
    throw new RefundValidationError(
      "Deductions must be non-negative whole numbers of paise.",
      "INVALID_REFUND_DEDUCTIONS"
    );
  }
  return deductions.reduce((total, amount) => total + amount, 0);
};

const calculateSuggestedRefund = (remainingBalancePaise, deductionsPaise) => {
  if (!isNonNegativePaise(remainingBalancePaise)) {
    throw new RefundValidationError(
      "The verified refundable balance is invalid.",
      "INVALID_REFUND_BALANCE"
    );
  }
  if (!isNonNegativePaise(deductionsPaise)) {
    throw new RefundValidationError(
      "Deductions must be non-negative whole numbers of paise.",
      "INVALID_REFUND_DEDUCTIONS"
    );
  }
  return Math.max(0, remainingBalancePaise - deductionsPaise);
};

const validateApprovedRefund = ({
  finalAmountPaise,
  remainingBalancePaise,
  suggestedAmountPaise,
  overrideExplanation,
}) => {
  if (
    !Number.isSafeInteger(finalAmountPaise) ||
    finalAmountPaise < MIN_REFUND_AMOUNT_PAISE
  ) {
    throw new RefundValidationError(
      "Refund amount must be at least ₹1.00 and entered in whole paise.",
      "INVALID_REFUND_AMOUNT"
    );
  }
  if (
    !isNonNegativePaise(remainingBalancePaise) ||
    finalAmountPaise > remainingBalancePaise
  ) {
    throw new RefundValidationError(
      "Refund amount exceeds the verified refundable balance.",
      "REFUND_BALANCE_EXCEEDED"
    );
  }
  if (
    !Number.isSafeInteger(suggestedAmountPaise) ||
    suggestedAmountPaise < 0
  ) {
    throw new RefundValidationError(
      "The suggested refund amount is invalid.",
      "INVALID_SUGGESTED_REFUND"
    );
  }
  if (
    finalAmountPaise !== suggestedAmountPaise &&
    (typeof overrideExplanation !== "string" ||
      !overrideExplanation.trim())
  ) {
    throw new RefundValidationError(
      "Explain why the approved amount differs from the suggested refund.",
      "REFUND_OVERRIDE_EXPLANATION_REQUIRED"
    );
  }
};

class RefundValidationError extends Error {
  constructor(message, code, statusCode = 400) {
    super(message);
    this.name = "RefundValidationError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

module.exports = {
  MIN_REFUND_AMOUNT_PAISE,
  RefundValidationError,
  calculateSuggestedRefund,
  isNonNegativePaise,
  validateApprovedRefund,
  validateDeductions,
};
