import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";

import type { AdminOrder, AdminShipment } from "../../api/adminOrderApi";
import AdminOrderDetailsPage from "./AdminOrderDetailsPage";

const mocks = vi.hoisted(() => ({
  useAdminOrder: vi.fn(),
  getOrderShipments: vi.fn(),
  getShipmentReadinessPreview: vi.fn(),
  getCourierCapabilities: vi.fn(),
  getAdminRefundSummary: vi.fn(),
  getShipmentTrackingHistory: vi.fn(),
  reconcileShipment: vi.fn(),
  cancelShipment: vi.fn(),
  refreshShipmentTracking: vi.fn(),
  refreshShipmentLabel: vi.fn(),
  retryShipment: vi.fn(),
  retryShipmentTrackingEvent: vi.fn(),
  confirmShipmentRejection: vi.fn(),
  generateOrderShipments: vi.fn(),
  submitAdminRefund: vi.fn(),
  reconcileAdminRefund: vi.fn(),
  getAdminReturnCasesForOrder: vi.fn(),
  createAdminReturnCase: vi.fn(),
}));

vi.mock("../../hooks/useAdminOrder", () => ({
  useAdminOrder: mocks.useAdminOrder,
}));

vi.mock("../../api/adminOrderApi", () => ({
  getOrderById: vi.fn(),
  getOrderShipments: mocks.getOrderShipments,
  getShipmentReadinessPreview: mocks.getShipmentReadinessPreview,
  getCourierCapabilities: mocks.getCourierCapabilities,
  getAdminRefundSummary: mocks.getAdminRefundSummary,
  getShipmentTrackingHistory: mocks.getShipmentTrackingHistory,
  reconcileShipment: mocks.reconcileShipment,
  cancelShipment: mocks.cancelShipment,
  refreshShipmentTracking: mocks.refreshShipmentTracking,
  refreshShipmentLabel: mocks.refreshShipmentLabel,
  downloadShipmentLabelDocument: vi.fn(),
  retryShipment: mocks.retryShipment,
  retryShipmentTrackingEvent: mocks.retryShipmentTrackingEvent,
  confirmShipmentRejection: mocks.confirmShipmentRejection,
  generateOrderShipments: mocks.generateOrderShipments,
  submitAdminRefund: mocks.submitAdminRefund,
  reconcileAdminRefund: mocks.reconcileAdminRefund,
}));

vi.mock("../../api/adminReturnApi", () => ({
  getAdminReturnCasesForOrder: mocks.getAdminReturnCasesForOrder,
  createAdminReturnCase: mocks.createAdminReturnCase,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const orderId = "6b2b8f7dc9ac78e033f1dac2";
const shipmentId = "6b2b8fa7c9ac78e033f1dae7";

const order = {
  _id: orderId,
  user: { _id: "customer-1", fullName: "Test Customer", email: "test@example.com" },
  items: [{
    product: "product-1",
    title: "Test product",
    image: "",
    price: 500,
    quantity: 1,
    subtotal: 500,
    sku: "TEST-1",
    attributes: {},
    allocations: [{
      warehouseId: "warehouse-1",
      warehouseName: "Jamnagar",
      warehouseCode: "JAM",
      quantity: 1,
    }],
  }],
  shippingAddress: {
    fullName: "Test Customer",
    phone: "9999999999",
    addressLine1: "1 Test Road",
    city: "Jamnagar",
    state: "Gujarat",
    country: "India",
    postalCode: "361001",
  },
  shippingDestination: null,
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
  paymentCapturedAt: "2026-12-20T10:00:00.000Z",
  orderStatus: "processing",
  inventoryStatus: "deducted",
  fulfilmentStatus: "cancellation_unknown",
  reservationRequired: true,
  inventoryReservation: "reservation-1",
  actionEligibility: {
    confirmOrder: { available: false, reason: "Already processing" },
    cancelOrder: { available: false, reason: "Shipment exists" },
    refundReview: { eligible: false, reason: "Manual refund approval required" },
  },
  notes: "",
  createdAt: "2026-12-20T09:00:00.000Z",
  updatedAt: "2026-12-20T10:05:00.000Z",
} as unknown as AdminOrder;

const shipment = {
  _id: shipmentId,
  order: orderId,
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
    warehouseName: "Jamnagar",
    warehouseCode: "JAM",
    city: "Jamnagar",
    state: "Gujarat",
    postalCode: "361001",
    country: "India",
  },
  destination: {
    fullName: "Test Customer",
    phone: "9999999999",
    addressLine1: "1 Test Road",
    city: "Jamnagar",
    state: "Gujarat",
    country: "India",
    postalCode: "361001",
  },
  packages: [{
    packageNumber: 1,
    warehouseId: "warehouse-1",
    quantity: 1,
    actualWeightKg: 0.149,
    volumetricWeightKg: 0.2304,
    chargeableWeightKg: 0.2304,
    lengthCm: 18,
    widthCm: 16,
    heightCm: 4,
    contents: [{
      orderItemIndex: 0,
      productId: "product-1",
      variantId: null,
      sku: "TEST-1",
      quantity: 1,
    }],
  }],
  paymentMode: "prepaid",
  quotedCourierCost: { amount: 65.98, currency: "INR" },
  actualCourierCost: { amount: null, currency: null },
  providerShipmentReference: "provider-ref-1",
  providerOrderReference: "provider-order-1",
  awb: "54406410001260",
  idempotencyKey: "shipment-key-1",
  bookingState: "cancellation_unknown",
  attempts: [{
    operation: "cancel",
    status: "unknown",
    result: "unknown",
    requestedAt: "2026-12-20T10:02:00.000Z",
    finishedAt: "2026-12-20T10:03:00.000Z",
    idempotencyKey: "shipment-key-1",
    errorCode: "SHIPPING_PROVIDER_RESPONSE_UNRECOGNIZED",
    safeMessage: "Delhivery responded, but cancellation was not confirmed.",
    retryable: false,
  }],
  selection: { mode: "automatic", reason: "Lowest cost", comparisons: [] },
  tracking: {
    status: "shipment_created",
    lastFetchedAt: null,
    handedOverAt: null,
    events: [],
  },
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:03:00.000Z",
} as unknown as AdminShipment;

function CurrentLocation() {
  const location = useLocation();
  return (
    <output data-testid="current-location">
      {location.pathname}
      {location.search}
    </output>
  );
}

describe("real admin order tab navigation", () => {
  it("mounts and remounts all real tab components without an uncaught render exception", async () => {
    mocks.useAdminOrder.mockReturnValue({
      order,
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
    mocks.getOrderShipments.mockResolvedValue({ data: [shipment] });
    mocks.getShipmentReadinessPreview.mockResolvedValue({
      data: {
        orderId,
        paymentReady: true,
        inventoryReady: true,
        snapshotsReady: true,
        addressReady: true,
        warehouseReady: true,
        packageMeasurementsReady: true,
        payloadReady: true,
        blockers: [],
        diagnostics: [],
        shipmentReference: "provider-ref-1",
        packageCount: 1,
        shipmentCount: 1,
        quotedCourierCost: { amount: 65.98, currency: "INR" },
        classification: "single_piece",
        groups: [],
        pickupGroups: [],
        existingShipmentCount: 1,
        bookingEnabled: false,
        bookingBlockers: [],
      },
    });
    mocks.getCourierCapabilities.mockResolvedValue({
      data: [{
        providerId: "delhivery",
        configurationStatus: "manual_testing_enabled",
        manualTestingEnabled: true,
        serviceability: true,
        rateEstimation: true,
        expectedTat: true,
        shipmentBooking: true,
        bookingReconciliation: true,
        cancellationReconciliation: true,
        labelGeneration: true,
        shipmentCancellation: true,
        trackingRefresh: true,
        webhooks: false,
        pickupScheduling: false,
        operationStatuses: {},
      }],
    });
    mocks.getAdminRefundSummary.mockResolvedValue({
      success: true,
      data: {
        status: "eligible",
        paymentStatus: "paid",
        orderStatus: "processing",
        refundExecutionEnabled: false,
        refundExecutionDisabledReason: "Refund execution disabled",
        capturedAmountPaise: 55000,
        processedRefundsPaise: 0,
        reservedRefundsPaise: 0,
        remainingRefundableBalancePaise: 55000,
        originalCustomerShippingCharge: 50,
        blockers: [],
        refunds: [],
        returnCases: [],
        shipmentExpenses: {
          shipmentCount: 1,
          verifiedForwardCourierCostPaise: null,
          verifiedForwardCourierCostPackageCount: 0,
          incompleteForwardCostCount: 1,
        },
      },
    });
    mocks.getShipmentTrackingHistory.mockResolvedValue({
      events: [],
      receipts: [],
    });
    mocks.getAdminReturnCasesForOrder.mockResolvedValue({
      success: true,
      cases: [],
      inventoryRestorationEnabled: false,
      inventoryRestorationDisabledReason: "No return activity",
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const uncaught: unknown[] = [];
    const onUnhandled = (event: PromiseRejectionEvent) =>
      uncaught.push(event.reason);
    window.addEventListener("unhandledrejection", onUnhandled);

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter
          initialEntries={[
            `/admin/orders?orderId=${orderId}&tab=overview`,
          ]}
        >
          <CurrentLocation />
          <AdminOrderDetailsPage
            orderId={orderId}
            onBack={vi.fn()}
            onUpdateStatus={vi.fn()}
            updating={false}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );

    for (const tabName of [
      "Shipping",
      "Activity",
      "Shipping",
      "Payments",
      "Returns",
      "Overview",
      "Payments",
      "Activity",
    ]) {
      fireEvent.click(screen.getByRole("tab", { name: tabName }));
      await waitFor(() => {
        expect(
          screen
            .getByRole("tab", { name: tabName })
            .getAttribute("aria-selected")
        ).toBe("true");
      });
      expect(
        screen.queryByText("An unexpected display error occurred")
      ).toBeNull();
    }

    expect(
      screen.getByTestId("current-location").textContent
    ).toContain(`/admin/orders?orderId=${orderId}`);
    expect(uncaught).toHaveLength(0);
    window.removeEventListener("unhandledrejection", onUnhandled);
  });
});
