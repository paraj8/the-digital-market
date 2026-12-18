import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ShippingMeasurementsPanel from "./ShippingMeasurementsPanel";
import {
  getShippingMeasurementAudit,
  getShippingMeasurementHistory,
  saveProductMeasurementReview,
  saveVariantMeasurementReview,
} from "../../../api/shippingMeasurementAuditApi";

vi.mock("../../../api/shippingMeasurementAuditApi", () => ({
  getShippingMeasurementAudit: vi.fn(),
  getShippingMeasurementHistory: vi.fn(),
  saveProductMeasurementReview: vi.fn(),
  saveVariantMeasurementReview: vi.fn(),
}));

const record = {
  id: "product:product-1",
  productId: "product-1",
  productTitle: "Sample pack",
  productSku: "PACK-1",
  variantId: null,
  variantSku: "",
  scope: "product" as const,
  weight: 250,
  weightUnit: null,
  weightUnitPresent: false,
  weightGramsEquivalent: null,
  lengthCm: 10,
  widthCm: 8,
  heightCm: 4,
  effectiveMeasurements: {
    weight: 0.25,
    length: 10,
    width: 8,
    height: 4,
  },
  measurementSource: "product" as const,
  productMeasurementsVerified: false,
  verified: false,
  staleVerification: false,
  issues: ["missing_weight_unit", "needs_review"],
  version: 2,
  versionPresent: true,
  updatedAt: "2026-01-01T00:00:00.000Z",
  measurementFingerprint: "a".repeat(64),
};

const renderPanel = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ShippingMeasurementsPanel />
    </QueryClientProvider>
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getShippingMeasurementAudit).mockResolvedValue({
    records: [record],
    summary: {
      total: 1,
      verified: 0,
      needsReview: 1,
      missingWeightUnit: 1,
      invalidWeightUnit: 0,
      invalidWeight: 0,
      invalidDimensions: 0,
      variantFallback: 0,
      packageLimit: 0,
    },
    pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
    packageLimitsAvailable: false,
  });
  vi.mocked(getShippingMeasurementHistory).mockResolvedValue([]);
  vi.mocked(saveProductMeasurementReview).mockResolvedValue();
  vi.mocked(saveVariantMeasurementReview).mockResolvedValue();
});

afterEach(() => cleanup());

describe("ShippingMeasurementsPanel", () => {
  it("shows unit ambiguity and requires explicit confirmation before saving", async () => {
    renderPanel();

    expect(await screen.findAllByText(/unit metadata missing/i)).toHaveLength(2);
    expect(screen.getByText("Equivalent: — g")).toBeTruthy();
    expect(
      screen.getByText(/Package-limit checks are unavailable/i)
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    const saveButton = screen.getByRole("button", {
      name: "Confirm and save",
    });
    expect(saveButton.getAttribute("disabled")).not.toBeNull();

    fireEvent.change(screen.getByLabelText("Verified weight (g)"), {
      target: { value: "250" },
    });
    expect(screen.getByText(/250 g = 0.25 kg/i)).toBeTruthy();
    fireEvent.click(
      screen.getByLabelText(/I confirm these are the physically verified measurements/i)
    );
    const enabledSaveButton = screen.getByRole("button", {
      name: "Confirm and save",
    });
    expect(enabledSaveButton.getAttribute("disabled")).toBeNull();
    const reviewForm = enabledSaveButton.closest("form");
    expect(reviewForm?.checkValidity()).toBe(true);
    fireEvent.submit(reviewForm!);

    await waitFor(() => {
      expect(saveProductMeasurementReview).toHaveBeenCalledWith(
        "product-1",
        expect.objectContaining({
          weightInGrams: 250,
          expectedVersion: 2,
          expectedVersionPresent: true,
          confirmation: true,
          measurementFingerprint: "a".repeat(64),
        })
      );
    });
  });

  it("supports multi-selection without exposing bulk conversion and keeps a responsive layout", async () => {
    vi.mocked(getShippingMeasurementAudit).mockResolvedValue({
      records: [
        record,
        {
          ...record,
          id: "variant:variant-1",
          scope: "variant",
          variantId: "variant-1",
          variantSku: "PACK-1-V1",
        },
      ],
      summary: {
        total: 2,
        verified: 0,
        needsReview: 2,
        missingWeightUnit: 2,
        invalidWeightUnit: 0,
        invalidWeight: 0,
        invalidDimensions: 0,
        variantFallback: 0,
        packageLimit: 0,
      },
      pagination: { page: 1, limit: 25, total: 2, totalPages: 1 },
      packageLimitsAvailable: true,
    });
    renderPanel();

    await waitFor(() => {
      expect(
        screen.getAllByRole("checkbox", { name: /Select .* for review/ })
      ).toHaveLength(2);
    });
    const checkboxes = screen.getAllByRole("checkbox", {
      name: /Select .* for review/,
    });
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[1]);
    expect(screen.getByText(/2 record\(s\) selected for review/i)).toBeTruthy();
    expect(
      screen.getByText(/bulk conversion is not available/i)
    ).toBeTruthy();
    expect(
      screen.getAllByTestId("shipping-measurement-record")[0].className
    ).toContain("md:grid-cols");
  });
});
