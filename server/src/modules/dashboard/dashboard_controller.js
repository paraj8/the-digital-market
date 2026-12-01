const dashboardService = require("./dashboard_service");

const getDashboard = async (_req, res) => {
  try {
    const data = await dashboardService.getDashboard();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error("Unable to load admin dashboard:", error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode
        ? error.message
        : "Unable to load dashboard data.",
    });
  }
};

module.exports = { getDashboard };
