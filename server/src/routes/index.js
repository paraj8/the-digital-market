const express = require("express");

const router = express.Router();

// Admin Routes

const adminProductRoutes = require(
  "../modules/products/admin/admin_product_routes"
);

const adminOrderRoutes = require(
  "../modules/orders/admin/admin_order_routes"
);
const adminCustomerRoutes = require(
  "../modules/users/admin/admin_customer_routes"
);
const warehouseRoutes = require(
  "../modules/warehouses/warehouse_routes"
);
const inventoryRoutes = require(
  "../modules/inventory/inventory_routes"
);
const adminAnalyticsRoutes = require(
  "../modules/analytics/admin_analytics_routes"
);
const adminDashboardRoutes = require(
  "../modules/dashboard/dashboard_routes"
);


// User Routes
const authRoutes = require("../modules/auth");
const categoryRoutes = require("../modules/categories");
const productRoutes = require("../modules/products");
const wishlistRoutes = require("../modules/wishlist");
const cartRoutes = require("../modules/carts");
const addressRoutes = require("../modules/address");
const cashfreeRoutes = require("../modules/cashfree");
const razorpayRoutes = require("../modules/razorpay");
const couponRoutes = require("../modules/coupons");
const discountRoutes = require("../modules/discounts");
const communicationRoutes = require("../modules/communication");
const ordersRoutes = require("../modules/orders");
const usersRoutes = require("../modules/users");
const reviewsRoutes = require("../modules/reviews");
const shippingRoutes = require("../modules/shipping");
const adminTrackingWebhookRoutes = require(
  "../modules/shipping/admin_tracking_webhook_routes"
);
const returnCaseRoutes = require("../modules/returns/return_case_routes");

// User Routes
router.use("/auth", authRoutes);
router.use("/categories", categoryRoutes);
router.use("/cashfree", cashfreeRoutes);
router.use("/razorpay", razorpayRoutes);
router.use("/products", productRoutes);
router.use("/wishlist", wishlistRoutes);
router.use("/coupons", couponRoutes);
router.use("/discounts", discountRoutes);
router.use("/communication", communicationRoutes);
router.use("/cart", cartRoutes);
router.use("/addresses", addressRoutes);
router.use("/orders", ordersRoutes);
router.use("/users", usersRoutes);
router.use("/reviews", reviewsRoutes);
router.use("/shipping", shippingRoutes);
router.use("/admin/shipping/tracking-webhooks", adminTrackingWebhookRoutes);

// Admin Routes
router.use("/admin/products", adminProductRoutes);
router.use("/admin/orders", adminOrderRoutes);
router.use("/admin/returns", returnCaseRoutes);
router.use("/admin/customers", adminCustomerRoutes);
router.use("/admin/warehouses", warehouseRoutes);
router.use("/admin/inventory", inventoryRoutes);
router.use("/admin/analytics", adminAnalyticsRoutes);
router.use("/admin/dashboard", adminDashboardRoutes);
module.exports = router;