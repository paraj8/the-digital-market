import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

import type { AdminOrder } from "../../api/adminOrderApi";
import AdminOrdersPage from "./AdminOrdersPage";

const mocks = vi.hoisted(() => ({
  getAllOrders: vi.fn(),
  updateOrderStatus: vi.fn(),
}));

vi.mock("../../api/adminOrderApi", () => ({
  getAllOrders: mocks.getAllOrders,
  updateOrderStatus: mocks.updateOrderStatus,
}));

vi.mock("./AdminOrderDetailsPage", () => ({
  default: ({
    orderId,
    onBack,
  }: {
    orderId: string;
    onBack: () => void;
  }) => (
    <section>
      <h1>Order details test</h1>
      <p>{orderId}</p>
      <button type="button" onClick={onBack}>Back to orders</button>
    </section>
  ),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const order = {
  _id: "mongo-order-12345678",
  user: { _id: "customer-1", fullName: "Ada Customer", email: "ada@example.com" },
  items: [],
  shippingAddress: {
    _id: "address-1",
    fullName: "Ada Customer",
    phone: "9999999999",
    addressLine1: "1 Test Road",
    city: "Pune",
    state: "Maharashtra",
    country: "India",
    postalCode: "411001",
    addressType: "home",
  },
  coupon: null,
  subtotal: 0,
  discount: 0,
  shippingCharge: 0,
  tax: 0,
  totalAmount: 0,
  paymentMethod: "Razorpay",
  paymentStatus: "paid",
  orderStatus: "confirmed",
  actionEligibility: {
    confirmOrder: { available: false, reason: "Only pending orders can be confirmed." },
    cancelOrder: { available: true, reason: null },
    refundReview: { eligible: false, reason: "Not eligible." },
  },
  notes: "",
  createdAt: "2026-03-01T09:00:00.000Z",
  updatedAt: "2026-03-01T10:00:00.000Z",
} as AdminOrder;

function CurrentLocation() {
  const location = useLocation();
  return (
    <output data-testid="current-location">
      {location.pathname}{location.search}
    </output>
  );
}

describe("AdminOrdersPage order deep links", () => {
  it("opens existing orderId query links and returns to the filtered list", async () => {
    mocks.getAllOrders.mockResolvedValue({
      success: true,
      data: [order],
      pagination: {
        currentPage: 1,
        limit: 20,
        totalOrders: 1,
        totalPages: 1,
      },
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter
          initialEntries={["/admin/orders?paymentStatus=paid&orderId=mongo-order-12345678"]}
        >
          <Routes>
            <Route path="/admin/orders" element={<AdminOrdersPage />} />
          </Routes>
          <CurrentLocation />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText("mongo-order-12345678")).toBeTruthy();
    expect(screen.getByTestId("current-location").textContent).toContain(
      "paymentStatus=paid"
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to orders" }));

    await waitFor(() => {
      expect(screen.getByTestId("current-location").textContent).toBe(
        "/admin/orders?paymentStatus=paid"
      );
    });
    expect((await screen.findAllByText("Ada Customer")).length).toBeGreaterThan(1);
  });
});
