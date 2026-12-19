class ReturnValidationError extends Error {
  constructor(message, code) {
    super(message);
    this.name = "ReturnValidationError";
    this.code = code;
    this.statusCode = 400;
  }
}

const lineKey = (line) =>
  [
    line.packageNumber,
    line.orderItemIndex,
    String(line.productId ?? ""),
    String(line.variantId ?? ""),
  ].join(":");

const validateLine = (line, label) => {
  if (
    !line ||
    !Number.isSafeInteger(line.packageNumber) ||
    line.packageNumber < 1 ||
    !Number.isSafeInteger(line.orderItemIndex) ||
    line.orderItemIndex < 0 ||
    typeof line.productId !== "string" ||
    !line.productId.trim() ||
    (line.variantId != null &&
      (typeof line.variantId !== "string" || !line.variantId.trim())) ||
    !Number.isSafeInteger(line.quantity) ||
    line.quantity < 1
  ) {
    throw new ReturnValidationError(
      `${label} must reference a valid original package item and whole sellable-unit quantity.`,
      "RETURN_LINE_INVALID"
    );
  }
};

const validateRequestedReturnLines = ({
  sourceShipmentHandedOver,
  sourcePackageLines,
  previousReturnLines = [],
  requestedReturnLines,
}) => {
  if (sourceShipmentHandedOver !== true) {
    throw new ReturnValidationError(
      "A verified physical handover is required before return quantities can be authorized.",
      "RETURN_SOURCE_HANDOVER_UNCONFIRMED"
    );
  }
  if (
    !Array.isArray(sourcePackageLines) ||
    !Array.isArray(previousReturnLines) ||
    !Array.isArray(requestedReturnLines) ||
    requestedReturnLines.length === 0
  ) {
    throw new ReturnValidationError(
      "Original package lines and at least one requested return line are required.",
      "RETURN_LINES_REQUIRED"
    );
  }

  const shippedByKey = new Map();
  for (const line of sourcePackageLines) {
    validateLine(line, "Original package line");
    const key = lineKey(line);
    if (shippedByKey.has(key)) {
      throw new ReturnValidationError(
        "Original package snapshots contain a duplicate item reference.",
        "RETURN_SOURCE_SNAPSHOT_CONFLICT"
      );
    }
    shippedByKey.set(key, line.quantity);
  }

  const returnedByKey = new Map();
  for (const line of previousReturnLines) {
    validateLine(line, "Previously returned line");
    const key = lineKey(line);
    const shippedQuantity = shippedByKey.get(key);
    const returnedQuantity = (returnedByKey.get(key) || 0) + line.quantity;
    if (
      shippedQuantity === undefined ||
      !Number.isSafeInteger(returnedQuantity) ||
      returnedQuantity > shippedQuantity
    ) {
      throw new ReturnValidationError(
        "Previously recorded return quantities exceed or do not match the original package snapshot.",
        "RETURN_HISTORY_CONFLICT"
      );
    }
    returnedByKey.set(key, returnedQuantity);
  }

  const requestedKeys = new Set();
  for (const line of requestedReturnLines) {
    validateLine(line, "Requested return line");
    const key = lineKey(line);
    if (requestedKeys.has(key)) {
      throw new ReturnValidationError(
        "A package item can only appear once in a return request.",
        "RETURN_LINE_DUPLICATE"
      );
    }
    requestedKeys.add(key);

    const shippedQuantity = shippedByKey.get(key);
    if (shippedQuantity === undefined) {
      throw new ReturnValidationError(
        "The return line does not match an original shipment package item.",
        "RETURN_SOURCE_LINE_NOT_FOUND"
      );
    }

    const remainingQuantity =
      shippedQuantity - (returnedByKey.get(key) || 0);
    if (line.quantity > remainingQuantity) {
      throw new ReturnValidationError(
        "Requested return quantity exceeds the remaining shipped sellable units.",
        "RETURN_QUANTITY_EXCEEDED"
      );
    }
  }

  return requestedReturnLines.map((line) => ({
    ...line,
    remainingAfterRequest:
      shippedByKey.get(lineKey(line)) -
      (returnedByKey.get(lineKey(line)) || 0) -
      line.quantity,
  }));
};

const validateReturnInspectionQuantities = ({
  physicalReceiptConfirmed,
  authorizedQuantity,
  receivedQuantity,
  sellableQuantity,
  damagedQuantity,
  mismatchedQuantity,
}) => {
  if (physicalReceiptConfirmed !== true) {
    throw new ReturnValidationError(
      "An administrator must explicitly confirm physical warehouse receipt before inspection.",
      "RETURN_RECEIPT_NOT_CONFIRMED"
    );
  }
  const quantities = {
    authorizedQuantity,
    receivedQuantity,
    sellableQuantity,
    damagedQuantity,
    mismatchedQuantity,
  };
  const categorizedQuantity =
    sellableQuantity + damagedQuantity + mismatchedQuantity;
  if (
    !Object.values(quantities).every(
      (quantity) => Number.isSafeInteger(quantity) && quantity >= 0
    ) ||
    authorizedQuantity < 1
  ) {
    throw new ReturnValidationError(
      "Inspection quantities must be non-negative whole sellable units.",
      "RETURN_INSPECTION_QUANTITY_INVALID"
    );
  }
  if (
    receivedQuantity > authorizedQuantity ||
    !Number.isSafeInteger(categorizedQuantity) ||
    categorizedQuantity !== receivedQuantity
  ) {
    throw new ReturnValidationError(
      "Received quantity must not exceed the authorized return, and inspection categories must account for every received unit.",
      "RETURN_INSPECTION_QUANTITY_MISMATCH"
    );
  }
  return {
    missingQuantity: authorizedQuantity - receivedQuantity,
  };
};

module.exports = {
  ReturnValidationError,
  validateRequestedReturnLines,
  validateReturnInspectionQuantities,
};
