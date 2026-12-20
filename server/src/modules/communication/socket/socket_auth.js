const authMiddleware = require("../../../middleware/auth_middleware");

const authenticateSocket = async (socket, next) => {
  const authorization = socket.handshake.headers.authorization;
  const token =
    socket.handshake.auth?.token ||
    (authorization?.startsWith("Bearer ") ? authorization.slice(7) : null);

  if (!token) {
    const error = new Error("Authentication required");
    error.data = { code: "AUTH_REQUIRED" };
    return next(error);
  }

  try {
    const session = await authMiddleware.getAuthenticatedSession(`Bearer ${token}`);
    if (!session) {
      const error = new Error("Authentication required");
      error.data = { code: "AUTH_REQUIRED" };
      return next(error);
    }

    socket.user = session.user;
    socket.auth = session.decoded;
    return next();
  } catch (sessionError) {
    const error = new Error(
      sessionError.authCode
        ? sessionError.message
        : "Authentication is temporarily unavailable"
    );
    error.data = {
      code: sessionError.authCode || "AUTH_UNAVAILABLE",
    };
    return next(error);
  }
};

module.exports = authenticateSocket;
