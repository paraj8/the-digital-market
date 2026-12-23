import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import type { AdminOrder, AdminShipment } from "../../api/adminOrderApi";
import AdminOrderDetailsPage from "./AdminOrderDetailsPage";

const mocks = vi.hoisted(() => ({
  useAdminOrder: vi.fn(),
  getOrderShipments: vi.fn(),
  getShipmentReadinessPreview: vi.fn(),
  getCourierCapabilities: vi.fn(),
}));

vi.mock("../../hooks/useAdminOrder", () => ({
  useAdminOrder: mocks.useAdminOrder,
}));

vi.mock("../../api/adminOrderApi", () => ({
  getOrderShipments: mocks.getOrderShipments,
  getShipmentReadinessPreview: mocks.getShipmentReadinessPreview,
  getCourierCapabilities: mocks.getCourierCapabilities,
  getAdminRefundSummary: vi.fn(),
  getShipmentTrackingHistory: vi.fn(),
}));

vi.mock("./components/ShipmentOperations", () => ({
  default: () => <div>Existing guarded shipment operations</div>,
}));

vi.mock("./components/ReturnReadinessPanel", () => ({
  default: () => <div>Recorded return readiness panel</div>,
}));

vi.mock("./components/RefundManagement", () => ({
  default: () => <div>Existing refund management</div>,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const order: AdminOrder = {
  _id: "mongo-order-12345678",
  user: { _id: "customer-1", fullName: "Ada Customer", email: "ada@example.com" },
  items: [
    {
      product: "product-1",
      title: "Test product",
      image: "",
      price: 250,
      quantity: 2,
      subtotal: 500,
      sku: "TEST-1",
      attributes: { Size: "Large" },
      allocations: [
        {
          warehouseId: "warehouse-1",
          warehouseName: "Main warehouse",
          warehouseCode: "WH-1",
          quantity: 2,
        },
      ],
    },
  ],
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
  subtotal: 500,
  discount: 0,
  shippingCharge: 50,
  customerShippingCharge: 50,
  tax: 0,
  totalAmount: 550,
  paymentMethod: "Razorpay",
  paymentStatus: "paid",
  paymentCaptureStatus: "captured",
  paymentCapturedAt: "2026-03-01T10:00:00.000Z",
  orderStatus: "pending",
  inventoryStatus: "deducted",
  fulfilmentStatus: "ready",
  reservationRequired: true,
  inventoryReservation: "reservation-1",
  actionEligibility: {
    confirmOrder: { available: true, reason: null },
    cancelOrder: { available: true, reason: null },
    refundReview: { eligible: true, reason: "Eligible" },
  },
  notes: "",
  createdAt: "2026-03-01T09:00:00.000Z",
  updatedAt: "2026-03-01T10:00:00.000Z",
};

const shipment: AdminShipment = {
  _id: "shipment-1",
  order: order._id,
  quote: "quote-1",
  shipmentKey: "shipment-key-1",
  providerId: "delhivery",
  providerCapabilities: {
    shipmentCreation: true,
    shipmentReconciliation: true,
    cancellationReconciliation: true,
    cancellation: true,
    labelRetrieval: true,
    tracking: true,
  },
  warehouse: {
    warehouseId: "warehouse-1",
    warehouseName: "Main warehouse",
    warehouseCode: "WH-1",
    city: "Pune",
    state: "Maharashtra",
    postalCode: "411001",
    country: "India",
  },
  destination: {
    fullName: "Ada Customer",
    phone: "9999999999",
    addressLine1: "1 Test Road",
    city: "Pune",
    state: "Maharashtra",
    country: "India",
    postalCode: "411001",
  },
  packages: [],
  paymentMode: "prepaid",
  quotedCourierCost: { amount: 40, currency: "INR" },
  providerShipmentReference: null,
  providerOrderReference: null,
  awb: null,
  idempotencyKey: "shipment-key-1",
  bookingState: "booked",
  attempts: [],
  selection: { mode: "automatic", reason: "Lowest cost", comparisons: [] },
  tracking: { status: "shipment_created", lastFetchedAt: null, events: [] },
  createdAt: "2026-03-01T10:00:00.000Z",
  updatedAt: "2026-03-01T10:00:00.000Z",
};

function renderDetails(
  onUpdateStatus = vi.fn(),
  orderOverride: AdminOrder = order,
  shipments: AdminShipment[] = []
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  mocks.useAdminOrder.mockReturnValue({
    order: orderOverride,
    loading: false,
    error: null,
    refetch: vi.fn(),
  });
  mocks.getOrderShipments.mockResolvedValue({ data: shipments });
  mocks.getShipmentReadinessPreview.mockResolvedValue({
    data: { bookingEnabled: false, payloadReady: false },
  });
  mocks.getCourierCapabilities.mockResolvedValue({ data: [] });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AdminOrderDetailsPage
          orderId={order._id}
          onBack={vi.fn()}
          onUpdateStatus={onUpdateStatus}
          updating={false}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return onUpdateStatus;
}

describe("AdminOrderDetailsPage", () => {
  it("shows a readable order reference, overview content, and backend-gated confirmation", async () => {
    const updateStatus = renderDetails();

    expect(screen.getByRole("heading", { name: "Order #12345678" })).toBeTruthy();
    expect(screen.getByText("Test product")).toBeTruthy();
    expect(screen.getByText("Main warehouse (WH-1) × 2")).toBeTruthy();
    await waitFor(() => {
      expect(mocks.getOrderShipments).toHaveBeenCalledWith(order._id);
    });

    fireEvent.click(screen.getByRole("button", { name: "Confirm order" }));
    await waitFor(() => {
      expect(updateStatus).toHaveBeenCalledWith(order._id, "confirmed");
    });
  });

  it("shows the existing shipment workflow in its dedicated tab", () => {
    renderDetails();
    fireEvent.click(screen.getByRole("tab", { name: "Shipping" }));
    expect(screen.getByText("Existing guarded shipment operations")).toBeTruthy();
  });

  it("uses a separate cancellation reconciliation action for uncertain cancellation", async () => {
    const cancellationUnknown: AdminShipment = {
      ...shipment,
      bookingState: "cancellation_unknown",
    };
    renderDetails(
      vi.fn(),
      { ...order, fulfilmentStatus: "shipment_cancelled" },
      [cancellationUnknown]
    );

    expect(
      await screen.findByRole("heading", {
        name: "Cancellation confirmation required",
      })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Resolve cancellation" })).toBeTruthy();
    expect(screen.queryByText("Shipment confirmation required")).toBeNull();
  });

  it("moves through tabs with arrow keys", () => {
    renderDetails();
    const overviewTab = screen.getByRole("tab", { name: "Overview" });
    overviewTab.focus();
    fireEvent.keyDown(overviewTab, { key: "ArrowRight" });

    const shippingTab = screen.getByRole("tab", { name: "Shipping" });
    expect(shippingTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(shippingTab);
  });
});
