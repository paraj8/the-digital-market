const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getPreviousRange,
  parseAnalyticsFilters,
  parseDateRange,
  parseReport,
} = require("./admin_analytics_validation");
const {
  buildBuckets,
  buildScopedOrderPipeline,
  percentChange,
} = require("./admin_analytics_service");
const { csvValue } = require("./admin_analytics_controller");
const productAdminMiddleware = require("../products/admin/product_admin_middleware");

test("date range uses inclusive UTC dates and an exclusive next-day boundary", () => {
  const range = parseDateRange(
    { from: "2025-01-01", to: "2025-01-31" },
    new Date("2025-02-01T12:00:00.000Z")
  );

  assert.equal(range.from, "2025-01-01");
  assert.equal(range.to, "2025-01-31");
  assert.equal(range.start.toISOString(), "2025-01-01T00:00:00.000Z");
  assert.equal(range.end.toISOString(), "2025-02-01T00:00:00.000Z");
  assert.equal(range.days, 31);
});

test("date range validation rejects invalid, reversed, and excessive ranges", () => {
  assert.throws(() =>
    parseDateRange({ from: "2025-02-30", to: "2025-03-01" })
  );
  assert.throws(() =>
    parseDateRange({ from: "2025-03-02", to: "2025-03-01" })
  );
  assert.throws(() =>
    parseDateRange({ from: "2020-01-01", to: "2023-01-01" })
  );
});

test("filters strictly validate identifiers and escape user-supplied search text", () => {
  const filters = parseAnalyticsFilters({
    from: "2025-01-01",
    to: "2025-01-02",
    productSearch: "Mouse.*",
    compare: "false",
  });

  assert.equal(filters.productSearchRegex.source, "Mouse\\.\\*");
  assert.equal(filters.compare, false);
  assert.throws(() =>
    parseAnalyticsFilters({
      from: "2025-01-01",
      to: "2025-01-02",
      categoryId: "not-an-object-id",
    })
  );
  assert.throws(() => parseReport("arbitrary"));
  assert.equal(parseReport("coupons"), "coupons");
  assert.throws(() =>
    parseAnalyticsFilters({
      from: "2025-01-01",
      to: "2025-01-02",
      page: 10001,
    })
  );
});

test("comparison range is the contiguous period immediately before the current range", () => {
  const range = parseDateRange({
    from: "2025-02-01",
    to: "2025-02-28",
  });
  const previous = getPreviousRange(range);

  assert.equal(previous.from, "2025-01-04");
  assert.equal(previous.to, "2025-01-31");
  assert.equal(previous.days, range.days);
});

test("daily trend buckets fill missing dates with zero-valued metrics", () => {
  const range = parseDateRange({
    from: "2025-01-01",
    to: "2025-01-03",
  });

  const rows = buildBuckets(range, "day", [
    {
      _id: "2025-01-01",
      grossSales: 100,
      discounts: 10,
      paidMerchandiseSales: 90,
      paidOrders: 1,
      unitsSold: 2,
    },
    {
      _id: "2025-01-03",
      grossSales: 50,
      discounts: 0,
      paidMerchandiseSales: 50,
      paidOrders: 1,
      unitsSold: 1,
    },
  ]);

  assert.equal(rows.length, 3);
  assert.equal(rows[1].paidMerchandiseSales, 0);
  assert.equal(rows[2].unitsSold, 1);
});

test("scoped order pipeline applies paid, date, product, and category filters", () => {
  const filters = parseAnalyticsFilters({
    from: "2025-01-01",
    to: "2025-01-31",
    categoryId: "000000000000000000000001",
    productSearch: "mouse",
    orderStatus: "delivered",
    paymentProvider: "Razorpay",
  });
  const pipeline = buildScopedOrderPipeline(filters, { paidOnly: true });

  assert.deepEqual(pipeline[0].$match, {
    createdAt: {
      $gte: filters.range.start,
      $lt: filters.range.end,
    },
    orderStatus: "delivered",
    paymentProvider: "Razorpay",
    paymentStatus: "paid",
  });
  assert.ok(
    pipeline.some((stage) =>
      stage.$match?.$or?.some(
        (term) => term["items.title"] === filters.productSearchRegex
      )
    )
  );
  assert.ok(pipeline.some((stage) => stage.$lookup?.from === "products"));
  assert.ok(pipeline.some((stage) => stage.$addFields?.matchedNet));
});

test("sales reports preserve selected non-cancelled order status filters", () => {
  const filters = parseAnalyticsFilters({
    from: "2025-01-01",
    to: "2025-01-31",
    orderStatus: "delivered",
  });
  const pipeline = buildScopedOrderPipeline(filters, {
    paidOnly: true,
    excludeCancelled: true,
  });
  assert.equal(pipeline[0].$match.orderStatus, "delivered");

  const cancelledFilters = parseAnalyticsFilters({
    from: "2025-01-01",
    to: "2025-01-31",
    orderStatus: "cancelled",
  });
  const cancelledPipeline = buildScopedOrderPipeline(cancelledFilters, {
    paidOnly: true,
    excludeCancelled: true,
  });
  assert.deepEqual(cancelledPipeline[0].$match.orderStatus, {
    $ne: "cancelled",
  });
});

test("percentage comparison handles a zero baseline without inventing a rate", () => {
  assert.equal(percentChange(0, 0), 0);
  assert.equal(percentChange(10, 0), null);
  assert.equal(percentChange(75, 100), -25);
});

test("CSV export neutralizes formula-like strings without changing numeric cells", () => {
  assert.equal(csvValue("=HYPERLINK(\"x\")"), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvValue("normal"), '"normal"');
  assert.equal(csvValue(-10), '"-10"');
});

test("admin analytics authorization allows only admin and staff roles", () => {
  const invoke = (role) => {
    const response = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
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
