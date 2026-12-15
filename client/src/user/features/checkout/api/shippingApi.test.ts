import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ShippingServiceabilityResponse } from "../types/shipping";
import { checkShippingServiceability } from "./shippingApi";

const { post } = vi.hoisted(() => ({
  post: vi.fn(),
}));

vi.mock("../../../../api/axios", () => ({
  default: { post },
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
