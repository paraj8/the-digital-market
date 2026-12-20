const express = require("express");
const router = express.Router();

const authController = require("./auth_controller");
const authMiddleware = require("../../middleware/auth_middleware");
const productAdminMiddleware = require("../products/admin/product_admin_middleware");

router.post("/register", authController.register);
router.post("/verify-otp", authController.verifyOTP);
router.post("/login", authController.login);
router.post("/admin/login", authController.adminLogin);
router.get(
  "/admin/session",
  authMiddleware,
  productAdminMiddleware,
  (req, res) => {
    if (req.auth?.panel !== "admin") {
      return res.status(403).json({
        success: false,
        code: "AUTH_CONTEXT_MISMATCH",
        message: "This account cannot use an administrator session",
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        id: req.user._id.toString(),
        fullName: req.user.fullName,
        email: req.user.email,
        role: req.user.role,
      },
    });
  }
);

router.post(
  "/forgot-password",
  authController.forgotPassword
);
router.post(
  "/verify-forgot-password-otp",
  authController.verifyForgotPasswordOTP
);
router.post(
  "/reset-password",
  authController.resetPassword
);

module.exports = router;