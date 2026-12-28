const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

const User = require("../src/modules/users/users_model");
const Address = require("../src/modules/address/address_model");
const Order = require("../src/modules/orders/order_model");
const adminCustomerRoutes = require(
  "../src/modules/users/admin/admin_customer_routes"
);
const usersRoutes = require("../src/modules/users/users_routes");
const authRoutes = require("../src/modules/auth/auth_routes");
const customerService = require("../src/modules/users/admin/admin_customer_service");

const testUri = process.env.MONGO_TEST_URI;
const hasDedicatedTestDatabase =
  Boolean(testUri) &&
  /^mongodb(\+srv)?:\/\//i.test(testUri);

const createToken = (user) =>
  jwt.sign(
    {
      id: String(user._id),
      role: user.role,
      authVersion: Number(user.authVersion ?? 0),
    },
    process.env.JWT_SECRET
  );

const makeOrder = (user, address, amount, paymentStatus, createdAt) => ({
  user: user._id,
  shippingAddress: address._id,
  items: [],
  subtotal: amount,
  totalAmount: amount,
  paymentStatus,
  orderStatus: paymentStatus === "paid" ? "delivered" : "pending",
  createdAt,
  updatedAt: createdAt,
});

test(
  "admin customer API filters, aggregates, protects and updates customer accounts",
  { skip: !hasDedicatedTestDatabase },
  async () => {
    const previousJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = `customer-test-secret-${process.pid}`;
    const databaseName = `tdm_cust_${process.pid}_${Date.now()}`.slice(0, 38);
    let disconnectedRoom = null;
    let databaseConnected = false;
    const app = express();
    app.use(express.json());
    app.set("io", {
      in(room) {
        return {
          disconnectSockets() {
            disconnectedRoom = room;
          },
        };
      },
    });
    app.use("/api/v1/admin/customers", adminCustomerRoutes);
    app.use("/api/v1/users", usersRoutes);
    app.use("/api/v1/auth", authRoutes);
    const server = http.createServer(app);

    try {
      await mongoose.connect(testUri, { dbName: databaseName, autoIndex: true });
      databaseConnected = true;
      await Promise.all([User.init(), Address.init(), Order.init()]);

      const monthStart = new Date();
      monthStart.setUTCDate(1);
      monthStart.setUTCHours(0, 0, 0, 0);
      const previousMonth = new Date(monthStart);
      previousMonth.setUTCMonth(previousMonth.getUTCMonth() - 1);
      previousMonth.setUTCDate(15);
      const password = await bcrypt.hash("test-password", 4);
      const [firstCustomer, noOrderCustomer, highestSpendingCustomer, staff, admin, deleted] =
        await User.create([
          {
            fullName: "Ann Customer",
            email: "ann.customer@example.test",
            phone: "+15550000001",
            password,
            role: "customer",
            isVerified: true,
            isBlocked: false,
            createdAt: monthStart,
          },
          {
            fullName: "Ben No Orders",
            email: "ben.customer@example.test",
            phone: "+15550000002",
            password,
            role: "customer",
            isVerified: true,
            isBlocked: true,
            createdAt: previousMonth,
          },
          {
            fullName: "Cara High Spender",
            email: "cara.customer@example.test",
            phone: "+15550000003",
            password,
            role: "customer",
            isVerified: true,
            isBlocked: false,
            createdAt: monthStart,
          },
          {
            fullName: "Staff Member",
            email: "staff@example.test",
            phone: "+15550000004",
            password,
            role: "staff",
            isVerified: true,
          },
          {
            fullName: "Administrator",
            email: "admin@example.test",
            phone: "+15550000005",
            password,
            role: "admin",
            isVerified: true,
          },
          {
            fullName: "Deleted Customer",
            email: "deleted@example.test",
            phone: "+15550000006",
            password,
            role: "customer",
            deletedAt: new Date(),
          },
        ]);
      const address = await Address.create({
        user: firstCustomer._id,
        fullName: firstCustomer.fullName,
        phone: firstCustomer.phone,
        addressLine1: "12 Example Road",
        city: "Pune",
        state: "Maharashtra",
        postalCode: "411001",
        country: "India",
        isDefault: true,
      });
      const highSpenderAddress = await Address.create({
        user: highestSpendingCustomer._id,
        fullName: highestSpendingCustomer.fullName,
        phone: highestSpendingCustomer.phone,
        addressLine1: "25 Market Street",
        city: "Mumbai",
        state: "Maharashtra",
        postalCode: "400001",
        country: "India",
        isDefault: true,
      });
      const orders = await Order.create([
        makeOrder(
          firstCustomer,
          address,
          1000,
          "paid",
          new Date(monthStart.getTime() + 1000)
        ),
        makeOrder(
          firstCustomer,
          address,
          250,
          "pending",
          new Date(monthStart.getTime() + 2000)
        ),
        makeOrder(
          highestSpendingCustomer,
          highSpenderAddress,
          2500,
          "paid",
          new Date(monthStart.getTime() + 3000)
        ),
      ]);

      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
      const request = async (path, { user, method = "GET", body } = {}) => {
        const response = await fetch(`${baseUrl}${path}`, {
          method,
          headers: {
            ...(user ? { authorization: `Bearer ${createToken(user)}` } : {}),
            ...(body ? { "content-type": "application/json" } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        return {
          status: response.status,
          body: await response.json(),
        };
      };

      const unauthenticated = await request("/admin/customers");
      assert.equal(unauthenticated.status, 401);
      const staffAccess = await request("/admin/customers", { user: staff });
      assert.equal(staffAccess.status, 403);

      const listing = await request("/admin/customers?sort=highestSpending", {
        user: admin,
      });
      assert.equal(listing.status, 200);
      assert.equal(listing.body.pagination.totalCustomers, 3);
      assert.equal(listing.body.data[0]._id, String(highestSpendingCustomer._id));
      assert.equal(
        listing.body.data.some((customer) =>
          [String(staff._id), String(admin._id), String(deleted._id)].includes(
            customer._id
          )
        ),
        false
      );
      for (const customer of listing.body.data) {
        assert.equal(Object.hasOwn(customer, "password"), false);
        assert.equal(Object.hasOwn(customer, "role"), false);
      }

      for (const term of [
        "Ann Customer",
        "ann.customer@example.test",
        "+15550000001",
      ]) {
        const searched = await request(
          `/admin/customers?search=${encodeURIComponent(term)}`,
          { user: admin }
        );
        assert.equal(searched.body.pagination.totalCustomers, 1);
        assert.equal(searched.body.data[0]._id, String(firstCustomer._id));
      }

      const blockedOnly = await request("/admin/customers?status=blocked", {
        user: admin,
      });
      assert.deepEqual(
        blockedOnly.body.data.map((customer) => customer._id),
        [String(noOrderCustomer._id)]
      );
      const withOrders = await request("/admin/customers?orders=with", {
        user: admin,
      });
      assert.equal(withOrders.body.pagination.totalCustomers, 2);
      const withoutOrders = await request("/admin/customers?orders=without", {
        user: admin,
      });
      assert.deepEqual(
        withoutOrders.body.data.map((customer) => customer._id),
        [String(noOrderCustomer._id)]
      );
      const dated = await request(
        `/admin/customers?registeredFrom=${monthStart.toISOString().slice(0, 10)}&registeredTo=${monthStart.toISOString().slice(0, 10)}`,
        { user: admin }
      );
      assert.equal(dated.body.pagination.totalCustomers, 2);

      const pageOne = await request("/admin/customers?page=1&limit=1", {
        user: admin,
      });
      const pageTwo = await request("/admin/customers?page=2&limit=1", {
        user: admin,
      });
      assert.equal(pageOne.body.data.length, 1);
      assert.equal(pageTwo.body.data.length, 1);
      assert.notEqual(pageOne.body.data[0]._id, pageTwo.body.data[0]._id);
      assert.equal(pageOne.body.pagination.totalPages, 3);

      const statistics = await request("/admin/customers/stats", {
        user: admin,
      });
      assert.deepEqual(statistics.body.data, {
        totalCustomers: 3,
        activeCustomers: 2,
        blockedCustomers: 1,
        newCustomers: 2,
      });

      const details = await request(
        `/admin/customers/${firstCustomer._id}`,
        { user: admin }
      );
      assert.equal(details.status, 200);
      const ownedOrders = await Order.find({ user: firstCustomer._id }).lean();
      if (ownedOrders.length !== 2) {
        throw new Error(
          `Customer fixture ownership mismatch: customer=${String(firstCustomer._id)} owned=${ownedOrders.length} all=${await Order.countDocuments()}`
        );
      }
      assert.equal(
        await Order.countDocuments({ user: firstCustomer._id }),
        2
      );
      const directAggregate = await Order.aggregate([
        { $match: { user: firstCustomer._id } },
        { $group: { _id: null, totalOrders: { $sum: 1 } } },
      ]);
      assert.equal(directAggregate[0]?.totalOrders, 2);
      const directDetails = await customerService.getCustomerDetails(
        String(firstCustomer._id)
      );
      assert.equal(directDetails.totalOrders, 2);
      assert.equal(details.body.data.totalOrders, 2);
      assert.equal(details.body.data.totalSpent, 1000);
      assert.equal(details.body.data.addresses.length, 1);
      assert.equal(details.body.data.addresses[0].isDefault, true);
      assert.equal(details.body.data.orders.length, 2);
      assert.equal(
        details.body.data.mostRecentOrder._id,
        String(orders[1]._id)
      );
      assert.equal(Object.hasOwn(details.body.data, "password"), false);

      const noOrderDetails = await request(
        `/admin/customers/${noOrderCustomer._id}`,
        { user: admin }
      );
      assert.equal(noOrderDetails.body.data.totalOrders, 0);
      assert.equal(noOrderDetails.body.data.totalSpent, 0);
      assert.equal(noOrderDetails.body.data.mostRecentOrder, null);
      assert.deepEqual(noOrderDetails.body.data.orders, []);

      const attemptStaffDetails = await request(
        `/admin/customers/${staff._id}`,
        { user: admin }
      );
      assert.equal(attemptStaffDetails.status, 404);
      const selfBlock = await request(
        `/admin/customers/${admin._id}/status`,
        { user: admin, method: "PATCH", body: { isBlocked: true } }
      );
      assert.equal(selfBlock.status, 403);

      const blocked = await request(
        `/admin/customers/${firstCustomer._id}/status`,
        { user: admin, method: "PATCH", body: { isBlocked: true } }
      );
      assert.equal(blocked.status, 200);
      assert.equal(blocked.body.data.isBlocked, true);
      assert.equal(disconnectedRoom, `user:${firstCustomer._id}`);
      const protectedCustomerRequest = await request("/users/me", {
        user: firstCustomer,
      });
      assert.equal(protectedCustomerRequest.status, 403);
      assert.equal(await Order.countDocuments({ _id: { $in: orders.map((order) => order._id) } }), 3);

      const loginWhileBlocked = await request("/auth/login", {
        method: "POST",
        body: { email: firstCustomer.email, password: "test-password" },
      });
      assert.equal(loginWhileBlocked.status, 403);

      const unblocked = await request(
        `/admin/customers/${firstCustomer._id}/status`,
        { user: admin, method: "PATCH", body: { isBlocked: false } }
      );
      assert.equal(unblocked.status, 200);
      assert.equal(unblocked.body.data.isBlocked, false);
      const refreshedFirstCustomer = await User.findById(firstCustomer._id);
      const protectedAfterUnblock = await request("/users/me", {
        user: refreshedFirstCustomer,
      });
      assert.equal(protectedAfterUnblock.status, 200);
    } finally {
      if (server.listening) {
        server.closeAllConnections?.();
        await new Promise((resolve) => server.close(resolve));
      }
      if (databaseConnected) {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
      }
      if (previousJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = previousJwtSecret;
      }
    }
  }
);
