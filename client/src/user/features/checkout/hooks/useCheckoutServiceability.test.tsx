import type { ReactNode } from "react";

import {
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  act,
  renderHook,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useCheckoutServiceability } from "./useCheckoutServiceability";
import type { ShippingServiceabilityResponse } from "../types/shipping";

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

const response = (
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

const responseEnvelope = (
  data: ShippingServiceabilityResponse
) => ({ data: { success: true, data } });

const createWrapper = () => {
  const client = new QueryClient({
    defaultOptions: {
      mutations: { retry: false },
    },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      {children}
    </QueryClientProvider>
  );
};

describe("useCheckoutServiceability", () => {
  beforeEach(() => {
    post.mockReset();
  });

  it("shows a verified state only after the backend returns current evidence", async () => {
    post.mockResolvedValue(responseEnvelope(response()));
    const { result } = renderHook(
      () => useCheckoutServiceability(request, "input-1", true),
      { wrapper: createWrapper() }
    );

    await waitFor(() => {
      expect(result.current.state.status).toBe("verified");
    });
    expect(result.current.isValid).toBe(true);
  });

  it("shows an unavailable state for an unserviceable destination", async () => {
    post.mockResolvedValue(
      responseEnvelope(response({ serviceable: false }))
    );
    const { result } = renderHook(
      () => useCheckoutServiceability(request, "input-1", true),
      { wrapper: createWrapper() }
    );

    await waitFor(() => {
      expect(result.current.state.status).toBe("unserviceable");
    });
    expect(result.current.isValid).toBe(false);
  });

  it("shows a friendly failure and retries successfully", async () => {
    post
      .mockRejectedValueOnce({
        response: {
          data: {
            code: "SHIPPING_PROVIDER_UNAVAILABLE",
            message: "internal provider detail",
          },
        },
      })
      .mockResolvedValueOnce(responseEnvelope(response()));
    const { result } = renderHook(
      () => useCheckoutServiceability(request, "input-1", true),
      { wrapper: createWrapper() }
    );

    await waitFor(() => {
      expect(result.current.state.status).toBe("error");
    });
    expect(result.current.state.message).toMatch(/try again/i);
    expect(result.current.state.message).not.toContain(
      "internal provider detail"
    );

    await act(async () => {
      await result.current.verify();
    });
    expect(result.current.state.status).toBe("verified");
    expect(result.current.isValid).toBe(true);
  });

  it("ignores an older response after the checkout input changes", async () => {
    let resolveOld:
      | ((value: ReturnType<typeof responseEnvelope>) => void)
      | undefined;
    let resolveCurrent:
      | ((value: ReturnType<typeof responseEnvelope>) => void)
      | undefined;
    post
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveCurrent = resolve;
          })
      );
    const { result, rerender } = renderHook(
      ({ inputKey }) =>
        useCheckoutServiceability(request, inputKey, true),
      {
        initialProps: { inputKey: "input-old" },
        wrapper: createWrapper(),
      }
    );

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    rerender({ inputKey: "input-current" });
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));

    await act(async () => {
      resolveCurrent?.(responseEnvelope(response()));
    });
    await waitFor(() => {
      expect(result.current.state.inputKey).toBe("input-current");
      expect(result.current.state.status).toBe("verified");
    });

    await act(async () => {
      resolveOld?.(
        responseEnvelope(
          response({ serviceabilityEvidenceId: "old-evidence" })
        )
      );
    });
    expect(result.current.state.inputKey).toBe("input-current");
    expect(
      result.current.state.response?.serviceabilityEvidenceId
    ).toBe("evidence-1");
  });

  it("skips courier verification for digital-only checkouts", async () => {
    const { result } = renderHook(
      () => useCheckoutServiceability(null, null, false),
      { wrapper: createWrapper() }
    );

    await waitFor(() => {
      expect(result.current.state.status).toBe("not_checked");
    });
    expect(result.current.isValid).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });
});
