const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const User = require("../src/modules/users/users_model");
const authService = require("../src/modules/auth/auth_service");
const authMiddleware = require("../src/middleware/auth_middleware");
const {
  buildCustomerFilters,
  buildCustomerListPipeline,
} = require("../src/modules/users/admin/admin_customer_service");
const Order = require("../src/modules/orders/order_model");
const {
  cleanupAccountProductPresence,
} = require("../src/modules/users/users_service");

test("account deletion product-presence cleanup tolerates a missing historical collection", async () => {
  const db = {
    listCollections() {
      return { toArray: async () => [] };
    },
  };
  const result = await cleanupAccountProductPresence(
    "65a000000000000000000001",
    db
  );
  assert.deepEqual(result, {
    collectionPresent: false,
    deletedCount: 0,
  });
});

test("account deletion product-presence cleanup deletes only matching history when collection exists", async () => {
  let deletedFilter = null;
  const db = {
    listCollections() {
      return {
        toArray: async () => [{ name: "productpresences" }],
      };
    },
    collection(name) {
      assert.equal(name, "productpresences");
      return {
        async deleteMany(filter) {
          deletedFilter = filter;
          return { deletedCount: 2 };
        },
      };
    },
  };
  const result = await cleanupAccountProductPresence(
    "65a000000000000000000001",
    db
  );
  assert.equal(String(deletedFilter.user), "65a000000000000000000001");
  assert.deepEqual(result, {
    collectionPresent: true,
    deletedCount: 2,
  });
});

test("customer filters restrict roles and safely search name, email and phone", () => {
  const { filter } = buildCustomerFilters({
    search: "ann.*",
    status: "active",
  });

  assert.equal(filter.role, "customer");
  assert.equal(filter.deletedAt, null);
  assert.deepEqual(filter.isBlocked, { $ne: true });
  assert.equal(filter.$or.length, 3);
  assert.equal(filter.$or[0].fullName.test("Ann.*"), true);
  assert.equal(filter.$or[0].fullName.test("Ann Smith"), false);
  assert.equal(filter.$or[1].email.test("ANN.*@example.com"), true);
  assert.equal(filter.$or[2].phone.test("+1 ann.*"), true);
});

test("customer registration date filters include the end date", () => {
  const { filter } = buildCustomerFilters({
    registeredFrom: "2026-03-10",
    registeredTo: "2026-03-12",
  });

  assert.equal(filter.createdAt.$gte.toISOString(), "2026-03-10T00:00:00.000Z");
  assert.equal(filter.createdAt.$lt.toISOString(), "2026-03-13T00:00:00.000Z");
  assert.throws(
    () =>
      buildCustomerFilters({
        registeredFrom: "2026-03-13",
        registeredTo: "2026-03-12",
      }),
    { statusCode: 400 }
  );
});

test("customer filters reject invalid values and overlong searches", () => {
  assert.throws(
    () => buildCustomerFilters({ status: "staff" }),
    { statusCode: 400 }
  );
  assert.throws(
    () => buildCustomerFilters({ search: "x".repeat(101) }),
    { statusCode: 400 }
  );
});

test("customer list aggregation uses indexed order stats and database pagination", () => {
  const { filter, orderFilter } = buildCustomerFilters({
    status: "blocked",
    orders: "without",
  });
  const pipeline = buildCustomerListPipeline({
    filter,
    orderFilter,
    page: 3,
    limit: 10,
    sort: "highestSpending",
  });

  assert.equal(pipeline[0].$match.role, "customer");
  assert.equal(pipeline[0].$match.isBlocked, true);
  assert.equal(pipeline[1].$project.password, undefined);
  assert.equal(pipeline[1].$project.profileImage, 1);
  const orderLookup = pipeline.find((stage) => stage.$lookup)?.$lookup;
  assert.equal(orderLookup.from, Order.collection.name);
  assert.deepEqual(orderLookup.pipeline[0].$match.$expr, {
    $eq: ["$user", "$$customerId"],
  });
  assert.equal(
    pipeline.some((stage) => stage.$match?.totalOrders === 0),
    true
  );
  const facet = pipeline.at(-1).$facet;
  assert.deepEqual(facet.data[1], { $skip: 20 });
  assert.deepEqual(facet.data[2], { $limit: 10 });
  assert.deepEqual(facet.data[3], {
    $project: { orderStatistics: 0, customerNameSort: 0 },
  });
  assert.deepEqual(facet.pagination, [{ $count: "totalCustomers" }]);
});

test("blocked customers cannot obtain a login token", async () => {
  const originalFindOne = User.findOne;
  const password = await bcrypt.hash("correct-password", 4);
  User.findOne = async () => ({
    password,
    isBlocked: true,
    isVerified: true,
  });

  try {
    await assert.rejects(
      authService.loginUser({
        email: "blocked@example.test",
        password: "correct-password",
      }),
      { statusCode: 403, message: "Your account has been blocked" }
    );
  } finally {
    User.findOne = originalFindOne;
  }
});

test("blocked customers receive 403 from protected request authentication", async () => {
  const originalFindById = User.findById;
  const originalJwtSecret = process.env.JWT_SECRET;
  const jwtSecret = `blocked-customer-test-${process.pid}`;
  const userId = "65a000000000000000000001";
  process.env.JWT_SECRET = jwtSecret;
  User.findById = () => ({
    select: async () => ({
      _id: userId,
      role: "customer",
      deletedAt: null,
      isBlocked: true,
    }),
  });

  let statusCode = null;
  let responseBody = null;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  try {
    await authMiddleware(
      {
        headers: {
          authorization: `Bearer ${jwt.sign({ id: userId }, jwtSecret)}`,
        },
      },
      response,
      () => assert.fail("Blocked customer request reached the route")
    );
    assert.equal(statusCode, 403);
    assert.match(responseBody.message, /blocked/i);
  } finally {
    User.findById = originalFindById;
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  }
});
