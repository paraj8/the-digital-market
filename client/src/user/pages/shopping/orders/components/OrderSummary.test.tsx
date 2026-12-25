import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import OrderSummary from "./OrderSummary";

afterEach(cleanup);

describe("OrderSummary", () => {
  it("renders saved historical totals without recalculation", () => {
    render(
      <OrderSummary
        order={{
          subtotal: 3199,
          discount: 0,
          additionalDiscount: 0,
          shippingCharge: 74.55,
          tax: 0,
          totalAmount: 3273.55,
        } as never}
      />
    );

    expect(screen.getByText("₹3,199.00")).toBeTruthy();
    expect(screen.getByText("₹74.55")).toBeTruthy();
    expect(screen.getByText("₹3,273.55")).toBeTruthy();
  });
});
