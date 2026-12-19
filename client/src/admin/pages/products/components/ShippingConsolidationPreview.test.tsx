import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import ShippingConsolidationPreview from "./ShippingConsolidationPreview";
import { previewShippingConsolidation } from "../../../api/shippingReadinessApi";

vi.mock("../../../api/shippingReadinessApi", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../api/shippingReadinessApi")>();
  return {
    ...actual,
    previewShippingConsolidation: vi.fn(),
  };
});

afterEach(() => cleanup());

describe("ShippingConsolidationPreview", () => {
  it("supports adding mixed items and profiles and sends only synthetic data", async () => {
    vi.mocked(previewShippingConsolidation).mockResolvedValue({
      previewOnly: true,
      productionPlannerUsed: false,
      persistentWritesPerformed: false,
      courierRequestsMade: false,
      pricesGenerated: false,
      configuration: { packagePlanningReady: false, blockers: [] },
      individualStrategy: {
        ready: false,
        packingMethod: "one_ready_to_ship_unit_per_package",
        packageCount: null,
        packages: [],
        blockers: [],
      },
      consolidatedStrategy: {
        ready: false,
        packingMethod: "conservative_3d_first_fit_v1",
        packages: [],
        blockers: [],
        globallyOptimal: false,
      },
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <ShippingConsolidationPreview />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Add item / variant" }));
    fireEvent.click(screen.getByRole("button", { name: "Add profile" }));
    expect(screen.getAllByTestId("consolidation-preview-item")).toHaveLength(2);
    expect(
      screen.getAllByTestId("consolidation-preview-profile")
    ).toHaveLength(1);
    expect(
      screen.getByText(/Nothing is saved, production quotes are not changed/)
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Compare package strategies" })
    );
    await waitFor(() => {
      expect(previewShippingConsolidation).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(/Preview only · no shipping prices/)).toBeTruthy();
  });
});
