import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  cancelShipment,
  generateOrderShipments,
  getCourierCapabilities,
  getOrderShipments,
  getShipmentTrackingHistory,
  getShipmentReadinessPreview,
  reconcileShipment,
  refreshShipmentLabel,
  type AdminOrder,
  type AdminCourierCapabilities,
  type AdminShipment,
  type AdminShipmentReadinessPreview,
} from "../../../api/adminOrderApi";
import ShipmentOperations from "./ShipmentOperations";

vi.mock("../../../api/adminOrderApi", () => ({
  cancelShipment: vi.fn(),
  downloadShipmentLabelDocument: vi.fn(),
  generateOrderShipments: vi.fn(),
  getCourierCapabilities: vi.fn(),
  getOrderShipments: vi.fn(),
  getShipmentReadinessPreview: vi.fn(),
  getShipmentTrackingHistory: vi.fn(),
  reconcileShipment: vi.fn(),
  refreshShipmentLabel: vi.fn(),
  refreshShipmentTracking: vi.fn(),
  retryShipment: vi.fn(),
  retryShipmentTrackingEvent: vi.fn(),
}));

vi.mock("./ReturnReadinessPanel", () => ({
  default: () => null,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const readinessPreview: AdminShipmentReadinessPreview = {
  orderId: "order-1",
  paymentReady: true,
  inventoryReady: true,
  snapshotsReady: true,
  addressReady: true,
  warehouseReady: true,
  packageMeasurementsReady: true,
  payloadReady: true,
  blockers: [],
  diagnostics: [],
  shipmentReference: "dlv_test",
  packageCount: 1,
  shipmentCount: 1,
  quotedCourierCost: { amount: 65.98, currency: "INR" },
  classification: "single_piece",
  groups: [
    {
      shipmentReference: "dlv_test",
      warehouse: {
        warehouseId: "warehouse-1",
        name: "Main warehouse",
        code: "WH-1",
        status: "ready",
        pickupLocationStatus: "verified",
        pickupLocationName: "Main Pickup",
      },
      packageCount: 1,
      packages: [
        {
          packageNumber: 1,
          quantity: 2,
          actualWeightKg: 1.2,
          volumetricWeightKg: 0.8,
          chargeableWeightKg: 1.2,
          lengthCm: 20,
          widthCm: 15,
          heightCm: 10,
          contents: [{ title: "Test item", sku: "TEST-1", quantity: 2 }],
        },
      ],
      classification: "single_piece",
      paymentReady: true,
      inventoryReady: true,
      addressReady: true,
      packageMeasurementsReady: true,
      payloadReady: true,
      blockers: [],
    },
  ],
  pickupGroups: [],
  existingShipmentCount: 0,
  bookingEnabled: true,
  bookingBlockers: [],
};

const courierCapabilities: AdminCourierCapabilities = {
  providerId: "delhivery",
  configurationStatus: "manual_testing_enabled",
  manualTestingEnabled: true,
  operationStatuses: {
    expectedTat: "live_verified",
    createShipment: "manual_testing",
    trackShipment: "manual_testing",
    retrieveLabel: "manual_testing",
    cancelShipment: "manual_testing",
  },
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
};

const makeOrder = (): AdminOrder =>
  ({
    _id: "order-1",
    items: [
      {
        product: "product-1",
        title: "Test item",
        image: "",
        price: 10,
        quantity: 2,
        subtotal: 20,
      },
    ],
    shippingAddress: {
      _id: "address-1",
      fullName: "Test Customer",
      phone: "5550100",
      addressLine1: "1 Test Road",
      city: "Test City",
      state: "Test State",
      country: "India",
      postalCode: "100001",
      addressType: "home",
    },
    shippingDestination: null,
    paymentStatus: "paid",
    paymentCaptureStatus: "captured",
    reservationRequired: true,
    inventoryStatus: "deducted",
    fulfilmentStatus: "ready",
    orderStatus: "processing",
  }) as AdminOrder;

const renderOperations = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ShipmentOperations order={makeOrder()} />
    </QueryClientProvider>
  );
};

describe("ShipmentOperations", () => {
  it("shows sanitized shipment readiness reason codes to administrators", async () => {
    vi.mocked(getOrderShipments).mockResolvedValue({ data: [] } as never);
    vi.mocked(getShipmentReadinessPreview).mockResolvedValue({
      data: {
        ...readinessPreview,
        inventoryReady: false,
        snapshotsReady: false,
        diagnostics: [
          {
            code: "RESERVATION_NOT_CONSUMED",
            message: "The saved inventory reservation has not been consumed.",
            expected: "consumed",
            actual: "active",
          },
        ],
      },
    } as never);
    vi.mocked(getCourierCapabilities).mockResolvedValue({
      data: [courierCapabilities],
    } as never);

    renderOperations();
    expect(await screen.findByText("RESERVATION_NOT_CONSUMED")).toBeTruthy();
    expect(screen.getByText(/Expected: consumed · Actual: active/)).toBeTruthy();
  });

  it("shows the live booking summary and waits for explicit administrator confirmation", async () => {
    vi.mocked(getOrderShipments).mockResolvedValue({ data: [] } as never);
    vi.mocked(getShipmentReadinessPreview).mockResolvedValue({
      data: readinessPreview,
    } as never);
    vi.mocked(getCourierCapabilities).mockResolvedValue({
      data: [courierCapabilities],
    } as never);
    vi.mocked(generateOrderShipments).mockResolvedValue({ data: [] } as never);

    renderOperations();
    expect(await screen.findByText("Production Testing")).toBeTruthy();
    fireEvent.click(
      await screen.findByRole("button", { name: "Create shipment" })
    );

    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(
      screen.getByText(
        "Test Customer, 5550100, 1 Test Road, Test City, Test State, 100001"
      )
    ).toBeTruthy();
    expect(
      screen.getByText("Registered Delhivery pickup: Main Pickup")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "20 × 15 × 10 cm · 1.2 kg gross · 1.2 kg chargeable"
      )
    ).toBeTruthy();
    expect(screen.getByText("INR 65.98")).toBeTruthy();
    expect(generateOrderShipments).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "Confirm create shipment" })
    );
    await waitFor(() => {
      expect(generateOrderShipments).toHaveBeenCalledWith("order-1");
    });
  });

  it("requires explicit confirmation before sending a shipment cancellation", async () => {
    const shipment: AdminShipment = {
      _id: "shipment-1",
      order: "order-1",
      quote: "quote-1",
      shipmentKey: "shipment-key",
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
        city: "Test City",
        state: "Test State",
        postalCode: "100001",
        country: "India",
      },
      destination: {
        fullName: "Test Customer",
        phone: "5550100",
        addressLine1: "1 Test Road",
        city: "Test City",
        state: "Test State",
        country: "India",
        postalCode: "100001",
      },
      packages: [
        {
          packageNumber: 1,
          warehouseId: "warehouse-1",
          actualWeightKg: 1.2,
          volumetricWeightKg: 0.8,
          chargeableWeightKg: 1.2,
          lengthCm: 20,
          widthCm: 15,
          heightCm: 10,
        },
      ],
      paymentMode: "prepaid",
      quotedCourierCost: { amount: 65.98, currency: "INR" },
      actualCourierCost: { amount: null, currency: null },
      providerShipmentReference: "provider-ref",
      awb: "TEST-WAYBILL",
      idempotencyKey: "shipment-key",
      bookingState: "booked",
      attempts: [],
      selection: { mode: "automatic", reason: "Lowest cost", comparisons: [] },
      tracking: {
        status: "shipment_created",
        lastFetchedAt: null,
        events: [],
      },
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    vi.mocked(getOrderShipments).mockResolvedValue({
      data: [shipment],
    } as never);
    vi.mocked(getShipmentReadinessPreview).mockResolvedValue({
      data: readinessPreview,
    } as never);
    vi.mocked(getCourierCapabilities).mockResolvedValue({
      data: [courierCapabilities],
    } as never);
    vi.mocked(getShipmentTrackingHistory).mockResolvedValue({
      events: [],
      receipts: [],
    } as never);

    renderOperations();
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Reconcile external cancellation",
      })
    );
    await waitFor(() => {
      expect(reconcileShipment).toHaveBeenCalledWith(
        "order-1",
        "shipment-1"
      );
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Retrieve A4 label" })
    );
    await waitFor(() => {
      expect(refreshShipmentLabel).toHaveBeenCalledWith(
        "order-1",
        "shipment-1",
        "A4"
      );
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Cancel shipment" })
    );

    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(cancelShipment).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm cancellation" })
    );
    await waitFor(() => {
      expect(cancelShipment).toHaveBeenCalledWith(
        "order-1",
        "shipment-1"
      );
    });
  });
});
