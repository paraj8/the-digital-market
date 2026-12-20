const productAdminMiddleware = (req, res, next) => {
  if (!req.user || !["admin", "staff"].includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      code: "ADMIN_ACCESS_REVOKED",
      message: "Access denied. Admin or staff only.",
    });
  }

  return next();
};

module.exports = productAdminMiddleware;
