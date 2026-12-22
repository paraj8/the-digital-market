import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import CheckoutDelivery from "./CheckoutDelivery";
import type { ShippingQuoteResponse } from "../../features/checkout/types/shipping";

const makeQuote = (
  overrides: Partial<ShippingQuoteResponse> = {}
): ShippingQuoteResponse => ({
  _id: "quote-1",
  destination: {
    fullName: "Customer",
    phone: "9000000000",
    addressLine1: "1 Market Road",
    addressLine2: "",
    landmark: "",
    city: "Kolkata",
    state: "West Bengal",
    country: "India",
    postalCode: "700012",
    addressType: "home",
  },
  allocationPreview: [],
  packagePlan: {
    packingMethod: "test",
    packingNote: "",
    packages: [],
  },
  providerOptions: [
    {
      providerId: "mock-provider",
      serviceable: true,
      estimatedCost: 125.25,
      currency: "INR",
      estimatedDeliveryDays: 2,
      historicalPerformance: null,
      selected: true,
      score: 1,
      reason: null,
    },
  ],
  selectedCourier: "mock-provider",
  selectionReason: "Selected for test.",
  shippingMethod: "charge",
  customerShippingCharge: 125.25,
  pricingPolicy: {
    policy: "courier_estimate_pass_through",
    version: 1,
    markupPaise: 0,
    carrierTaxTreatment: "unknown",
  },
  quotedCourierCost: {
    amount: 125.25,
    currency: "INR",
  },
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  inputFingerprint: "a".repeat(64),
  quoteOnly: true,
  reservationCreated: false,
  ...overrides,
});

afterEach(cleanup);

describe("CheckoutDelivery", () => {
  it("shows customer shipping charge, method, and transit time", () => {
    render(
      <CheckoutDelivery
        enabled
        showServiceability={false}
        quote={makeQuote()}
      />
    );

    expect(screen.getByText("Shipping method")).toBeTruthy();
    expect(screen.getByText("Courier-rate pass-through")).toBeTruthy();
    expect(screen.getByText("Estimated delivery")).toBeTruthy();
    expect(screen.getByText("2 business days")).toBeTruthy();
    expect(screen.getByText("₹125.25")).toBeTruthy();
  });

  it("distinguishes configured free shipping without showing a courier cost", () => {
    render(
      <CheckoutDelivery
        enabled
        showServiceability={false}
        quote={makeQuote({
          providerOptions: [],
          selectedCourier: null,
          shippingMethod: "free",
          customerShippingCharge: 0,
          pricingPolicy: {
            policy: "configured_free",
            version: 1,
            markupPaise: 0,
            carrierTaxTreatment: "unknown",
          },
          quotedCourierCost: {
            amount: null,
            currency: null,
          },
        })}
      />
    );

    expect(
      screen.getByText("Not rated for configured free shipping")
    ).toBeTruthy();
    expect(screen.queryByText("Courier estimate")).toBeNull();
    expect(
      screen.getByText("Free (configured for this product)")
    ).toBeTruthy();
  });

  it("communicates quote loading, provider errors, and a retry action", () => {
    const retryQuote = vi.fn();
    render(
      <CheckoutDelivery
        enabled
        showServiceability={false}
        loading
        error="Shipping rate is currently unavailable."
        onRetryQuote={retryQuote}
      />
    );

    expect(
      screen.getByText("Calculating delivery options...")
    ).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Shipping rate is currently unavailable."
    );
    screen.getByRole("button", { name: "Retry shipping quote" }).click();
    expect(retryQuote).toHaveBeenCalledOnce();
    expect(screen.queryByText("Free")).toBeNull();
  });

  it("explains legacy checkout shipping without calling it free", () => {
    render(
      <CheckoutDelivery
        enabled={false}
        showServiceability
        serviceabilityStatus="verified"
        serviceabilityMessage="Delivery is available to this address."
      />
    );

    expect(
      screen.getByText(
        "No separate shipping charge under current checkout pricing."
      )
    ).toBeTruthy();
    expect(screen.queryByText("Free")).toBeNull();
  });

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
