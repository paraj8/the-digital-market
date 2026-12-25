import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PaymentStatusCard from "./PaymentStatusCard";

afterEach(cleanup);

describe("PaymentStatusCard", () => {
  it("renders one paid heading and the customer order reference", () => {
    render(
      <PaymentStatusCard
        orderId="6b2eb36eb500cbf100e5cb77"
        status="paid"
        payment={{
          order_id: "razorpay-provider-order",
          order_amount: 3273.55,
          payment_method: "Razorpay",
        }}
        onBackToOrders={vi.fn()}
        onContinue={vi.fn()}
      />
    );

    expect(screen.getAllByText("Payment Successful")).toHaveLength(1);
    expect(screen.getByText("#00E5CB77")).toBeTruthy();
    expect(screen.getByText("₹3,273.55")).toBeTruthy();
    expect(screen.getByRole("button", { name: "View Order" })).toBeTruthy();
  });

  it("keeps pending and failed states distinct", () => {
    const { rerender } = render(
      <PaymentStatusCard
        orderId="6b2eb36eb500cbf100e5cb77"
        status="pending"
        payment={null}
      />
    );
    expect(screen.getByText("Processing Payment")).toBeTruthy();

    rerender(
      <PaymentStatusCard
        orderId="6b2eb36eb500cbf100e5cb77"
        status="failed"
        payment={null}
      />
    );
    expect(screen.getByText("Payment Failed")).toBeTruthy();
  });
});
