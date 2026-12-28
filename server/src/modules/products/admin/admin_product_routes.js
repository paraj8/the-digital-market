const express = require("express");

const router = express.Router();

const adminProductController = require(
  "./admin_product_controller"
);

const productArrangementController = require(
  "./product_arrangement_controller"
);

const shippingMeasurementAuditController = require(
  "../../shipping/shipping_measurement_audit_controller"
);
const shippingReadinessController = require(
  "../../shipping/shipping_readiness_controller"
);
const shippingPackagingProfileController = require(
  "../../shipping/shipping_packaging_profile_controller"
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
  "/shipping-packaging-profiles",
  shippingPackagingProfileController.listProfiles
);
router.get(
  "/shipping-packaging-profiles/polybag-presets",
  shippingPackagingProfileController.listReusablePolybagPresetMeasurements
);
router.get(
  "/shipping-packaging-profiles/verified-specifications",
  shippingPackagingProfileController.listVerifiedSpecifications
);
router.post(
  "/shipping-packaging-profiles",
  shippingPackagingProfileController.createProfile
);
router.put(
  "/shipping-packaging-profiles/:id",
  shippingPackagingProfileController.updateProfile
);
router.get(
  "/shipping-packaging-profiles/:id/assigned-products",
  shippingPackagingProfileController.listAssignedProducts
);
router.post(
  "/shipping-packaging-profiles/:id/reassign",
  shippingPackagingProfileController.reassignProduct
);
router.post(
  "/shipping-packaging-profiles/:id/default",
  shippingPackagingProfileController.setDefaultProfile
);
router.delete(
  "/shipping-packaging-profiles/:id",
  shippingPackagingProfileController.deleteProfile
);
router.post(
  "/shipping-packaging-profiles/:id/verify",
  shippingPackagingProfileController.verifyProfile
);
router.post(
  "/shipping-packaging-profiles/:id/duplicate",
  shippingPackagingProfileController.duplicateProfile
);
router.post(
  "/shipping-packaging-profiles/:id/archive",
  shippingPackagingProfileController.archiveProfile
);
router.post(
  "/shipping-packaging-profiles/:id/unarchive",
  shippingPackagingProfileController.unarchiveProfile
);

router.get(
  "/arrangements",
  productArrangementController.getArrangement
);

router.put(
  "/arrangements",
  productArrangementController.saveArrangement
);

router.get(
  "/shipping-measurements",
  shippingMeasurementAuditController.listMeasurements
);
router.get(
  "/:id/shipping-measurements/:measurementKey/history",
  shippingMeasurementAuditController.listHistory
);
router.put(
  "/:id/shipping-measurements/product",
  shippingMeasurementAuditController.saveProductReview
);
router.put(
  "/:id/shipping-measurements/variant/:variantId",
  shippingMeasurementAuditController.saveVariantReview
);
router.get(
  "/shipping-readiness",
  shippingReadinessController.getDiagnostics
);
router.post(
  "/shipping-package-preview",
  shippingReadinessController.previewPackage
);
router.post(
  "/shipping-consolidation-preview",
  shippingReadinessController.previewConsolidation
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

router.get(
  "/:id/deletion-preview",
  adminProductController.getProductDeletionPreview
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