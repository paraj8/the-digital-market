import { afterEach, describe, expect, it, vi } from "vitest";

describe("shipping quote feature flag", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("keeps quote creation disabled when the Vite flag is false", async () => {
    vi.stubEnv("VITE_SHIPPING_CHECKOUT_ENABLED", "false");
    const { isShippingCheckoutEnabled } = await import(
      "./shippingCheckout"
    );

    expect(isShippingCheckoutEnabled).toBe(false);
  });
});
