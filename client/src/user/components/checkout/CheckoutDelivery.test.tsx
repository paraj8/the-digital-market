import {
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import CheckoutDelivery from "./CheckoutDelivery";

describe("CheckoutDelivery", () => {
  it("communicates not-checked, checking, verified, unavailable, failed, and expired states", () => {
    const { rerender } = render(
      <CheckoutDelivery
        serviceabilityStatus="not_checked"
        serviceabilityMessage="Select a delivery address."
      />
    );
    expect(screen.getByRole("status").textContent).toContain(
      "Select a delivery address."
    );

    rerender(
      <CheckoutDelivery
        serviceabilityStatus="checking"
        serviceabilityMessage="Checking delivery availability..."
      />
    );
    expect(screen.getByRole("status").textContent).toContain(
      "Checking delivery availability..."
    );

    rerender(
      <CheckoutDelivery
        serviceabilityStatus="verified"
        serviceabilityMessage="Delivery is available to this address."
      />
    );
    expect(screen.getByRole("status").textContent).toContain(
      "Delivery is available to this address."
    );

    rerender(
      <CheckoutDelivery
        serviceabilityStatus="unserviceable"
        serviceabilityMessage="Delivery is unavailable at this PIN code."
      />
    );
    expect(screen.getByRole("status").textContent).toContain(
      "Delivery is unavailable at this PIN code."
    );

    rerender(
      <CheckoutDelivery
        serviceabilityStatus="error"
        serviceabilityMessage="We couldn't verify delivery right now."
      />
    );
    expect(screen.getByRole("status").textContent).toContain(
      "We couldn't verify delivery right now."
    );

    rerender(
      <CheckoutDelivery
        serviceabilityStatus="expired"
        serviceabilityMessage="Delivery verification expired."
      />
    );
    expect(screen.getByRole("status").textContent).toContain(
      "Delivery verification expired."
    );
  });

  it("offers a retry only for failed or expired verification", () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <CheckoutDelivery
        serviceabilityStatus="error"
        serviceabilityMessage="Verification failed."
        onRetryServiceability={onRetry}
      />
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Check availability again",
      })
    );
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <CheckoutDelivery
        serviceabilityStatus="unserviceable"
        serviceabilityMessage="Delivery is unavailable."
        onRetryServiceability={onRetry}
      />
    );
    expect(
      screen.queryByRole("button", {
        name: "Check availability again",
      })
    ).toBeNull();
  });

  it("does not show quote estimates or a shipping quote requirement when quotes are disabled", () => {
    render(
      <CheckoutDelivery
        enabled={false}
        serviceabilityStatus="verified"
        serviceabilityMessage="Delivery is available."
      />
    );

    expect(screen.queryByText("Courier")).toBeNull();
    expect(screen.queryByText("Estimated delivery")).toBeNull();
    expect(
      screen.queryByText(/quote required/i)
    ).toBeNull();
  });
});
