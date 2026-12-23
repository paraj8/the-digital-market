import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getAdminRefundSummary,
  reconcileAdminRefund,
  submitAdminRefund,
} from "../../../api/adminOrderApi";
import type { AdminRefundSummary } from "../../../api/adminOrderApi";
import RefundManagement from "./RefundManagement";

vi.mock("../../../api/adminOrderApi", () => ({
  getAdminRefundSummary: vi.fn(),
  reconcileAdminRefund: vi.fn(),
  submitAdminRefund: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const makeSummary = (
  overrides: Partial<AdminRefundSummary> = {}
): AdminRefundSummary => ({
  eligible: true,
  blockers: [],
  refundExecutionEnabled: true,
  refundExecutionDisabledReason: null,
  paymentStatus: "paid",
  orderStatus: "cancelled",
  status: "not_refunded",
  capturedAmountPaise: 10000,
  processedRefundsPaise: 0,
  reservedRefundsPaise: 0,
  remainingRefundableBalancePaise: 10000,
  providerPaymentStatus: "captured",
  providerAmountRefundedPaise: 0,
  canSubmitRefund: true,
  refunds: [],
  originalCustomerShippingCharge: 0,
  shipmentExpenses: {
    verifiedForwardCourierCostPaise: 0,
    verifiedForwardCourierCostPackageCount: 0,
    incompleteForwardCostCount: 0,
    rtoCourierCostPaise: null,
    rtoReceiptRecorded: false,
    returnInspectionRecorded: false,
    shipmentCount: 0,
  },
  ...overrides,
});

describe("RefundManagement", () => {
  it("requires explicit confirmation and submits the administrator-entered paise amount", async () => {
    vi.mocked(getAdminRefundSummary).mockResolvedValue({
      success: true,
      data: makeSummary(),
    });
    vi.mocked(submitAdminRefund).mockResolvedValue({
      success: true,
      data: {
        refund: {
          id: "refund-1",
          amountPaise: 5000,
          status: "pending",
          reason: "Customer-approved partial refund",
          createdAt: "2026-03-01T00:00:00.000Z",
          providerRefundId: "rfnd-1",
          reconciliationHistory: [],
        },
        message: "Refund request submitted to Razorpay.",
      },
    });

    render(<RefundManagement orderId="order-1" />);
    await screen.findByText("not refunded");
    fireEvent.click(
      screen.getByText("Prepare administrator-approved refund")
    );
    fireEvent.change(screen.getByLabelText("Final refund amount in rupees"), {
      target: { value: "50.00" },
    });
    fireEvent.change(screen.getByLabelText("Refund reason"), {
      target: { value: "Customer-approved partial refund" },
    });
    fireEvent.change(
      screen.getByLabelText("Explanation for difference from suggested amount"),
      { target: { value: "Approved under the reviewed policy." } }
    );
    fireEvent.click(screen.getByRole("button", { name: "Review and submit refund" }));

    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(screen.getByText("Previously processed refunds")).toBeTruthy();
    expect(screen.getByText("Projected amount retained")).toBeTruthy();
    expect(submitAdminRefund).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Approve and submit refund" }));
    await waitFor(() => {
      expect(submitAdminRefund).toHaveBeenCalledWith(
        "order-1",
        expect.objectContaining({
          finalAmountPaise: 5000,
          forwardDeliveryDeductionPaise: 0,
          rtoDeductionPaise: 0,
          otherDeductionPaise: 0,
          overrideExplanation: "Approved under the reviewed policy.",
        })
      );
    });
  });

  it("shows deductions and requires an explanation when any deduction is entered", async () => {
    vi.mocked(getAdminRefundSummary).mockResolvedValue({
      success: true,
      data: makeSummary({
        capturedAmountPaise: 25000,
        remainingRefundableBalancePaise: 25000,
      }),
    });
    render(<RefundManagement orderId="order-2" />);
    await screen.findByText("not refunded");
    fireEvent.click(
      screen.getByText("Prepare administrator-approved refund")
    );

    fireEvent.change(
      screen.getByLabelText("Forward delivery deduction in rupees"),
      { target: { value: "1.25" } }
    );
    expect(screen.getByText("Deduction explanation")).toBeTruthy();
    expect(screen.getByText("Suggested refund:")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Review and submit refund" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);

    fireEvent.change(screen.getByLabelText("Deduction explanation"), {
      target: { value: "Supported by the verified courier receipt." },
    });
    fireEvent.change(screen.getByLabelText("Refund reason"), {
      target: { value: "Refund after policy review" },
    });
    expect(
      (screen.getByRole("button", { name: "Review and submit refund" }) as HTMLButtonElement)
        .disabled
    ).toBe(false);
  });

  it("supports reconciliation and keeps refund controls in a horizontally scrollable mobile layout", async () => {
    vi.mocked(getAdminRefundSummary).mockResolvedValue({
      success: true,
      data: makeSummary({
        status: "refund_pending",
        reservedRefundsPaise: 2000,
        remainingRefundableBalancePaise: 8000,
        refunds: [
          {
            id: "refund-pending",
            amountPaise: 2000,
            status: "pending",
            reason: "Reviewed",
            createdAt: "2026-03-01T00:00:00.000Z",
            providerRefundId: "rfnd-pending",
            reconciliationHistory: [],
          },
        ],
      }),
    });
    vi.mocked(reconcileAdminRefund).mockResolvedValue({
      success: true,
      data: {
        refund: {
          id: "refund-pending",
          amountPaise: 2000,
          status: "pending",
          reason: "Reviewed",
          createdAt: "2026-03-01T00:00:00.000Z",
          providerRefundId: "rfnd-pending",
          reconciliationHistory: [],
        },
        reconciled: false,
      },
    });
    const { container } = render(<RefundManagement orderId="order-3" />);
    await screen.findByRole("button", { name: "Reconcile" });
    expect(container.querySelector(".overflow-x-auto")).toBeTruthy();
    expect(container.innerHTML).toContain("sm:grid-cols-2");

    fireEvent.click(screen.getByRole("button", { name: "Reconcile" }));
    await waitFor(() => {
      expect(reconcileAdminRefund).toHaveBeenCalledWith(
        "order-3",
        "refund-pending"
      );
    });
  });

  it("disables refund initiation when the backend feature flag is off but leaves reconciliation available", async () => {
    vi.mocked(getAdminRefundSummary).mockResolvedValue({
      success: true,
      data: makeSummary({
        refundExecutionEnabled: false,
        refundExecutionDisabledReason:
          "Refund execution is disabled because RAZORPAY_REFUND_ENABLED is not set to true. Admin confirmation cannot bypass this safeguard.",
        blockers: [
          "Refund execution is disabled because RAZORPAY_REFUND_ENABLED is not set to true. Admin confirmation cannot bypass this safeguard.",
        ],
        status: "refund_pending",
        reservedRefundsPaise: 2000,
        remainingRefundableBalancePaise: 8000,
        canSubmitRefund: false,
        refunds: [
          {
            id: "refund-pending",
            amountPaise: 2000,
            status: "pending",
            reason: "Reviewed",
            createdAt: "2026-03-01T00:00:00.000Z",
            providerRefundId: "rfnd-pending",
            reconciliationHistory: [],
          },
        ],
      }),
    });
    vi.mocked(reconcileAdminRefund).mockResolvedValue({
      success: true,
      data: {
        refund: {
          id: "refund-pending",
          amountPaise: 2000,
          status: "pending",
          reason: "Reviewed",
          createdAt: "2026-03-01T00:00:00.000Z",
          providerRefundId: "rfnd-pending",
          reconciliationHistory: [],
        },
        reconciled: false,
      },
    });

    render(<RefundManagement orderId="order-disabled" />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "RAZORPAY_REFUND_ENABLED is not set to true"
    );
    expect(
      screen.queryByRole("button", { name: "Review and submit refund" })
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reconcile" }));
    await waitFor(() => {
      expect(reconcileAdminRefund).toHaveBeenCalledWith(
        "order-disabled",
        "refund-pending"
      );
    });
    expect(submitAdminRefund).not.toHaveBeenCalled();
  });
});
