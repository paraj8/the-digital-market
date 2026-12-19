const RETURN_INVENTORY_DISABLED_REASON =
  "Return inventory restoration is disabled because RETURN_INVENTORY_RESTORATION_ENABLED is not set to true.";

const isReturnInventoryRestorationEnabled = () =>
  process.env.RETURN_INVENTORY_RESTORATION_ENABLED === "true";

const createReturnInventoryDisabledError = () => {
  const error = new Error(RETURN_INVENTORY_DISABLED_REASON);
  error.name = "ReturnInventoryDisabledError";
  error.code = "RETURN_INVENTORY_RESTORATION_DISABLED";
  error.statusCode = 503;
  return error;
};

module.exports = {
  RETURN_INVENTORY_DISABLED_REASON,
  createReturnInventoryDisabledError,
  isReturnInventoryRestorationEnabled,
};
