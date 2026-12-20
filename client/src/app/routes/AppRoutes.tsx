import { Routes, Route } from "react-router-dom";

import MainLayout from "../../user/layouts/MainLayout";
import { CustomerThemeProvider } from "../../user/features/theme/CustomerThemeProvider";

// =====================================
// ADMIN
// =====================================

import AdminProtectedRoute from "../../admin/components/auth/AdminProtectedRoute";
import CustomerProtectedRoute from "../../user/components/auth/CustomerProtectedRoute";
import AdminLayout from "../../admin/components/layout/AdminLayout";

import AdminLoginPage from "../../admin/pages/AdminLoginPage";
import AdminDashboardPage from "../../admin/pages/dashboard/AdminDashboardPage";
import AdminOrdersPage from "../../admin/pages/orders/AdminOrdersPage";
import AdminProductsPage from "../../admin/pages/products/AdminProductsPage";
import AdminWarehousesPage from "../../admin/pages/warehouses/AdminWarehousesPage";
import AdminInventoryPage from "../../admin/pages/inventory/AdminInventoryPage";
import AdminCategoriesPage from "../../admin/pages/categories/AdminCategoriesPage";
import AdminCustomersPage from "../../admin/pages/customers/AdminCustomersPage";
import AdminStaffPage from "../../admin/pages/staff/AdminStaffPage";
import AdminCouponsPage from "../../admin/pages/coupons/AdminCouponsPage";
import AdminDiscountsPage from "../../admin/pages/discounts/AdminDiscountsPage";
import AdminAnalyticsPage from "../../admin/pages/analytics/AdminAnalyticsPage";
import AdminSettingsPage from "../../admin/pages/settings/AdminSettingsPage";
import AdminMessagesPage from "../../admin/pages/messages/AdminMessagesPage";
import AdminReturnsPage from "../../admin/pages/returns/AdminReturnsPage";

// =====================================
// CUSTOMER
// =====================================

import HomePage from "../../user/pages/home/HomePage";
import AllCategoriesPage from "../../user/pages/category/AllCategoriesPage";
import CategoryLandingPage from "../../user/pages/category/CategoryLandingPage";
import ProductDetailsPage from "../../user/pages/product/ProductDetailsPage";
import ProductListingPage from "../../user/pages/product/ProductListingPage";

import RegisterPage from "../../user/pages/auth/RegisterPage";
import VerifyOtpPage from "../../user/pages/auth/VerifyOtpPage";
import LoginPage from "../../user/pages/auth/LoginPage";
import ForgotPasswordPage from "../../user/pages/auth/ForgotPasswordPage";
import ResetPasswordPage from "../../user/pages/auth/ResetPasswordPage";
import VerifyForgotPasswordOtpPage from "../../user/pages/auth/VerifyForgotPasswordOtpPage";

import ProfilePage from "../../user/pages/account/profile/ProfilePage";
import OrdersPage from "../../user/pages/shopping/orders/OrdersPage";
import WishlistPage from "../../user/pages/shopping/wishlist/WishlistPage";
import CartPage from "../../user/pages/shopping/cart/CartPage";

import CheckoutPage from "../../user/pages/shopping/checkout/CheckoutPage";
import CheckoutReviewPage from "../../user/pages/shopping/checkout/CheckoutReviewPage";
import CheckoutPaymentStatusPage from "../../user/pages/shopping/checkout/CheckoutPaymentStatusPage";

import MessagesPage from "../../user/pages/communication/messages/MessagesPage";
import AiAssistantPage from "../../user/pages/communication/ai/AiAssistantPage";
import AddressesPage from "../../user/pages/account/addresses/AddressesPage";
import SettingsPage from "../../user/pages/account/settings/SettingsPage";
import OrderDetailsPage from "../../user/pages/shopping/orders/OrderDetailsPage";
import PolicyPage from "../../user/pages/policies/PolicyPage";
import ContactPage from "../../user/pages/policies/ContactPage";

// =====================================
// APP ROUTES
// =====================================

function AppRoutes() {
  return (
    <Routes>

      {/* ===================================== */}
      {/* ADMIN */}
      {/* ===================================== */}

      <Route
        path="/admin/login"
        element={<AdminLoginPage />}
      />

      <Route element={<AdminProtectedRoute />}>
        <Route
          path="/admin"
          element={<AdminLayout />}
        >
          {/* Dashboard */}
          <Route
            index
            element={<AdminDashboardPage />}
          />

          {/* Orders */}
          <Route
            path="orders"
            element={<AdminOrdersPage />}
          />
          <Route
            path="returns"
            element={<AdminReturnsPage />}
          />

          {/* Products */}
          <Route
            path="products"
            element={<AdminProductsPage />}
          />

          {/* Warehouses */}
          <Route
            path="warehouses"
            element={<AdminWarehousesPage />}
          />

          {/* Inventory */}
          <Route
            path="inventory"
            element={<AdminInventoryPage />}
          />

          {/* Categories */}
          <Route
            path="categories"
            element={<AdminCategoriesPage />}
          />

          {/* Customers */}
          <Route
            path="customers"
            element={<AdminCustomersPage />}
          />

          {/* Staff */}
          <Route
            path="staff"
            element={<AdminStaffPage />}
          />

          {/* Coupons */}
          <Route
            path="coupons"
            element={<AdminCouponsPage />}
          />

          {/* Discounts */}
          <Route
            path="discounts"
            element={<AdminDiscountsPage />}
          />

          {/* Analytics */}
          <Route
            path="analytics"
            element={<AdminAnalyticsPage />}
          />

          {/* Settings */}
          <Route
            path="settings"
            element={<AdminSettingsPage />}
          />

          {/* Customer support messages */}
          <Route
            path="messages"
            element={<AdminMessagesPage />}
          />
        </Route>
      </Route>

      {/* ===================================== */}
      {/* CUSTOMER */}
      {/* ===================================== */}

      <Route element={<CustomerThemeProvider />}>

        {/* Customer auth */}
        <Route
          path="/register"
          element={<RegisterPage />}
        />
        <Route
          path="/verify-otp"
          element={<VerifyOtpPage />}
        />
        <Route
          path="/login"
          element={<LoginPage />}
        />
        <Route
          path="/forgot-password"
          element={<ForgotPasswordPage />}
        />
        <Route
          path="/verify-forgot-password-otp"
          element={<VerifyForgotPasswordOtpPage />}
        />
        <Route
          path="/reset-password"
          element={<ResetPasswordPage />}
        />

        {/* Customer storefront */}
        <Route element={<MainLayout />}>
          <Route
            path="/privacy-policy"
            element={<PolicyPage slug="privacy-policy" />}
          />
          <Route
            path="/terms"
            element={<PolicyPage slug="terms" />}
          />
          <Route
            path="/shipping-policy"
            element={<PolicyPage slug="shipping-policy" />}
          />
          <Route
            path="/return-policy"
            element={<PolicyPage slug="return-policy" />}
          />
          <Route
            path="/refund-policy"
            element={<PolicyPage slug="refund-policy" />}
          />
          <Route
            path="/contact"
            element={<ContactPage />}
          />

          {/* Home */}
          <Route
            path="/"
            element={<HomePage />}
          />

          {/* Products */}
          <Route
            path="/products"
            element={<ProductListingPage />}
          />

          {/* All Categories */}
          <Route
            path="/categories"
            element={<AllCategoriesPage />}
          />

          {/* Category Landing */}
          <Route
            path="/categories/:slug"
            element={<CategoryLandingPage />}
          />

          {/* Product Details */}
          <Route
            path="/product/:slug"
            element={<ProductDetailsPage />}
          />

          <Route element={<CustomerProtectedRoute />}>
            {/* Profile */}
            <Route
              path="/profile"
              element={<ProfilePage />}
            />

            {/* Orders */}
            <Route
              path="/orders"
              element={<OrdersPage />}
            />
            <Route
              path="/orders/:id"
              element={<OrderDetailsPage />}
            />

            {/* Wishlist */}
            <Route
              path="/wishlist"
              element={<WishlistPage />}
            />

            {/* Cart */}
            <Route
              path="/cart"
              element={<CartPage />}
            />

            {/* Messages */}
            <Route
              path="/messages"
              element={<MessagesPage />}
            />

            {/* AI Assistant */}
            <Route
              path="/ai"
              element={<AiAssistantPage />}
            />

            {/* Addresses */}
            <Route
              path="/addresses"
              element={<AddressesPage />}
            />

            {/* Settings */}
            <Route
              path="/settings"
              element={<SettingsPage />}
            />

            {/* Checkout */}
            <Route
              path="/checkout"
              element={<CheckoutPage />}
            />

            {/* Checkout Review */}
            <Route
              path="/checkout/review"
              element={<CheckoutReviewPage />}
            />

            {/* Payment Status */}
            <Route
              path="/checkout/payment-status"
              element={<CheckoutPaymentStatusPage />}
            />
          </Route>
        </Route>
      </Route>

    </Routes>
  );
}

export default AppRoutes;