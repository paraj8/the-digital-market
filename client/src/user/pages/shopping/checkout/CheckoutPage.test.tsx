import type { ComponentType } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(
    (path: string, options: { state: Record<string, unknown> }) => ({
      path,
      options,
    })
  ),
  requestQuote: vi.fn(),
  verifyServiceability: vi.fn(),
  serviceabilityStatus: "verified" as
    | "verified"
    | "error"
    | "unserviceable",
  items: [
    {
      productId: "product-1",
      categoryId: "category-1",
      title: "Physical item",
      slug: "physical-item",
      image: "/item.png",
      price: 100,
      salePrice: 100,
      quantity: 1,
      shippingRequired: true,
    },
  ],
  requiredFlags: [] as boolean[],
  shippingConfig: {
    enabled: false,
    available: true,
    isError: false,
    isPending: false,
    refetch: vi.fn(),
  },
}));

vi.mock("react-router-dom", () => ({
  useLocation: () => ({ state: { mode: "cart" } }),
  useNavigate: () => mocks.navigate,
}));

vi.mock("../../../components/checkout/CheckoutHeader", () => ({
  default: () => null,
}));
vi.mock("../../../components/checkout/items/CheckoutItems", () => ({
  default: () => null,
}));
vi.mock("../../../components/checkout/CheckoutAddress", () => ({
  default: () => null,
}));
vi.mock("../../../components/checkout/CheckoutDelivery", () => ({
  default: ({
    configurationUnavailable,
    configurationLoading,
    onRetryConfiguration,
  }: {
    configurationUnavailable?: boolean;
    configurationLoading?: boolean;
    onRetryConfiguration?: () => void;
  }) => (
    <>
      {configurationLoading && (
        <p role="status">Loading shipping checkout settings...</p>
      )}
      {configurationUnavailable && (
        <div role="alert">
          Checkout is paused
          <button type="button" onClick={onRetryConfiguration}>
            Retry shipping settings
          </button>
        </div>
      )}
    </>
  ),
}));
vi.mock("../../../components/checkout/CheckoutPayment", () => ({
  default: () => null,
}));
vi.mock("../../../components/checkout/CheckoutSummary", () => ({
  default: ({
    disabled,
    loading,
    onPlaceOrder,
    showShipping,
    shippingLabel,
  }: {
    disabled?: boolean;
    loading?: boolean;
    onPlaceOrder?: () => void;
    showShipping?: boolean;
    shippingLabel?: string;
  }) => (
    <>
      <span data-testid="shipping-label">{shippingLabel}</span>
      <button
        type="button"
        disabled={disabled || loading}
        data-show-shipping={String(showShipping)}
        onClick={onPlaceOrder}
      >
        Continue
      </button>
    </>
  ),
}));

vi.mock("../../../features/checkout/hooks/useCheckout", () => ({
  useCheckout: () => ({
    items: mocks.items,
    addresses: [
      {
        _id: "address-1",
        fullName: "Customer",
        phone: "9000000000",
        addressLine1: "1 Market Road",
        city: "Kolkata",
        state: "West Bengal",
        postalCode: "700012",
        country: "India",
      },
    ],
    selectedAddress: {
      _id: "address-1",
      fullName: "Customer",
      phone: "9000000000",
      addressLine1: "1 Market Road",
      city: "Kolkata",
      state: "West Bengal",
      postalCode: "700012",
      country: "India",
    },
    selectedAddressId: "address-1",
    setSelectedAddressId: vi.fn(),
    summary: {
      subtotal: 100,
      shipping: 0,
      discount: 0,
      tax: 0,
      total: 100,
    },
    paymentMethod: "Razorpay",
    setPaymentMethod: vi.fn(),
  }),
}));

vi.mock("../../../features/checkout/hooks/useShippingQuote", () => ({
  useShippingQuote: () => ({
    mutateAsync: mocks.requestQuote,
    isPending: false,
  }),
}));

vi.mock(
  "../../../features/checkout/hooks/useShippingCheckoutStatus",
  () => ({
    useShippingCheckoutStatus: () => mocks.shippingConfig,
  })
);

vi.mock("../../../features/checkout/hooks/useShippingQuoteExpiry", () => ({
  useShippingQuoteExpiry: () => false,
}));

vi.mock(
  "../../../features/checkout/hooks/useCheckoutServiceability",
  () => ({
    useCheckoutServiceability: (
      _request: unknown,
      inputKey: string | null,
      required: boolean
    ) => {
      mocks.requiredFlags.push(required);
      const verified = mocks.serviceabilityStatus === "verified";
      return {
        state: {
          inputKey,
          status: mocks.serviceabilityStatus,
          response: verified
            ? {
                shippingRequired: true,
                serviceable: true,
                serviceabilityEvidenceId: "evidence-1",
                serviceabilityEvidenceExpiresAt: new Date(
                  Date.now() + 60_000
                ).toISOString(),
                providers: [],
                allocationPreview: [],
                packagePlan: {
                  packingMethod: "test",
                  packingNote: "",
                  packages: [],
                },
                reservationCreated: false,
              }
            : null,
          message: verified
            ? "Delivery is available to this address."
            : "We couldn't verify delivery right now.",
        },
        isChecking: false,
        isValid: !required || verified,
        verify: mocks.verifyServiceability,
      };
    },
  })
);

let CheckoutPage: ComponentType;

describe("CheckoutPage serviceability gates", () => {
  beforeEach(async () => {
    vi.resetModules();
    mocks.navigate.mockReset();
    mocks.requestQuote.mockReset();
    mocks.verifyServiceability.mockReset();
    mocks.serviceabilityStatus = "verified";
    mocks.items = [
      {
        productId: "product-1",
        categoryId: "category-1",
        title: "Physical item",
        slug: "physical-item",
        image: "/item.png",
        price: 100,
        salePrice: 100,
        quantity: 1,
        shippingRequired: true,
      },
    ];
    mocks.requiredFlags = [];
    mocks.shippingConfig = {
      enabled: false,
      available: true,
      isError: false,
      isPending: false,
      refetch: vi.fn(),
    };
    CheckoutPage = (await import("./CheckoutPage")).default;
  });

  afterEach(() => {
    cleanup();
  });

  it("allows valid physical verification without creating or requiring a quote", async () => {
    render(<CheckoutPage />);

    const continueButton = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Continue",
    });
    expect(continueButton.disabled).toBe(false);
    expect(mocks.requestQuote).not.toHaveBeenCalled();
    expect(screen.getByTestId("shipping-label").textContent).toBe(
      "No separate shipping charge"
    );

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => {
      expect(mocks.navigate).toHaveBeenCalledTimes(1);
    });
    expect(mocks.navigate.mock.calls[0]?.[1].state).not.toHaveProperty(
      "shippingQuoteId"
    );
    expect(mocks.requestQuote).not.toHaveBeenCalled();
  });

  it("requests and requires a quote when the backend enables shipping checkout", async () => {
    mocks.shippingConfig = {
      enabled: true,
      available: true,
      isError: false,
      isPending: false,
      refetch: vi.fn(),
    };
    mocks.requestQuote.mockReturnValue(new Promise(() => {}));
    render(<CheckoutPage />);

    await waitFor(() => {
      expect(mocks.requestQuote).toHaveBeenCalledWith({
        addressId: "address-1",
        mode: "cart",
      });
    });
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Continue" })
        .disabled
    ).toBe(true);
  });

  it("blocks physical checkout progression without valid verification", async () => {
    mocks.serviceabilityStatus = "error";
    render(<CheckoutPage />);

    expect(
      (await screen.findByRole<HTMLButtonElement>("button", { name: "Continue" })).disabled
    ).toBe(true);
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("fails closed and offers a retry when backend shipping settings are unavailable", async () => {
    const refetch = vi.fn();
    mocks.shippingConfig = {
      enabled: false,
      available: false,
      isError: true,
      isPending: false,
      refetch,
    };
    render(<CheckoutPage />);

    expect(
      (await screen.findByRole<HTMLButtonElement>("button", {
        name: "Continue",
      })).disabled
    ).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain(
      "Checkout is paused"
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Retry shipping settings" })
    );
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(mocks.requestQuote).not.toHaveBeenCalled();
  });

  it("skips courier UI and verification for digital-only carts", async () => {
    mocks.items = mocks.items.map((item) => ({
      ...item,
      shippingRequired: false,
    }));
    render(<CheckoutPage />);

    const continueButton = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Continue",
    });
    expect(continueButton.disabled).toBe(false);
    expect(mocks.requiredFlags).toContain(false);
    expect(mocks.requestQuote).not.toHaveBeenCalled();
    expect(screen.queryByText("Delivery")).toBeNull();
    expect(continueButton.getAttribute("data-show-shipping")).toBe(
      "false"
    );
  });
});
