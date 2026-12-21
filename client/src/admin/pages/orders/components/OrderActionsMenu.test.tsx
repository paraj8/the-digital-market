import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AdminOrder } from "../../../api/adminOrderApi";
import OrdersTable from "./OrdersTable";
import OrderActionsMenu from "./OrderActionsMenu";

afterEach(cleanup);

const makeOrder = (
  overrides: Partial<AdminOrder> = {}
): AdminOrder =>
  ({
    _id: "order-12345678",
    createdAt: "2025-01-01T00:00:00.000Z",
    totalAmount: 0,
    user: null,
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

const renderMenu = (props: ComponentProps<typeof OrderActionsMenu>) =>
  render(
    <MemoryRouter>
      <OrderActionsMenu {...props} />
    </MemoryRouter>
  );

describe("OrderActionsMenu", () => {
  it("explains why an unpaid order cannot be confirmed", () => {
    renderMenu({
      order: makeOrder(),
      updating: false,
      onUpdateStatus: vi.fn(),
      onView: vi.fn(),
    });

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
    renderMenu({
      order: makeOrder(),
      updating: false,
      onUpdateStatus,
      onView: vi.fn(),
    });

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
    renderMenu({
      order: makeOrder({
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
      }),
      updating: false,
      onUpdateStatus: vi.fn(),
      onView: vi.fn(),
    });

    fireEvent.click(screen.getByText("Actions"));
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
    expect(screen.getByText("This order cannot be reopened.")).toBeTruthy();
  });

  it("closes the previously opened order-row menu when another opens", () => {
    render(
      <MemoryRouter>
        <OrdersTable
          orders={[
            makeOrder(),
            makeOrder({ _id: "order-87654321" }),
          ]}
          updating={false}
          onUpdateStatus={vi.fn()}
          onView={vi.fn()}
        />
      </MemoryRouter>
    );

    const [first, second] = screen.getAllByRole("button", {
      name: /^Actions for order/,
    });

    fireEvent.click(first);
    expect(first.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(second);
    expect(first.getAttribute("aria-expanded")).toBe("false");
    expect(second.getAttribute("aria-expanded")).toBe("true");
  });

  it("closes the menu after a successful action or viewing order details", async () => {
    const onUpdateStatus = vi.fn().mockResolvedValue(undefined);
    const onView = vi.fn();
    renderMenu({
      order: makeOrder({
        actionEligibility: {
          confirmOrder: { available: true, reason: null },
          cancelOrder: { available: true, reason: null },
          refundReview: { eligible: false, reason: "Not eligible." },
        },
      }),
      updating: false,
      onUpdateStatus,
      onView,
    });

    fireEvent.click(screen.getByRole("button", { name: /^Actions for order/ }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm order" }));
    await waitFor(() => {
      expect(onUpdateStatus).toHaveBeenCalledWith(
        "order-12345678",
        "confirmed"
      );
      expect(screen.queryByText("View order details")).toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Actions for order/ }));
    fireEvent.click(screen.getByRole("button", { name: "View order details" }));
    expect(onView).toHaveBeenCalledWith("order-12345678");
    expect(screen.queryByText("View order details")).toBeNull();
  });
});
