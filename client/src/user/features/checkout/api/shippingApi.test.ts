import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  PinCodeServiceabilityResponse,
  ShippingCheckoutStatusResponse,
  ShippingServiceabilityResponse,
} from "../types/shipping";
import {
  checkPinCodeServiceability,
  checkPinCodeTransitEstimate,
  checkShippingServiceability,
  getShippingCheckoutStatus,
} from "./shippingApi";

const { get, post } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}));

vi.mock("../../../../api/axios", () => ({
  default: { get, post },
}));

const request = {
  addressId: "address-1",
  mode: "cart" as const,
};

const response: ShippingServiceabilityResponse = {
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
};

const pinCodeResponse: PinCodeServiceabilityResponse = {
  providerId: "delhivery",
  serviceable: true,
  reason: null,
  pinCode: "700012",
  city: "Kolkata",
  district: "Kolkata",
  state: "WB",
  prepaidSupported: true,
  codSupported: true,
  pickupSupported: true,
  outOfDeliveryArea: false,
  provider: "delhivery",
  metadata: {},
};

describe("checkPinCodeServiceability", () => {
  beforeEach(() => {
    post.mockReset();
  });

  it("uses the public PIN-only endpoint and returns normalized provider data", async () => {
    post.mockResolvedValue({
      data: { success: true, data: pinCodeResponse },
    });

    await expect(checkPinCodeServiceability("700012")).resolves.toEqual(
      pinCodeResponse
    );
    expect(post).toHaveBeenCalledWith(
      "/shipping/pincode-serviceability",
      { pinCode: "700012" }
    );
  });
});

describe("getShippingCheckoutStatus", () => {
  beforeEach(() => {
    get.mockReset();
  });

  it("reads the runtime flag from the public backend endpoint", async () => {
    const status: ShippingCheckoutStatusResponse = { enabled: true };
    get.mockResolvedValue({
      data: { success: true, data: status },
    });

    await expect(getShippingCheckoutStatus()).resolves.toEqual(status);
    expect(get).toHaveBeenCalledWith("/shipping/checkout-status");
  });

  it("rejects malformed configuration instead of enabling checkout", async () => {
    get.mockResolvedValue({
      data: { success: true, data: { enabled: "true" } },
    });

    await expect(getShippingCheckoutStatus()).rejects.toThrow(
      "Shipping checkout configuration response is invalid."
    );
  });
});

describe("checkPinCodeTransitEstimate", () => {
  beforeEach(() => {
    post.mockReset();
  });

  it("sends selected product, variant and quantity to the public transit endpoint", async () => {
    const transitResponse = {
      providerId: "delhivery",
      pinCode: "700012",
      status: "available" as const,
      reason: null,
      estimates: [],
    };
    post.mockResolvedValue({
      data: { success: true, data: transitResponse },
    });

    await expect(
      checkPinCodeTransitEstimate("700012", {
        mode: "product",
        productId: "product-1",
        variantId: "variant-1",
        quantity: 2,
      })
    ).resolves.toEqual(transitResponse);
    expect(post).toHaveBeenCalledWith(
      "/shipping/pincode-transit-estimate",
      {
        pinCode: "700012",
        productId: "product-1",
        variantId: "variant-1",
        quantity: 2,
      }
    );
  });

  it("uses the authenticated cart-specific endpoint for cart context", async () => {
    post.mockResolvedValue({
      data: {
        success: true,
        data: {
          providerId: "delhivery",
          pinCode: "700012",
          status: "unavailable",
          reason: "warehouse_origin_unavailable",
          estimates: [],
        },
      },
    });

    await checkPinCodeTransitEstimate("700012", { mode: "cart" });
    expect(post).toHaveBeenCalledWith(
      "/shipping/pincode-transit-estimate/cart",
      { pinCode: "700012" }
    );
  });
});

describe("checkShippingServiceability", () => {
  beforeEach(() => {
    post.mockReset();
  });

  it("shares only concurrent checks for the same address/cart key", async () => {
    let resolveRequest:
      | ((value: { data: { success: boolean; data: ShippingServiceabilityResponse } }) => void)
      | undefined;
    post.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRequest = resolve;
        })
    );

    const first = checkShippingServiceability(request, "input-1");
    const duplicate = checkShippingServiceability(request, "input-1");
    expect(post).toHaveBeenCalledTimes(1);

    resolveRequest?.({ data: { success: true, data: response } });
    await expect(Promise.all([first, duplicate])).resolves.toEqual([
      response,
      response,
    ]);

    post.mockResolvedValue({
      data: { success: true, data: response },
    });
    await Promise.all([
      checkShippingServiceability(request, "input-2"),
      checkShippingServiceability(request, "input-3"),
    ]);
    expect(post).toHaveBeenCalledTimes(3);
  });
});
