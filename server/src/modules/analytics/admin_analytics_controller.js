const ExcelJS = require("exceljs");
const analyticsService = require("./admin_analytics_service");
const {
  parseAnalyticsFilters,
  parseReport,
} = require("./admin_analytics_validation");

const respondWithError = (res, error, fallbackMessage) => {
  const statusCode = error.statusCode || 500;
  if (statusCode >= 500) {
    console.error("Admin analytics request failed:", error);
  }
  return res.status(statusCode).json({
    success: false,
    message:
      statusCode < 500
        ? error.message
        : fallbackMessage,
  });
};

const getDashboard = async (req, res) => {
  try {
    const filters = parseAnalyticsFilters(req.query);
    const data = await analyticsService.getDashboard(filters);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return respondWithError(
      res,
      error,
      "Unable to load analytics dashboard."
    );
  }
};

const getProducts = async (req, res) => {
  try {
    const filters = parseAnalyticsFilters(req.query);
    const result = await analyticsService.getProductReport(filters);
    return res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    return respondWithError(res, error, "Unable to load product analytics.");
  }
};

const getCustomers = async (req, res) => {
  try {
    const filters = parseAnalyticsFilters(req.query);
    const result = await analyticsService.getCustomerReport(filters);
    return res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    return respondWithError(res, error, "Unable to load customer analytics.");
  }
};

const getOrders = async (req, res) => {
  try {
    const filters = parseAnalyticsFilters(req.query);
    const result = await analyticsService.getOrdersReport(filters);
    return res.status(200).json({
      success: true,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    return respondWithError(res, error, "Unable to load order analytics.");
  }
};

const csvValue = (value) => {
  if (value === null || value === undefined) return "";
  const stringValue =
    value instanceof Date
      ? value.toISOString()
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  const safeValue =
    typeof value === "string" && /^[\s]*[=+\-@]/.test(stringValue)
      ? `'${stringValue}`
      : stringValue;
  return `"${safeValue.replace(/"/g, '""')}"`;
};

const excelValue = (value) => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  return value;
};

const waitForDrain = (res) =>
  new Promise((resolve, reject) => {
    res.once("drain", resolve);
    res.once("error", reject);
  });

const exportReport = async (req, res) => {
  try {
    const report = parseReport(req.params.report);
    const format = req.query.format || "csv";
    if (!["csv", "xlsx"].includes(format)) {
      const error = new Error("Export format must be csv or xlsx.");
      error.statusCode = 400;
      throw error;
    }

    const filters = parseAnalyticsFilters(req.query);
    const columns = analyticsService.getReportColumns(report);
    const filename =
      `analytics-${report}-${filters.range.from}-to-${filters.range.to}.${format}`;
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${filename}"`
    );

    if (format === "csv") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.write(`${columns.map(csvValue).join(",")}\r\n`);
      for await (const row of analyticsService.getExportRows(report, filters)) {
        const line = columns.map((column) => csvValue(row[column])).join(",");
        if (!res.write(`${line}\r\n`)) await waitForDrain(res);
      }
      return res.end();
    }

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: res,
      useStyles: false,
      useSharedStrings: true,
    });
    const worksheet = workbook.addWorksheet(report);
    worksheet.addRow(columns).commit();
    for await (const row of analyticsService.getExportRows(report, filters)) {
      worksheet.addRow(columns.map((column) => excelValue(row[column]))).commit();
    }
    worksheet.commit();
    await workbook.commit();
    return undefined;
  } catch (error) {
    if (res.headersSent) {
      return res.destroy(error);
    }
    return respondWithError(res, error, "Unable to export analytics report.");
  }
};

module.exports = {
  csvValue,
  exportReport,
  getCustomers,
  getDashboard,
  getOrders,
  getProducts,
};
