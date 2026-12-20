const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");

const User = require("../src/modules/users/users_model");
const authMiddleware = require("../src/middleware/auth_middleware");

const invoke = async ({ authorization, user, databaseError }) => {
  const originalFindById = User.findById;
  User.findById = () => ({
    select: async () => {
      if (databaseError) throw databaseError;
      return user;
    },
  });

  const req = { headers: { authorization } };
  const response = {
    statusCode: null,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let nextError = null;
  let nextCalled = false;

  try {
    await authMiddleware(req, response, (error) => {
      nextCalled = true;
      nextError = error ?? null;
    });
  } finally {
    User.findById = originalFindById;
  }

  return { req, response, nextCalled, nextError };
};

test("auth middleware distinguishes invalid sessions from backend failures", async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  const stableSecret = crypto.randomBytes(32).toString("hex");
  process.env.JWT_SECRET = stableSecret;
  t.after(() => {
    if (previousSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousSecret;
    }
  });

  const user = {
    _id: "test-user",
    role: "customer",
    isVerified: true,
    isBlocked: false,
    deletedAt: null,
    authVersion: 0,
  };
  const createToken = (secret = stableSecret, claims = {}, options = {}) =>
    jwt.sign(
      { id: user._id, role: user.role, authVersion: 0, ...claims },
      secret,
      options
    );

  await t.test("accepts a token after a restart with the same configured secret", async () => {
    const token = createToken();
    process.env.JWT_SECRET = stableSecret;
    const result = await invoke({
      authorization: `Bearer ${token}`,
      user,
    });

    assert.equal(result.nextCalled, true);
    assert.equal(result.req.user, user);
    assert.equal(result.req.auth.id, user._id);
    assert.equal(result.response.statusCode, null);
  });

  await t.test("returns a machine-readable error for missing credentials", async () => {
    const result = await invoke({ user });
    assert.equal(result.response.statusCode, 401);
    assert.equal(result.response.body.code, "AUTH_REQUIRED");
  });

  await t.test("distinguishes expired, malformed and rotated-secret tokens", async () => {
    const expired = createToken(stableSecret, {}, { expiresIn: -1 });
    const expiredResult = await invoke({
      authorization: `Bearer ${expired}`,
      user,
    });
    assert.equal(expiredResult.response.statusCode, 401);
    assert.equal(expiredResult.response.body.code, "TOKEN_EXPIRED");

    const invalid = await invoke({
      authorization: "Bearer malformed.token.value",
      user,
    });
    assert.equal(invalid.response.statusCode, 401);
    assert.equal(invalid.response.body.code, "TOKEN_INVALID");

    const rotated = createToken();
    process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
    const rotatedResult = await invoke({
      authorization: `Bearer ${rotated}`,
      user,
    });
    assert.equal(rotatedResult.response.statusCode, 401);
    assert.equal(rotatedResult.response.body.code, "TOKEN_INVALID");
    process.env.JWT_SECRET = stableSecret;
  });

  await t.test("rejects deleted, blocked, unverified and revoked accounts distinctly", async () => {
    const token = createToken();
    const missing = await invoke({
      authorization: `Bearer ${token}`,
      user: null,
    });
    assert.equal(missing.response.statusCode, 401);
    assert.equal(missing.response.body.code, "ACCOUNT_NOT_FOUND");

    const deleted = await invoke({
      authorization: `Bearer ${token}`,
      user: { ...user, deletedAt: new Date() },
    });
    assert.equal(deleted.response.statusCode, 401);
    assert.equal(deleted.response.body.code, "ACCOUNT_DELETED");

    const blocked = await invoke({
      authorization: `Bearer ${token}`,
      user: { ...user, isBlocked: true },
    });
    assert.equal(blocked.response.statusCode, 403);
    assert.equal(blocked.response.body.code, "ACCOUNT_BLOCKED");

    const unverified = await invoke({
      authorization: `Bearer ${token}`,
      user: { ...user, isVerified: false },
    });
    assert.equal(unverified.response.statusCode, 403);
    assert.equal(unverified.response.body.code, "ACCOUNT_UNVERIFIED");

    const revoked = await invoke({
      authorization: `Bearer ${token}`,
      user: { ...user, authVersion: 1 },
    });
    assert.equal(revoked.response.statusCode, 401);
    assert.equal(revoked.response.body.code, "SESSION_REVOKED");
  });

  await t.test("passes database errors to Express instead of returning 401", async () => {
    const databaseError = new Error("database unavailable");
    const result = await invoke({
      authorization: `Bearer ${createToken()}`,
      databaseError,
    });
    assert.equal(result.nextCalled, true);
    assert.equal(result.nextError, databaseError);
    assert.equal(result.response.statusCode, null);
  });

  await t.test("reports missing JWT configuration as unavailable, not invalid credentials", async () => {
    const token = createToken();
    delete process.env.JWT_SECRET;
    const result = await invoke({
      authorization: `Bearer ${token}`,
      user,
    });
    assert.equal(result.response.statusCode, 503);
    assert.equal(result.response.body.code, "AUTH_UNAVAILABLE");
    process.env.JWT_SECRET = stableSecret;
  });
});
