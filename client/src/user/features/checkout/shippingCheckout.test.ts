import { describe, expect, it } from "vitest";

import {
  buildShippingCheckoutRequest,
  formatShippingAmount,
  getServiceabilityStateForResponse,
  getShippingChargeLabel,
  getShippingCheckoutKey,
  getServiceabilityErrorMessage,
  hasPhysicalItems,
  isServiceabilityStateValid,
} from "./shippingCheckout";
import type {
  CheckoutAddress,
  CheckoutItem,
} from "./types/checkout";
import type { ShippingServiceabilityResponse } from "./types/shipping";

const address: CheckoutAddress = {
  _id: "address-1",
  fullName: "Customer",
  phone: "9000000000",
  addressLine1: "1 Market Road",
  city: "Kolkata",
  state: "West Bengal",
  postalCode: "700012",
  country: "India",
};

const item: CheckoutItem = {
  productId: "product-1",
  categoryId: "category-1",
  title: "Product",
  slug: "product",
  image: "/product.png",
  price: 100,
  salePrice: 100,
  quantity: 1,
  shippingRequired: true,
};

const serviceableResponse = (
  overrides: Partial<ShippingServiceabilityResponse> = {}
): ShippingServiceabilityResponse => ({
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
  ...overrides,
});

describe("checkout shipping inputs", () => {
  it("formats pass-through, configured-free, and unavailable shipping quotes distinctly", () => {
    expect(
      getShippingChargeLabel(
        {
          shippingMethod: "charge",
          customerShippingCharge: 125.25,
        },
        true
      )
    ).toBe("₹125.25");
    expect(formatShippingAmount(0)).toBe("₹0.00");
    expect(
      getShippingChargeLabel(
        {
          shippingMethod: "free",
          customerShippingCharge: 0,
        },
        true
      )
    ).toBe("Free (configured for this product)");
    expect(getShippingChargeLabel(null, false)).toBe("Quote required");
    expect(getShippingChargeLabel(null, false, true)).toBe(
      "Calculating..."
    );
  });

  it("binds saved address and PIN changes into the verification key", () => {
    const request = { addressId: address._id, mode: "cart" as const };
    const baseline = getShippingCheckoutKey(request, [item], address);
    const changedAddress = {
      ...address,
      postalCode: "700013",
    };

    expect(
      getShippingCheckoutKey(
        { ...request, addressId: "address-2" },
        [item],
        address
      )
    ).not.toBe(baseline);
    expect(
      getShippingCheckoutKey(
        request,
        [item],
        changedAddress
      )
    ).not.toBe(baseline);
  });

  it.each([
    ["cart contents", [{ ...item, productId: "product-2" }]],
    ["variant", [{ ...item, variantId: "variant-2" }]],
    ["quantity", [{ ...item, quantity: 2 }]],
    ["shipping requirement", [{ ...item, shippingRequired: false }]],
  ])("invalidates verification when %s changes", (_label, items) => {
    const request = { addressId: address._id, mode: "cart" as const };
    const baseline = getShippingCheckoutKey(request, [item], address);

    expect(
      getShippingCheckoutKey(request, items, address)
    ).not.toBe(baseline);
  });

  it("builds Buy Now verification from the selected product, variant, and quantity", () => {
    const buyNowItem = {
      ...item,
      productId: "buy-now-product",
      variantId: "variant-1",
      quantity: 3,
    };

    expect(
      buildShippingCheckoutRequest(
        address._id,
        "buyNow",
        [buyNowItem]
      )
    ).toEqual({
      addressId: address._id,
      mode: "buyNow",
      productId: "buy-now-product",
      variantId: "variant-1",
      quantity: 3,
    });
  });

  it("does not require courier verification for digital-only carts, but does for mixed carts", () => {
    expect(
      hasPhysicalItems([{ shippingRequired: false }])
    ).toBe(false);
    expect(
      hasPhysicalItems([
        { shippingRequired: false },
        { shippingRequired: true },
      ])
    ).toBe(true);
    expect(hasPhysicalItems([{ shippingRequired: undefined }])).toBe(
      true
    );
  });
});

describe("serviceability evidence", () => {
  it("accepts current evidence for a serviceable physical order", () => {
    const response = serviceableResponse();
    const state = getServiceabilityStateForResponse(
      response,
      "input-1"
    );

    expect(state.status).toBe("verified");
    expect(
      isServiceabilityStateValid(state, "input-1", true)
    ).toBe(true);
    expect(
      isServiceabilityStateValid(state, "different-input", true)
    ).toBe(false);
  });

  it("distinguishes an unavailable destination from a failed verification", () => {
    const state = getServiceabilityStateForResponse(
      serviceableResponse({ serviceable: false }),
      "input-1"
    );

    expect(state.status).toBe("unserviceable");
    expect(state.message).toMatch(/unavailable/i);
  });

  it("rejects expired or missing physical-order evidence", () => {
    const now = Date.now();
    const expiredState = getServiceabilityStateForResponse(
      serviceableResponse({
        serviceabilityEvidenceExpiresAt: new Date(now - 1).toISOString(),
      }),
      "input-1",
      now
    );
    const missingEvidenceState = getServiceabilityStateForResponse(
      serviceableResponse({ serviceabilityEvidenceId: undefined }),
      "input-1",
      now
    );

    expect(expiredState.status).toBe("expired");
    expect(
      isServiceabilityStateValid(expiredState, "input-1", true, now)
    ).toBe(false);
    expect(missingEvidenceState.status).toBe("error");
  });

  it("does not reveal provider details in verification errors", () => {
    const message = getServiceabilityErrorMessage({
      response: {
        data: {
          code: "SHIPPING_PROVIDER_AUTH_FAILED",
          message: "private provider detail",
        },
      },
    });

    expect(message).toMatch(/try again/i);
    expect(message).not.toContain("private provider detail");
  });
});
