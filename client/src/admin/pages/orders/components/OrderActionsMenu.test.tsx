import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AdminOrder } from "../../../api/adminOrderApi";
import OrderActionsMenu from "./OrderActionsMenu";

afterEach(cleanup);

const makeOrder = (
  overrides: Partial<AdminOrder> = {}
): AdminOrder =>
  ({
    _id: "order-12345678",
    orderStatus: "pending",
    paymentStatus: "pending",
    paymentCaptureStatus: "unknown",
    inventoryStatus: "not_deducted",
    fulfilmentStatus: "reserved",
    actionEligibility: {
      confirmOrder: {
        available: false,
        reason: "Payment is not marked as paid.",
      },
      cancelOrder: { available: true, reason: null },
      refundReview: {
        eligible: false,
        reason: "A captured payment is required before refund eligibility can be reviewed.",
      },
    },
    ...overrides,
  }) as AdminOrder;

describe("OrderActionsMenu", () => {
  it("explains why an unpaid order cannot be confirmed", () => {
    render(
      <OrderActionsMenu
        order={makeOrder()}
        updating={false}
        onUpdateStatus={vi.fn()}
        onView={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText("Actions"));
    expect(
      (screen.getByRole("button", { name: "Confirm order" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(screen.queryByText("Payment is not marked as paid.")).not.toBeNull();
  });

  it("requires confirmation and reports backend cancellation errors", async () => {
    const onUpdateStatus = vi
      .fn()
      .mockRejectedValue(new Error("Order changed; refresh and try again."));
    render(
      <OrderActionsMenu
        order={makeOrder()}
        updating={false}
        onUpdateStatus={onUpdateStatus}
        onView={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText("Actions"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(onUpdateStatus).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "Confirm cancellation" })
    );
    await waitFor(() => {
      expect(onUpdateStatus).toHaveBeenCalledWith(
        "order-12345678",
        "cancelled"
      );
      expect(
        screen.getByText("Order changed; refresh and try again.")
      ).toBeTruthy();
    });
  });

  it("does not offer reopening for a cancelled order", () => {
    render(
      <OrderActionsMenu
        order={makeOrder({
          orderStatus: "cancelled",
          actionEligibility: {
            confirmOrder: {
              available: false,
              reason: "Only pending orders can be confirmed.",
            },
            cancelOrder: {
              available: false,
              reason: "Cancelled orders cannot be reopened.",
            },
            refundReview: {
              eligible: false,
              reason: "The order is marked refunded, but refund amount and provider state are not stored.",
            },
          },
        })}
        updating={false}
        onUpdateStatus={vi.fn()}
        onView={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText("Actions"));
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
    expect(screen.getByText("This order cannot be reopened.")).toBeTruthy();
  });
});
