const test = require("node:test");
const assert = require("node:assert/strict");
const dashboardService = require("./dashboard_service");
const inventoryService = require("../inventory/inventory_service");
const productAdminMiddleware = require("../products/admin/product_admin_middleware");

test("dashboard date ranges use UTC day and month boundaries", () => {
  const now = new Date("2026-03-01T00:15:00.000Z");
  const ranges = dashboardService.getUtcDashboardRanges(now);

  assert.equal(ranges.timezone, "UTC");
  assert.equal(ranges.today.start.toISOString(), "2026-03-01T00:00:00.000Z");
  assert.equal(ranges.today.end.toISOString(), "2026-03-02T00:00:00.000Z");
  assert.equal(ranges.month.start.toISOString(), "2026-03-01T00:00:00.000Z");
  assert.equal(ranges.month.end.toISOString(), "2026-03-02T00:00:00.000Z");
  const [monthMatch, facets] =
    dashboardService.buildTodayActivityPipeline(ranges);
  assert.deepEqual(monthMatch.$match.createdAt, {
    $gte: ranges.month.start,
    $lt: ranges.month.end,
  });
  assert.deepEqual(facets.$facet.today[0].$match.createdAt, {
    $gte: ranges.today.start,
    $lt: ranges.today.end,
  });
  assert.throws(() => dashboardService.getUtcDashboardRanges("not-a-date"));
});

test("dashboard revenue uses the Analytics paid merchandise calculation", () => {
  assert.deepEqual(dashboardService.getPaidMerchandiseSalesExpression(), {
    $max: [
      0,
      {
        $subtract: [
          { $ifNull: ["$subtotal", 0] },
          {
            $add: [
              { $ifNull: ["$discount", 0] },
              { $ifNull: ["$additionalDiscount", 0] },
            ],
          },
        ],
      },
    ],
  });

  const financialPipeline = dashboardService.buildPaidFinancialsPipeline();
  assert.deepEqual(financialPipeline[0].$match, {
    paymentStatus: "paid",
  });
  assert.equal(
    financialPipeline[1].$group.paidMerchandiseSales.$sum.$max[0],
    0
  );
});

test("dashboard order summaries only use existing order and payment statuses", () => {
  assert.deepEqual(
    dashboardService.buildOrderStatusPipeline()[0].$match,
    { orderStatus: { $in: dashboardService.ORDER_STATUSES } }
  );
  assert.deepEqual(
    dashboardService.buildPaymentStatusPipeline()[0].$match,
    { paymentStatus: { $in: dashboardService.PAYMENT_STATUSES } }
  );
  assert.deepEqual(dashboardService.buildAttentionMatch(), {
    $or: [
      {
        paymentStatus: { $in: ["pending", "failed"] },
        orderStatus: { $ne: "cancelled" },
      },
      {
        paymentStatus: "paid",
        orderStatus: { $in: ["pending", "confirmed"] },
      },
    ],
  });
  assert.deepEqual(dashboardService.ORDER_STATUSES, [
    "pending",
    "confirmed",
    "processing",
    "shipped",
    "delivered",
    "cancelled",
  ]);
  assert.deepEqual(dashboardService.PAYMENT_STATUSES, [
    "pending",
    "paid",
    "failed",
    "refunded",
  ]);
});

test("customer dashboard pipeline excludes staff, administrators, and deleted accounts", () => {
  const ranges = dashboardService.getUtcDashboardRanges(
    new Date("2026-03-01T12:00:00.000Z")
  );
  const [match, facet] = dashboardService.buildCustomerOverviewPipeline(
    ranges.today
  );

  assert.deepEqual(match.$match, {
    role: "customer",
    deletedAt: null,
  });
  assert.deepEqual(facet.$facet.recent[2].$project, {
    _id: 1,
    fullName: 1,
    email: 1,
    profileImage: 1,
    createdAt: 1,
  });
  assert.equal(facet.$facet.recent[3].$lookup.from, "orders");
});

test("product overview sums variant stock and excludes untracked products from stock alerts", () => {
  const pipeline = dashboardService.buildProductOverviewPipeline();

  assert.ok(pipeline[0].$addFields.dashboardStock.$cond[1].$reduce);
  assert.deepEqual(pipeline[1].$group.outOfStockProducts.$sum.$cond[0].$and, [
    { $eq: ["$isActive", true] },
    { $ne: ["$trackInventory", false] },
    { $lte: ["$dashboardStock", 0] },
  ]);
});

test("inventory alert pipeline distinguishes warehouse assignments and variants", async () => {
  const pipeline = inventoryService.buildDashboardAlertPipeline(
    "low-stock",
    5
  );

  assert.deepEqual(pipeline[0].$match, {
    isActive: true,
    trackInventory: { $ne: false },
  });
  assert.ok(pipeline[1].$project.stockItems.$cond[1].$map);
  assert.equal(pipeline[5].$facet.items[1].$limit, 5);
  assert.equal(pipeline[5].$facet.count[0].$count, "total");
  assert.equal(pipeline[5].$facet.items[2].$lookup.from, "inventories");
  assert.equal(
    pipeline[5].$facet.items[2].$lookup.pipeline[1].$lookup.from,
    "warehouses"
  );
  await assert.rejects(
    () => inventoryService.getDashboardInventoryAlerts(21),
    /Invalid inventory alert limit/
  );
});

test("dashboard authorization allows only admin and staff roles", () => {
  const invoke = (role) => {
    const response = {
      statusCode: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json() {
        return this;
      },
    };
    let passed = false;
    productAdminMiddleware(
      { user: role ? { role } : null },
      response,
      () => {
        passed = true;
      }
    );
    return { response, passed };
  };

  assert.equal(invoke("admin").passed, true);
  assert.equal(invoke("staff").passed, true);
  assert.equal(invoke("customer").response.statusCode, 403);
  assert.equal(invoke(null).response.statusCode, 403);
});
