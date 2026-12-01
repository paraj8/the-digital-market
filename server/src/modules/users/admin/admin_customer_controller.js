const customerService = require("./admin_customer_service");

const handle = (operation) => async (req, res) => {
  try {
    await operation(req, res);
  } catch (error) {
    const statusCode = error.statusCode || 500;
    if (statusCode >= 500) {
      console.error("Admin customer request failed:", error);
    }

    res.status(statusCode).json({
      success: false,
      message:
        statusCode >= 500
          ? "Unable to process customer request"
          : error.message,
    });
  }
};

const getCustomers = handle(async (req, res) => {
  const result = await customerService.getCustomers(req.query);
  res.status(200).json({
    success: true,
    data: result.customers,
    pagination: result.pagination,
  });
});

const getCustomerStatistics = handle(async (_req, res) => {
  const data = await customerService.getCustomerStatistics();
  res.status(200).json({ success: true, data });
});

const getCustomerDetails = handle(async (req, res) => {
  const data = await customerService.getCustomerDetails(req.params.id);
  res.status(200).json({ success: true, data });
});

const setCustomerBlocked = handle(async (req, res) => {
  const isBlocked = req.body?.isBlocked;
  const data = await customerService.setCustomerBlocked(
    req.params.id,
    isBlocked,
    req.user._id
  );

  if (isBlocked) {
    req.app
      .get("io")
      ?.in(`user:${req.params.id}`)
      .disconnectSockets(true);
  }

  res.status(200).json({
    success: true,
    message: isBlocked
      ? "Customer blocked successfully"
      : "Customer unblocked successfully",
    data,
  });
});

module.exports = {
  getCustomers,
  getCustomerStatistics,
  getCustomerDetails,
  setCustomerBlocked,
};
