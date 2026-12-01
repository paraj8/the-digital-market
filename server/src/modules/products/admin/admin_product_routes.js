const express = require("express");

const router = express.Router();

const adminProductController = require(
  "./admin_product_controller"
);

const productArrangementController = require(
  "./product_arrangement_controller"
);

const authMiddleware = require(
  "../../../middleware/auth_middleware"
);

const productAdminMiddleware = require(
  "./product_admin_middleware"
);

const upload = require(
  "../../../middleware/upload_middleware"
);

router.use(authMiddleware, productAdminMiddleware);

// =========================================
// ADMIN PRODUCT ROUTES
// =========================================

router.get(
  "/arrangements",
  productArrangementController.getArrangement
);

router.put(
  "/arrangements",
  productArrangementController.saveArrangement
);

// Get all products
router.get(
  "/",
  adminProductController.getAllProducts
);

// Get product by ID
router.get(
  "/:id",
  adminProductController.getProductById
);

// Create product
router.post(
  "/",
  upload.array("images", 8),
  adminProductController.createProduct
);

// Update product
router.put(
  "/:id",
  upload.array("images", 8),
  adminProductController.updateProduct
);

// Delete product
router.delete(
  "/:id",
  adminProductController.deleteProduct
);

module.exports = router;