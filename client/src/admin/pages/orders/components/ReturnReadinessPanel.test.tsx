import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

import type { AdminOrder, AdminShipment } from "../../../api/adminOrderApi";
import { getAdminReturnCasesForOrder } from "../../../api/adminReturnApi";
import ReturnReadinessPanel from "./ReturnReadinessPanel";

vi.mock("../../../api/adminReturnApi", () => ({
  createAdminReturnCase: vi.fn(),
  getAdminReturnCasesForOrder: vi.fn().mockResolvedValue({
    cases: [],
    inventoryRestorationEnabled: false,
    inventoryRestorationDisabledReason: "Disabled",
  }),
}));

afterEach(cleanup);

const renderPanel = (panel: ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(panel, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    ),
  });
};

const orderItems: AdminOrder["items"] = [
  {
    product: "product-polybags",
    variantId: "variant-clear",
    attributes: { Color: "Clear" },
    sku: "PB-CLEAR",
    title: "Polybags (pack of 100)",
    image: "",
    price: 250,
    quantity: 5,
    subtotal: 1250,
  },
];

const packageContent = {
  orderItemIndex: 0,
  productId: "product-polybags",
  variantId: "variant-clear",
  sku: "PB-CLEAR",
  quantity: 5,
};

const shipment: Pick<
  AdminShipment,
  "_id" | "providerId" | "warehouse" | "awb" | "bookingState" | "packages"
> = {
  _id: "shipment-1",
  providerId: "delhivery",
  warehouse: {
    warehouseId: "warehouse-origin",
    warehouseName: "Origin warehouse",
    warehouseCode: "WH-01",
    city: "Pune",
    state: "Maharashtra",
    postalCode: "411001",
    country: "India",
  },
  awb: "123456789",
  bookingState: "booked",
  packages: [
    {
      packageNumber: 1,
      warehouseId: "warehouse-origin",
      quantity: 5,
      actualWeightKg: 1,
      volumetricWeightKg: 1,
      chargeableWeightKg: 1,
      lengthCm: 10,
      widthCm: 10,
      heightCm: 10,
      contents: [packageContent],
    },
  ],
};

describe("ReturnReadinessPanel", () => {
  it("shows original sellable-unit snapshots and requires evidence before creating a case", async () => {
    renderPanel(
      <ReturnReadinessPanel
        orderId="order-1"
        orderItems={orderItems}
        shipments={[shipment]}
        isLoading={false}
        error={false}
      />
    );

    expect(await screen.findByRole("heading", { name: "Returns" })).toBeTruthy();
    expect(screen.getByText("Polybags (pack of 100)")).toBeTruthy();
    expect(screen.getByText(/5 sellable unit\(s\)/)).toBeTruthy();
    expect(screen.getByText(/physical courier handover or return eligibility/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create return case" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create return case" }).hasAttribute("disabled")).toBe(true);
  });

  it("does not show return forms for an unconfirmed shipment booking", async () => {
    renderPanel(
      <ReturnReadinessPanel
        orderId="order-unknown"
        orderItems={orderItems}
        shipments={[{ ...shipment, bookingState: "booking_unknown" }]}
        isLoading={false}
        error={false}
      />
    );

    expect(await screen.findByText("No active returns")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create return case" })).toBeNull();
    expect(screen.queryByLabelText(/Return quantity/)).toBeNull();
  });

  it("withholds quantity when saved package references do not match an order item", async () => {
    renderPanel(
      <ReturnReadinessPanel
        orderId="order-2"
        orderItems={orderItems}
        shipments={[
          {
            ...shipment,
            packages: [
              {
                ...shipment.packages[0],
                contents: [
                  {
                    ...packageContent,
                    productId: "different-product",
                  },
                ],
              },
            ],
          },
        ]}
        isLoading={false}
        error={false}
      />
    );

    expect(await screen.findByText(/quantity withheld from the readiness summary/)).toBeTruthy();
    expect(screen.queryByText(/5 sellable unit\(s\)/)).toBeNull();
  });

  it("opens the existing source-shipment return case from order details", async () => {
    vi.mocked(getAdminReturnCasesForOrder).mockResolvedValue({
      cases: [
        {
          _id: "return-1",
          order: "order-1",
          sourceShipment: "shipment-1",
          sourceAwb: "123456789",
          providerId: "delhivery",
          status: "completed",
          receivingWarehouse: "warehouse-receiving",
          receivingWarehouseSnapshot: {
            warehouseId: "warehouse-receiving",
            warehouseName: "Receiving warehouse",
            warehouseCode: "WH-02",
          },
          originalDispatchWarehouse: {
            warehouseId: "warehouse-origin",
            warehouseName: "Origin warehouse",
            warehouseCode: "WH-01",
          },
          lines: [],
          receiptClosedAt: "2026-03-01T00:00:00.000Z",
          receipts: [],
          inspections: [],
          forwardExpenseEvidence: null,
          rtoExpenseEvidence: [],
          refundReview: {
            outcome: "no_refund",
            reason: "Reviewed",
            refunds: [],
          },
          nonSellableDisposition: { status: "not_required", reason: "" },
          auditHistory: [],
          createdAt: "2026-03-01T00:00:00.000Z",
          updatedAt: "2026-03-01T00:00:00.000Z",
        },
      ],
      inventoryRestorationEnabled: false,
      inventoryRestorationDisabledReason: "Disabled",
    });

    renderPanel(
      <ReturnReadinessPanel
        orderId="order-1"
        orderItems={orderItems}
        shipments={[shipment]}
        isLoading={false}
        error={false}
      />
    );

    expect(await screen.findByText("Return case · completed")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Open Returns and RTO queue" })
    ).toBeTruthy();
  });
});
