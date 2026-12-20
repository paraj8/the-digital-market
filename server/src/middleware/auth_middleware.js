const jwt = require("jsonwebtoken");
const User = require("../modules/users/users_model");

const createAuthError = (statusCode, code, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.authCode = code;
  return error;
};

const verifyAccessToken = (token) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw createAuthError(
      503,
      "AUTH_UNAVAILABLE",
      "Authentication is temporarily unavailable"
    );
  }

  try {
    return jwt.verify(token, secret);
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      throw createAuthError(401, "TOKEN_EXPIRED", "Your session has expired");
    }

    throw createAuthError(401, "TOKEN_INVALID", "Invalid authentication credentials");
  }
};

const getAuthenticatedSession = async (authHeader) => {
  if (!authHeader) {
    return null;
  }

  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  if (!match) {
    throw createAuthError(401, "TOKEN_INVALID", "Invalid authentication credentials");
  }

  const decoded = verifyAccessToken(match[1]);
  if (!decoded || !decoded.id) {
    throw createAuthError(401, "TOKEN_INVALID", "Invalid authentication credentials");
  }

  const user = await User.findById(decoded.id).select("-password");
  if (!user) {
    throw createAuthError(401, "ACCOUNT_NOT_FOUND", "This account is no longer available");
  }

  if (user.deletedAt) {
    throw createAuthError(401, "ACCOUNT_DELETED", "This account is no longer available");
  }

  if (user.isBlocked) {
    throw createAuthError(403, "ACCOUNT_BLOCKED", "Your account has been blocked");
  }

  if (!user.isVerified) {
    throw createAuthError(403, "ACCOUNT_UNVERIFIED", "This account is not verified");
  }

  const tokenVersion = Number(decoded.authVersion ?? 0);
  const currentVersion = Number(user.authVersion ?? 0);
  if (
    !Number.isSafeInteger(tokenVersion) ||
    !Number.isSafeInteger(currentVersion) ||
    tokenVersion !== currentVersion
  ) {
    throw createAuthError(401, "SESSION_REVOKED", "This session is no longer valid");
  }

  return { user, decoded };
};

const handleAuthError = (res, next, error) => {
  if (error.authCode) {
    return res.status(error.statusCode).json({
      success: false,
      code: error.authCode,
      message: error.message,
    });
  }

  return next(error);
};

const authMiddleware = async (req, res, next) => {
  try {
    const session = await getAuthenticatedSession(req.headers.authorization);
    if (!session) {
      return res.status(401).json({
        success: false,
        code: "AUTH_REQUIRED",
        message: "Authentication required",
      });
    }

    req.user = session.user;
    req.auth = session.decoded;
    return next();
  } catch (error) {
    return handleAuthError(res, next, error);
  }
};

const optionalAuthMiddleware = async (req, res, next) => {
  try {
    const session = await getAuthenticatedSession(req.headers.authorization);
    if (session) {
      req.user = session.user;
      req.auth = session.decoded;
    }
    return next();
  } catch (error) {
    return handleAuthError(res, next, error);
  }
};

authMiddleware.optional = optionalAuthMiddleware;
authMiddleware.getAuthenticatedSession = getAuthenticatedSession;

module.exports = authMiddleware;
