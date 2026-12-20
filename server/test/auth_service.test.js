const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

const User = require("../src/modules/users/users_model");
const authService = require("../src/modules/auth/auth_service");

test("auth service issues context-specific tokens with a configured stable secret", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  const previousFindOne = User.findOne;
  const previousCompare = bcrypt.compare;
  const stableSecret = crypto.randomBytes(32).toString("hex");
  process.env.JWT_SECRET = stableSecret;

  t.after(() => {
    User.findOne = previousFindOne;
    bcrypt.compare = previousCompare;
    if (previousSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousSecret;
    }
  });

  bcrypt.compare = async () => true;

  await t.test("customer login token remains valid with the same secret and auth version", async () => {
    const user = {
      _id: "customer-test-id",
      fullName: "Customer",
      email: "customer@example.test",
      role: "customer",
      isVerified: true,
      isBlocked: false,
      authVersion: 4,
      password: "hashed",
    };
    User.findOne = async () => user;

    const result = await authService.loginUser({
      email: user.email,
      password: "test-password",
    });
    process.env.JWT_SECRET = stableSecret;
    const decoded = jwt.verify(result.token, process.env.JWT_SECRET);

    assert.equal(decoded.id, user._id);
    assert.equal(decoded.authVersion, 4);
    assert.equal(decoded.panel, undefined);
  });

  await t.test("administrator login token carries its panel context", async () => {
    const user = {
      _id: "admin-test-id",
      fullName: "Admin",
      email: "admin@example.test",
      role: "admin",
      isVerified: true,
      isBlocked: false,
      authVersion: 2,
      password: "hashed",
      save: async () => {},
    };
    User.findOne = async () => user;

    const result = await authService.loginAdmin({
      email: user.email,
      password: "test-password",
    });
    const decoded = jwt.verify(result.token, stableSecret);

    assert.equal(decoded.id, user._id);
    assert.equal(decoded.role, "admin");
    assert.equal(decoded.panel, "admin");
    assert.equal(decoded.authVersion, 2);
  });

  await t.test("invalid login credentials retain a normal login error code", async () => {
    const user = {
      role: "customer",
      isVerified: true,
      isBlocked: false,
      password: "hashed",
    };
    User.findOne = async () => user;
    bcrypt.compare = async () => false;

    await assert.rejects(
      authService.loginUser({
        email: "customer@example.test",
        password: "incorrect",
      }),
      { statusCode: 401, code: "INVALID_CREDENTIALS" }
    );
  });
});
