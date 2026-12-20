const adminMiddleware = (
  req,
  res,
  next
) => {
  if (
    !req.user ||
    req.user.role !== "admin"
  ) {
    return res.status(403).json({
      success: false,
      code: "FORBIDDEN",
      message:
        "Access denied. Admin only.",
    });
  }

  next();
};

module.exports =
  adminMiddleware;