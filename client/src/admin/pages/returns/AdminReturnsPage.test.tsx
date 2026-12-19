import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import AdminReturnsPage from "./AdminReturnsPage";

vi.mock("../../api/adminReturnApi", () => ({
  getAdminReturnCases: vi.fn().mockResolvedValue({
    success: true,
    data: {
      cases: [
        {
          _id: "return-1",
          order: "order-1",
          sourceShipment: "shipment-1",
          sourceAwb: "AWB-001",
          providerId: "delhivery",
          status: "return_in_transit",
          receivingWarehouse: null,
          receivingWarehouseSnapshot: null,
          originalDispatchWarehouse: {
            warehouseId: "warehouse-1",
            warehouseName: "Origin warehouse",
            warehouseCode: "WH-01",
          },
          lines: [
            {
              sourcePackageNumber: 1,
              sourceOrderItemIndex: 0,
              product: "product-1",
              variantId: null,
              productTitle: "Poly bags pack",
              productSku: "PB-01",
              variantSku: "",
              shippedQuantity: 5,
              authorizedReturnQuantity: 2,
              receivedQuantity: 0,
              sellableQuantity: 0,
              damagedQuantity: 0,
              missingQuantity: 0,
              mismatchedQuantity: 0,
              inventoryAdjustment: null,
            },
          ],
          receiptClosedAt: null,
          receipts: [],
          inspections: [],
          forwardExpenseEvidence: null,
          rtoExpenseEvidence: [],
          refundReview: { outcome: "not_reviewed", reason: "", refunds: [] },
          nonSellableDisposition: { status: "pending", reason: "" },
          auditHistory: [],
          createdAt: "2026-06-01T10:00:00.000Z",
          updatedAt: "2026-06-01T10:00:00.000Z",
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      counts: {
        returnInTransit: 1,
        awaitingReceipt: 1,
        awaitingInspection: 0,
        inventoryAdjustmentPending: 0,
        refundReview: 0,
        completed: 0,
        byStatus: {
          rto_initiated: 0,
          return_in_transit: 1,
          received: 0,
          inspection_pending: 0,
          inspection_completed: 0,
          inventory_adjustment_pending: 0,
          refund_review: 0,
          completed: 0,
          reconciliation_required: 0,
        },
      },
      inventoryRestorationEnabled: false,
      inventoryRestorationDisabledReason: "Return inventory restoration is disabled.",
    },
  }),
  createReturnRequestKey: () => "request-key",
  authorizeAdminReturnQuantities: vi.fn(),
  transitionAdminReturnCase: vi.fn(),
  recordAdminReturnReceipt: vi.fn(),
  recordAdminReturnInspection: vi.fn(),
  recordAdminReturnExpense: vi.fn(),
  recordAdminReturnDisposition: vi.fn(),
  restoreAdminReturnInventory: vi.fn(),
  resolveAdminReturnRefundReview: vi.fn(),
  completeAdminReturnCase: vi.fn(),
}));

vi.mock("../../hooks/useAdminWarehouses", () => ({
  useAllAdminWarehouses: () => ({
    data: [],
    isLoading: false,
    error: null,
  }),
  useAllActiveAdminWarehouses: () => ({
    data: [],
    isLoading: false,
    error: null,
  }),
}));

afterEach(cleanup);

const renderPage = (page: ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(page, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    ),
  });
};

describe("AdminReturnsPage", () => {
  it("shows operational counts and responsive desktop/mobile case presentations", async () => {
    const { container } = renderPage(<AdminReturnsPage />);

    expect(await screen.findByText("Returns and RTO")).toBeTruthy();
    expect(screen.getAllByText("Return in transit").length).toBeGreaterThan(1);
    expect(await screen.findByText("AWB-001")).toBeTruthy();
    expect(screen.getByText("AWB AWB-001")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Open case" })).toHaveLength(2);
    expect(container.querySelector(".hidden.md\\:block")).toBeTruthy();
    expect(container.querySelector(".md\\:hidden")).toBeTruthy();
  });

  it("shows the evidenced additional-quantity workflow and disabled inventory reason", async () => {
    renderPage(<AdminReturnsPage />);

    const openButtons = await screen.findAllByRole("button", {
      name: "Open case",
    });
    fireEvent.click(openButtons[0]);

    expect(await screen.findByText("Authorize additional quantities")).toBeTruthy();
    expect(
      screen.getByText(/Return inventory restoration is disabled/)
    ).toBeTruthy();
    expect(
      screen.getByLabelText(
        "Additional authorized quantity for package 1 Poly bags pack"
      )
    ).toBeTruthy();
  });
});
