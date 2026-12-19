import type { ReactNode } from "react";

import {
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  renderHook,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useShippingCheckoutStatus } from "./useShippingCheckoutStatus";

const { get } = vi.hoisted(() => ({
  get: vi.fn(),
}));

vi.mock("../../../../api/axios", () => ({
  default: { get },
}));

const createWrapper = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      {children}
    </QueryClientProvider>
  );
};

describe("useShippingCheckoutStatus", () => {
  beforeEach(() => {
    get.mockReset();
  });

  it("uses the backend status as the activation source", async () => {
    get.mockResolvedValue({
      data: { success: true, data: { enabled: true } },
    });
    const { result } = renderHook(
      () => useShippingCheckoutStatus(),
      { wrapper: createWrapper() }
    );

    await waitFor(() => {
      expect(result.current.enabled).toBe(true);
      expect(result.current.available).toBe(true);
    });
  });

  it("keeps a valid backend-disabled setting distinct from a failed lookup", async () => {
    get.mockResolvedValue({
      data: { success: true, data: { enabled: false } },
    });
    const { result } = renderHook(
      () => useShippingCheckoutStatus(),
      { wrapper: createWrapper() }
    );

    await waitFor(() => {
      expect(result.current.available).toBe(true);
    });
    expect(result.current.enabled).toBe(false);
    expect(result.current.isError).toBe(false);
  });

  it("fails closed when the backend configuration cannot be loaded", async () => {
    get.mockRejectedValue(new Error("network unavailable"));
    const { result } = renderHook(
      () => useShippingCheckoutStatus(),
      { wrapper: createWrapper() }
    );

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.enabled).toBe(false);
    expect(result.current.available).toBe(false);
  });
});
