import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";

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
  default: () => (
    <>
      <div>Existing guarded shipment operations</div>
      <div id="shipment-card-shipment-1" />
    </>
  ),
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

function CurrentLocation() {
  const location = useLocation();
  return (
    <output data-testid="current-location">
      {location.pathname}
      {location.search}
      {location.hash}
    </output>
  );
}

function NavigationControls() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate(-1)}>
        Browser back
      </button>
      <button type="button" onClick={() => navigate(1)}>
        Browser forward
      </button>
    </>
  );
}

function renderDetails(
  onUpdateStatus = vi.fn(),
  orderOverride: AdminOrder = order,
  shipments: AdminShipment[] = [],
  initialEntry = `/admin/orders/${order._id}`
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
      <MemoryRouter initialEntries={[initialEntry]}>
        <CurrentLocation />
        <NavigationControls />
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

  it("opens legacy shipment fragments in Shipping and handles missing targets", async () => {
    renderDetails(
      vi.fn(),
      order,
      [shipment],
      `/admin/orders/${order._id}#shipment-card-${shipment._id}`
    );

    await waitFor(() => {
      expect(
        screen.getByRole("tab", { name: "Shipping" }).getAttribute("aria-selected")
      ).toBe("true");
      expect(screen.getByTestId("current-location").textContent).toContain(
        `?tab=shipping&shipment=${shipment._id}`
      );
    });

    cleanup();
    renderDetails(
      vi.fn(),
      order,
      [],
      `/admin/orders/${order._id}?tab=shipping&shipment=missing-shipment`
    );
    await waitFor(() => {
      expect(
        screen.getByRole("tab", { name: "Shipping" }).getAttribute("aria-selected")
      ).toBe("true");
      expect(screen.getByTestId("current-location").textContent).toContain(
        "?tab=shipping"
      );
      expect(screen.getByTestId("current-location").textContent).not.toContain(
        "shipment=missing-shipment"
      );
    });
  });

  it("labels a cancelled and active shipment group as partially fulfilled", async () => {
    const activeShipment = {
      ...shipment,
      _id: "shipment-2",
    };
    const cancelledShipment = {
      ...shipment,
      bookingState: "cancelled" as const,
    };
    renderDetails(vi.fn(), order, [cancelledShipment, activeShipment]);

    expect(
      (await screen.findAllByText("Partially Fulfilled")).length
    ).toBe(2);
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

  it("preserves the order route through repeated tab navigation and browser history", async () => {
    renderDetails(
      vi.fn(),
      order,
      [],
      `/admin/orders?orderId=${order._id}&tab=overview`
    );

    for (const tabName of [
      "Shipping",
      "Activity",
      "Shipping",
      "Payments",
      "Returns",
      "Overview",
      "Shipping",
      "Overview",
    ]) {
      fireEvent.click(screen.getByRole("tab", { name: tabName }));
      await waitFor(() => {
        expect(
          screen
            .getByRole("tab", { name: tabName })
            .getAttribute("aria-selected")
        ).toBe("true");
      });
    }

    expect(screen.getByTestId("current-location").textContent).toContain(
      `/admin/orders?orderId=${order._id}`
    );

    fireEvent.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => {
      expect(
        screen
          .getByRole("tab", { name: "Shipping" })
          .getAttribute("aria-selected")
      ).toBe("true");
    });

    fireEvent.click(screen.getByRole("button", { name: "Browser forward" }));
    await waitFor(() => {
      expect(
        screen
          .getByRole("tab", { name: "Overview" })
          .getAttribute("aria-selected")
      ).toBe("true");
    });
  });

  it("normalizes invalid direct tab parameters and loading states", async () => {
    renderDetails(
      vi.fn(),
      order,
      [],
      `/admin/orders?orderId=${order._id}&tab=not-a-tab`
    );

    await waitFor(() => {
      expect(
        screen
          .getByRole("tab", { name: "Overview" })
          .getAttribute("aria-selected")
      ).toBe("true");
      expect(
        screen.getByTestId("current-location").textContent
      ).not.toContain("tab=");
    });

    cleanup();
    mocks.useAdminOrder.mockReturnValue({
      order: null,
      loading: true,
      error: null,
      refetch: vi.fn(),
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter
          initialEntries={[
            `/admin/orders?orderId=${order._id}&tab=shipping`,
          ]}
        >
          <CurrentLocation />
          <AdminOrderDetailsPage
            orderId={order._id}
            onBack={vi.fn()}
            onUpdateStatus={vi.fn()}
            updating={false}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(await screen.findByText("Loading order details...")).toBeTruthy();
  });
});
