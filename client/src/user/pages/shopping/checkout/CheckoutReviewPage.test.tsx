import type { ComponentType } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  placeOrder: vi.fn(),
  requestQuote: vi.fn(),
  verifyServiceability: vi.fn(),
  createRazorpayPaymentOrder: vi.fn(),
  openRazorpayCheckout: vi.fn(),
  verifyPayment: vi.fn(),
  markPaymentFailed: vi.fn(),
  shippingCheckoutEnabled: { value: false },
}));

vi.mock("react-router-dom", () => ({
  useLocation: () => ({ state: { mode: "cart" } }),
  useNavigate: () => mocks.navigate,
}));

vi.mock("../../../components/checkout/CheckoutHeader", () => ({
  default: () => null,
}));
vi.mock("../../../components/checkout/CheckoutDelivery", () => ({
  default: () => null,
}));
vi.mock("../../../components/checkout/review/CheckoutReview", () => ({
  default: ({
    shippingLabel,
    showShipping,
    onConfirm,
  }: {
    shippingLabel?: string;
    showShipping?: boolean;
    onConfirm: () => void;
  }) => (
    <div>
      <span data-testid="shipping-label">{shippingLabel}</span>
      <span data-testid="show-shipping">{String(showShipping)}</span>
      <button type="button" onClick={onConfirm}>
        Confirm &amp; Pay
      </button>
    </div>
  ),
}));

vi.mock("../../../features/checkout/hooks/useCheckout", () => ({
  useCheckout: () => ({
    items: [
      {
        productId: "product-1",
        title: "Physical item",
        slug: "physical-item",
        image: "/item.png",
        price: 100,
        salePrice: 100,
        quantity: 1,
        shippingRequired: true,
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
    summary: {
      subtotal: 100,
      shipping: 0,
      discount: 0,
      tax: 0,
      total: 100,
    },
    placeOrder: mocks.placeOrder,
    isLoading: false,
    creatingOrder: false,
    orderError: null,
    paymentMethod: "Razorpay",
  }),
}));

vi.mock("../../../features/cashfree/hooks/useCashfree", () => ({
  useCashfree: () => ({
    createPaymentOrder: vi.fn(),
    openCheckout: vi.fn(),
    creatingOrder: false,
    createError: null,
  }),
}));

vi.mock("../../../features/razorpay/hooks/useRazorpay", () => ({
  useRazorpay: () => ({
    createPaymentOrder: mocks.createRazorpayPaymentOrder,
    verifyPayment: mocks.verifyPayment,
    markPaymentFailed: mocks.markPaymentFailed,
    creatingOrder: false,
    verifyingPayment: false,
    createError: null,
    verifyError: null,
  }),
}));

vi.mock("../../../features/razorpay/utils/razorpay", () => ({
  openRazorpayCheckout: mocks.openRazorpayCheckout,
}));

vi.mock("../../../features/discounts/hooks/useAvailableDiscounts", () => ({
  useAvailableDiscounts: () => ({
    data: [],
    isError: false,
    error: null,
  }),
}));

vi.mock("../../../features/checkout/hooks/useShippingQuote", () => ({
  useShippingQuote: () => ({
    mutateAsync: mocks.requestQuote,
    isPending: false,
    error: null,
  }),
}));

vi.mock(
  "../../../features/checkout/hooks/useShippingCheckoutStatus",
  () => ({
    useShippingCheckoutStatus: () => ({
      enabled: mocks.shippingCheckoutEnabled.value,
      available: true,
      isError: false,
      isPending: false,
      refetch: vi.fn(),
    }),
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
      inputKey: string | null
    ) => ({
      state: {
        inputKey,
        status: "verified",
        response: {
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
        },
        message: "Delivery is available to this address.",
      },
      isChecking: false,
      verify: mocks.verifyServiceability,
    }),
  })
);

let CheckoutReviewPage: ComponentType;

describe("CheckoutReviewPage with legacy shipping pricing", () => {
  beforeEach(async () => {
    vi.resetModules();
    Object.values(mocks).forEach((mock) => {
      if (typeof mock === "function") mock.mockReset();
    });
    mocks.shippingCheckoutEnabled.value = false;
    mocks.placeOrder.mockResolvedValue({ _id: "order-1" });
    mocks.createRazorpayPaymentOrder.mockResolvedValue({
      data: {
        razorpayOrderId: "razorpay-order-1",
        keyId: "test-key",
        amount: 10000,
        currency: "INR",
      },
    });
    mocks.openRazorpayCheckout.mockResolvedValue(undefined);
    localStorage.setItem("tdm.customer.token", "checkout-customer-token");
    localStorage.setItem(
      "tdm.customer.user",
      JSON.stringify({
        _id: "customer-1",
        email: "customer@example.test",
        phone: "9000000000",
      })
    );
    CheckoutReviewPage = (
      await import("./CheckoutReviewPage")
    ).default;
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it("confirms a physical order without requesting or submitting a shipping quote", async () => {
    render(<CheckoutReviewPage />);

    expect(screen.getByTestId("shipping-label").textContent).toBe(
      "No separate shipping charge"
    );
    expect(screen.getByTestId("show-shipping").textContent).toBe("true");
    expect(mocks.requestQuote).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Confirm & Pay" }));

    await waitFor(() => {
      expect(mocks.placeOrder).toHaveBeenCalledWith(
        undefined,
        undefined,
        "evidence-1"
      );
    });
    expect(mocks.requestQuote).not.toHaveBeenCalled();
    expect(mocks.createRazorpayPaymentOrder).toHaveBeenCalledWith({
      orderId: "order-1",
    });
  });

  it("automatically requests a current shipping quote when backend checkout is enabled", async () => {
    mocks.shippingCheckoutEnabled.value = true;
    mocks.requestQuote.mockResolvedValue({
      _id: "quote-1",
      shippingMethod: "delhivery",
      customerShippingCharge: 12.5,
      selectedCourier: "delhivery",
      providerOptions: [],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });

    render(<CheckoutReviewPage />);

    await waitFor(() => {
      expect(mocks.requestQuote).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("shipping-label").textContent).toBe(
        "₹12.50"
      );
    });
    expect(mocks.requestQuote.mock.calls[0][0]).toMatchObject({
      addressId: "address-1",
      mode: "cart",
    });
  });
});
