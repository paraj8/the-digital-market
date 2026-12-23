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
  confirmShipmentRejection,
  getAdminRefundSummary,
  generateOrderShipments,
  getCourierCapabilities,
  getOrderShipments,
  getShipmentTrackingHistory,
  getShipmentReadinessPreview,
  reconcileShipment,
  refreshShipmentLabel,
  retryShipment,
  type AdminOrder,
  type AdminCourierCapabilities,
  type AdminShipment,
  type AdminShipmentReadinessPreview,
} from "../../../api/adminOrderApi";
import ShipmentOperations from "./ShipmentOperations";

vi.mock("../../../api/adminOrderApi", () => ({
  cancelShipment: vi.fn(),
  confirmShipmentRejection: vi.fn(),
  downloadShipmentLabelDocument: vi.fn(),
  getAdminRefundSummary: vi.fn(),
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

const makeUnknownShipment = (): AdminShipment => ({
  _id: "shipment-unknown-1",
  order: "order-1",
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
      quantity: 1,
      actualWeightKg: 0.149,
      volumetricWeightKg: 0.2304,
      chargeableWeightKg: 0.2304,
      lengthCm: 18,
      widthCm: 16,
      heightCm: 4,
    },
  ],
  paymentMode: "prepaid",
  quotedCourierCost: { amount: 39.07, currency: "INR" },
  providerShipmentReference: null,
  providerOrderReference: "provider-order-reference-1",
  awb: null,
  idempotencyKey: "shipment-key-1",
  bookingState: "booking_unknown",
  attempts: [
    {
      operation: "book",
      status: "unknown",
      requestedAt: "2026-03-14T11:24:00.000Z",
      finishedAt: "2026-03-14T11:24:05.000Z",
      errorCode: "SHIPPING_PROVIDER_REJECTION",
      safeMessage: "Delhivery rejected the upload.",
      retryable: false,
      providerDiagnostic: {
        httpStatus: 200,
        response: {
          success: false,
          upload_wbn: null,
          packages: [],
          error: true,
          package_count: 1,
          prepaid_count: 1,
        },
      },
    },
  ],
  selection: { mode: "automatic", reason: "Lowest cost", comparisons: [] },
  tracking: {
    status: "unknown",
    lastFetchedAt: null,
    events: [],
  },
  createdAt: "2026-03-14T11:24:00.000Z",
  updatedAt: "2026-03-14T11:24:05.000Z",
});

const makeBookedShipment = (
  trackingStatus: AdminShipment["tracking"]["status"] = "shipment_created"
): AdminShipment => {
  const shipment = makeUnknownShipment();
  shipment.bookingState = "booked";
  shipment.awb = "12345678901234";
  shipment.providerShipmentReference = "provider-shipment-1";
  shipment.tracking = {
    status: trackingStatus,
    lastFetchedAt: "2026-03-15T12:00:00.000Z",
    handedOverAt:
      trackingStatus === "picked_up" || trackingStatus === "in_transit"
        ? "2026-03-15T10:00:00.000Z"
        : null,
    events:
      trackingStatus === "in_transit"
        ? [
            {
              status: "picked_up",
              occurredAt: "2026-03-15T10:00:00.000Z",
              description: "Collected by courier",
            },
            {
              status: "in_transit",
              occurredAt: "2026-03-15T12:00:00.000Z",
              description: "Moving through the courier network",
            },
          ]
        : [],
  };
  return shipment;
};

const mockShipments = (shipments: AdminShipment[]) => {
  vi.mocked(getOrderShipments).mockResolvedValue({ data: shipments } as never);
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
};

const renderOperations = (
  verifiedExpensePaise: number | null = null,
  verifiedPackageCount = 0,
  providedQueryClient?: QueryClient
) => {
  vi.mocked(getAdminRefundSummary).mockResolvedValue({
    data: {
      shipmentExpenses: {
        verifiedForwardCourierCostPaise: verifiedExpensePaise,
        verifiedForwardCourierCostPackageCount: verifiedPackageCount,
      },
    },
  } as never);
  const queryClient =
    providedQueryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  return render(
    <QueryClientProvider client={queryClient}>
      <ShipmentOperations order={makeOrder()} />
    </QueryClientProvider>
  );
};

describe("ShipmentOperations", () => {
  it("keeps shipment creation unavailable until the existing shipment check completes", async () => {
    vi.mocked(getOrderShipments).mockReturnValue(new Promise(() => {}) as never);
    vi.mocked(getShipmentReadinessPreview).mockResolvedValue({
      data: readinessPreview,
    } as never);
    vi.mocked(getCourierCapabilities).mockResolvedValue({
      data: [courierCapabilities],
    } as never);

    renderOperations();

    expect(await screen.findByText("Loading shipment details...")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Create shipment" })
    ).toBeNull();
  });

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
    fireEvent.click(await screen.findByText(/Shipment readiness/));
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
    expect(await screen.findByText("Estimated courier cost")).toBeTruthy();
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
    expect(screen.getAllByText("₹65.98").length).toBeGreaterThan(0);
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
      await screen.findByText("More actions")
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Check for courier cancellation" })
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

    it("records verified rejection evidence only after both confirmations and refreshes readiness", async () => {
      const shipment = makeUnknownShipment();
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
      vi.mocked(confirmShipmentRejection).mockResolvedValue({
        success: true,
        data: shipment,
      } as never);

      renderOperations();
      fireEvent.click(
        await screen.findByRole("button", { name: "Record verified rejection" })
      );

      expect(screen.getByText("shipment-unknown-1")).toBeTruthy();
      expect(screen.getAllByText("provider-order-reference-1").length).toBeGreaterThan(1);
      expect(screen.getByText("2026-03-14T11:24:00.000Z")).toBeTruthy();

      const submit = screen.getByRole("button", {
        name: "Confirm and record rejection",
      }) as HTMLButtonElement;
      expect(submit.disabled).toBe(true);
      fireEvent.change(screen.getByLabelText("Delhivery failed-upload ID"), {
        target: { value: "UPL15318878819825959106" },
      });
      fireEvent.change(screen.getByLabelText("Failed upload count"), {
        target: { value: "1" },
      });
      fireEvent.change(screen.getByLabelText("Provider rejection reason"), {
        target: { value: "CLIENT_WAREHOUSE_NOT_FOUND" },
      });
      fireEvent.click(
        screen.getByLabelText(
          /I verified this report row belongs to the exact shipment ID/
        )
      );
      expect(submit.disabled).toBe(true);
      fireEvent.click(
        screen.getByLabelText(
          /I independently confirmed that Delhivery created no shipment/
        )
      );
      expect(submit.disabled).toBe(false);
      fireEvent.click(submit);

      await waitFor(() => {
        expect(confirmShipmentRejection).toHaveBeenCalledWith(
          "order-1",
          "shipment-unknown-1",
          {
            uploadId: "UPL15318878819825959106",
            providerOrderReference: "provider-order-reference-1",
            bookingAttemptRequestedAt: "2026-03-14T11:24:00.000Z",
            successCount: 0,
            failedCount: 1,
            providerFailureCode: "CLIENT_WAREHOUSE_NOT_FOUND",
            failedUploadReportVerified: true,
            noShipmentCreatedConfirmed: true,
          }
        );
      });
      await waitFor(() => {
        expect(getOrderShipments).toHaveBeenCalledTimes(2);
        expect(getShipmentReadinessPreview).toHaveBeenCalledTimes(2);
      });
    });

    it("keeps the booking unknown and shows pickup mapping review without enabling retry", async () => {
      const shipment = makeUnknownShipment();
      vi.mocked(getOrderShipments).mockResolvedValue({
        data: [shipment],
      } as never);
      vi.mocked(getShipmentReadinessPreview).mockResolvedValue({
        data: {
          ...readinessPreview,
          bookingEnabled: false,
          bookingBlockers: ["PICKUP_LOCATION_REVIEW_REQUIRED"],
          groups: [
            {
              ...readinessPreview.groups[0],
              warehouse: {
                ...readinessPreview.groups[0].warehouse,
                pickupLocationStatus: "review_required",
              },
            },
          ],
        },
      } as never);
      vi.mocked(getCourierCapabilities).mockResolvedValue({
        data: [courierCapabilities],
      } as never);
      vi.mocked(getShipmentTrackingHistory).mockResolvedValue({
        events: [],
        receipts: [],
      } as never);

      renderOperations();
      fireEvent.click(await screen.findByText(/Shipment readiness/));
      expect(
        await screen.findByText(
          /Delhivery rejected this pickup mapping\. An administrator must review/
        )
      ).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Create shipment" })).toBeNull();
      expect(screen.getByRole("button", { name: "Check booking status" })).toBeTruthy();
      expect(
        screen.getByRole("listitem", { name: "Shipment booked: pending" })
      ).toBeTruthy();
    });

  it("surfaces the AWB and concise package measurements for a booked shipment", async () => {
    const shipment = makeBookedShipment();
    shipment.actualCourierCost = { amount: 99, currency: "INR" };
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
    expect(await screen.findByText("12345678901234")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy AWB" })).toBeTruthy();

    fireEvent.click(screen.getByText(/Package contents and measurements/));
    expect(screen.getAllByText(/149 g actual/)).toHaveLength(2);
    expect(screen.getAllByText(/18 × 16 × 4 cm/).length).toBeGreaterThan(0);
    expect(screen.queryByText("Verified courier expense")).toBeNull();
    expect(screen.queryByText("₹99.00")).toBeNull();
  });

  it("requires administrator confirmation before retrying a definitively failed booking", async () => {
    const shipment = makeUnknownShipment();
    shipment.bookingState = "booking_failed";
    shipment.attempts[0].status = "failed";
    shipment.attempts[0].retryable = true;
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
    vi.mocked(retryShipment).mockResolvedValue({ data: shipment } as never);

    renderOperations();
    fireEvent.click(
      await screen.findByRole("button", { name: "Retry confirmed failure" })
    );

    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(retryShipment).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm shipment retry" })
    );
    await waitFor(() => {
      expect(retryShipment).toHaveBeenCalledWith(
        "order-1",
        "shipment-unknown-1"
      );
    });
  });

  it("shows picked-up and in-transit progress only from recorded tracking evidence", async () => {
    mockShipments([makeBookedShipment("in_transit")]);

    renderOperations();

    expect(
      await screen.findByRole("listitem", { name: "Picked up: completed" })
    ).toBeTruthy();
    expect(
      screen.getByRole("listitem", { name: "In transit: current" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Refresh tracking" })
    ).toBeTruthy();
  });

  it("shows delivery as recorded without inferring earlier tracking milestones", async () => {
    mockShipments([makeBookedShipment("delivered")]);

    renderOperations();

    expect(
      await screen.findByRole("listitem", { name: "Delivered: current" })
    ).toBeTruthy();
    expect(
      screen.getByRole("listitem", { name: "Picked up: pending" })
    ).toBeTruthy();
    expect(screen.getByText(/View tracking history · 0 events/)).toBeTruthy();
  });

  it("keeps cancellation uncertainty distinct and preserves booked evidence", async () => {
    const shipment = makeBookedShipment();
    shipment.bookingState = "cancellation_unknown";
    mockShipments([shipment]);

    renderOperations();

    expect(await screen.findByText("Cancellation needs confirmation")).toBeTruthy();
    expect(
      screen.getByRole("listitem", { name: "Shipment booked: completed" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Check cancellation status" })
    ).toBeTruthy();
    expect(screen.queryByText("Shipment confirmation required")).toBeNull();
  });

  it("shows a separate terminal state for a cancelled shipment", async () => {
    const shipment = makeBookedShipment();
    shipment.bookingState = "cancelled";
    shipment.attempts = [
      ...shipment.attempts,
      {
        ...shipment.attempts[0]!,
        operation: "reconcile",
        result: "cancellation_confirmed",
        status: "succeeded",
        requestedAt: "2026-03-16T10:00:00.000Z",
        finishedAt: "2026-03-16T10:01:00.000Z",
        errorCode: null,
        safeMessage: null,
      },
    ];
    mockShipments([shipment]);

    renderOperations();

    expect(
      (await screen.findAllByText("Shipment cancelled")).length
    ).toBe(2);
    expect(screen.getByText("Cancellation confirmed")).toBeTruthy();
    expect(
      screen.getByText(/Shipment cancellation does not refund the customer/)
    ).toBeTruthy();
    expect(screen.getByText(/1 package · 1 item/)).toBeTruthy();
    expect(
      screen.getByRole("list", { name: "Shipment cancellation timeline" })
    ).toBeTruthy();
    expect(
      document.querySelector(
        'time[datetime="2026-03-16T10:01:00.000Z"]'
      )
    ).toBeTruthy();
    expect(
      screen.getByRole("listitem", { name: "Shipment booked: completed" })
    ).toBeTruthy();
    expect(
      screen.queryByRole("listitem", { name: "Delivered: pending" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Refresh tracking" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Retrieve .* label/ })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Cancel shipment" })
    ).toBeNull();
  });

  it("refreshes order and shipment queries after cancellation reconciliation", async () => {
    const shipment = makeBookedShipment();
    shipment.bookingState = "cancellation_unknown";
    mockShipments([shipment]);
    vi.mocked(reconcileShipment).mockResolvedValue({ data: shipment } as never);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateQueries = vi.spyOn(queryClient, "invalidateQueries");

    renderOperations(null, 0, queryClient);
    fireEvent.click(
      await screen.findByRole("button", { name: "Check cancellation status" })
    );

    await waitFor(() => {
      expect(reconcileShipment).toHaveBeenCalledWith("order-1", shipment._id);
      expect(invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["admin-order-shipments", "order-1"],
      });
      expect(invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["admin-order", "order-1"],
      });
      expect(invalidateQueries).toHaveBeenCalledWith({
        queryKey: ["admin-orders"],
      });
    });
  });

  it("summarizes multiple warehouses and shows only verified courier expense", async () => {
    const first = makeBookedShipment();
    const second = makeBookedShipment();
    second._id = "shipment-two";
    second.warehouse = {
      ...second.warehouse,
      warehouseName: "South warehouse",
      warehouseCode: "WH-2",
    };
    second.quotedCourierCost = { amount: 50, currency: "INR" };
    second.packages = [
      ...second.packages,
      { ...second.packages[0], packageNumber: 2 },
    ];
    mockShipments([first, second]);

    renderOperations(7500, 3);

    expect(await screen.findByText(/South warehouse/)).toBeTruthy();
    expect(
      screen.getByText("Packages").nextElementSibling?.textContent
    ).toBe("3");
    expect(screen.getByText("₹89.07")).toBeTruthy();
    expect(screen.getByText("Verified courier expense")).toBeTruthy();
    expect(screen.getByText("₹75.00")).toBeTruthy();
  });
});
