import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ShippingReadinessPanel from "./ShippingReadinessPanel";
import {
  getShippingReadiness,
  previewShippingPackage,
  previewShippingConsolidation,
} from "../../../api/shippingReadinessApi";

vi.mock("../../../api/shippingReadinessApi", () => ({
  getShippingReadiness: vi.fn(),
  previewShippingPackage: vi.fn(),
  previewShippingConsolidation: vi.fn(),
}));

const diagnostics = {
  configuration: {
    packageSettings: [
      {
        key: "weightUnit",
        envName: "SHIPPING_WEIGHT_UNIT",
        value: "kg",
        unit: "kg",
        status: "configured" as const,
        reason: "Internal weights use kilograms.",
      },
      {
        key: "volumetricDivisor",
        envName: "SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG",
        value: 5000,
        unit: "cm^3/kg",
        status: "configured" as const,
        reason: "Converts volume to volumetric weight.",
      },
    ],
    packagePlanning: {
      status: "ready" as const,
      ready: true,
      blockers: [],
    },
    checkoutActivation: {
      envName: "SHIPPING_CHECKOUT_ENABLED",
      value: false,
      enabled: false,
      status: "configured" as const,
      reason: "Shipping checkout is explicitly disabled.",
    },
  },
  provider: {
    id: "delhivery",
    runtime: {
      status: "configured" as const,
      environment: "production" as const,
      reason: "Runtime validated; credentials are not returned.",
    },
    capabilities: {
      serviceability: true,
      rateEstimation: false,
      expectedTat: true,
      expectedTatModes: ["S"],
      shipmentCreation: false,
    },
    rateEstimationStatus: "awaiting_carrier_confirmation" as const,
    rateEstimationReason: "Carrier confirmation remains pending.",
    supportedModes: [
      {
        code: "S",
        name: "Surface",
        status: "configured" as const,
        enabled: true,
        reason: "Expected TAT is enabled.",
      },
      {
        code: "E",
        name: "Express",
        status: "awaiting_carrier_confirmation" as const,
        enabled: false,
        reason: "Mode is not verified.",
      },
    ],
  },
  warehouseOrigins: {
    status: "configured" as const,
    activeCount: 1,
    origins: [
      {
        id: "warehouse-1",
        name: "North warehouse",
        code: "NORTH",
        active: true,
        pinCode: "700012",
        status: "configured" as const,
        pickupLocation: {
          name: null,
          status: "missing" as const,
        },
      },
    ],
    reason: "Active warehouse PINs are used dynamically.",
  },
  measurementReadiness: {
    totalPhysicalProducts: 4,
    verifiedProducts: 2,
    totalVariants: 3,
    verifiedVariants: 1,
    totalMeasurements: 7,
    verifiedMeasurements: 3,
    unverifiedMeasurements: 4,
    staleVerifications: 1,
    invalidMeasurements: 2,
    measurementsExceedingPackageLimits: 0,
    productsBlockedFromQuotePlanning: 3,
    packageLimitsAvailable: true,
  },
  transactions: {
    status: "ready" as const,
    transactionSupport: {
      status: "supported" as const,
      topology: "replica_set" as const,
      logicalSessionsSupported: true,
      reason: "Transactions are supported.",
    },
    permissions: {
      status: "verified" as const,
      reason: "Required write privileges are confirmed.",
      checks: {
        createAuditCollection: true,
        insertAuditEntry: true,
        updateProductMeasurements: true,
      },
    },
  },
  readiness: {
    packagePlanningReady: true,
    transactionReady: true,
    measurementReady: false,
    checkoutEnabled: false,
    checkoutActivationStatus: "configured" as const,
    note: "Read-only diagnostics.",
  },
};

const preview = {
  ready: true,
  blockers: [],
  packagePreview: {
    packingMethod: "one_ready_to_ship_unit_per_package",
    packageCount: 1,
    baseWeightKg: 0.25,
    packagingWeightOverheadKg: 0.1,
    dimensionOverheadCm: 1,
    actualWeightKgPerPackage: 0.35,
    volumetricWeightKgPerPackage: 0.144,
    chargeableWeightKgPerPackage: 0.35,
    totalActualWeightKg: 0.35,
    baseLengthCm: 10,
    baseWidthCm: 8,
    baseHeightCm: 4,
    lengthCm: 12,
    widthCm: 10,
    heightCm: 6,
    packingNote: "One unit per package.",
  },
  delhiveryCgm: {
    status: "calculated" as const,
    value: 350,
    unit: "g" as const,
    reason: "No carrier request was made.",
    rateEstimationEnabled: false,
  },
};

const consolidationPreview = {
  previewOnly: true as const,
  productionPlannerUsed: false as const,
  persistentWritesPerformed: false as const,
  courierRequestsMade: false as const,
  pricesGenerated: false as const,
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
    splitReasons: [],
    unpacked: [],
    globallyOptimal: false,
  },
};

const renderPanel = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ShippingReadinessPanel />
    </QueryClientProvider>
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getShippingReadiness).mockResolvedValue(diagnostics);
  vi.mocked(previewShippingPackage).mockResolvedValue(preview);
  vi.mocked(previewShippingConsolidation).mockResolvedValue(
    consolidationPreview
  );
});

afterEach(() => cleanup());

describe("ShippingReadinessPanel", () => {
  it("shows configuration, measurement and transaction readiness without credentials", async () => {
    renderPanel();
    expect(await screen.findByText("Shipping readiness")).toBeTruthy();
    expect(
      screen.getByText("SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG")
    ).toBeTruthy();
    expect(
      screen.getAllByText("awaiting carrier confirmation").length
    ).toBeGreaterThan(0);
    expect(screen.getByText("Products blocked from quote planning")).toBeTruthy();
    expect(screen.getByText(/Topology: replica set/)).toBeTruthy();
    expect(screen.queryByText(/token|secret/i)).toBeNull();
    expect(
      screen.getByText(/does not activate checkout or contact Delhivery/i)
    ).toBeTruthy();
  });

  it("submits synthetic values to the backend planner and displays cgm without a rate", async () => {
    renderPanel();
    await screen.findByText("Shipping readiness");

    fireEvent.change(
      screen.getByRole("spinbutton", { name: /^Packed-unit weight \(g\)$/ }),
      {
      target: { value: "250" },
      }
    );
    fireEvent.change(
      screen.getByRole("spinbutton", { name: /^Length \(cm\)$/ }),
      {
      target: { value: "10" },
      }
    );
    fireEvent.change(
      screen.getByRole("spinbutton", { name: /^Width \(cm\)$/ }),
      {
      target: { value: "8" },
      }
    );
    fireEvent.change(
      screen.getByRole("spinbutton", { name: /^Height \(cm\)$/ }),
      {
      target: { value: "4" },
      }
    );
    fireEvent.change(
      screen.getByRole("spinbutton", { name: /^Quantity$/ }),
      {
      target: { value: "1" },
      }
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Preview package calculation" })
    );

    await waitFor(() => {
      expect(vi.mocked(previewShippingPackage).mock.calls[0]?.[0]).toEqual({
        weightGrams: 250,
        lengthCm: 10,
        widthCm: 8,
        heightCm: 4,
        quantity: 1,
      });
    });
    expect(await screen.findByText("350")).toBeTruthy();
    expect(screen.getByText(/not a shipping quote/i)).toBeTruthy();
  });

  it("shows missing configuration instead of showing a fabricated preview", async () => {
    vi.mocked(previewShippingPackage).mockResolvedValue({
      ready: false,
      blockers: [
        {
          key: "volumetricDivisor",
          envName: "SHIPPING_VOLUMETRIC_DIVISOR_CM3_PER_KG",
          value: null,
          unit: "cm^3/kg",
          status: "missing",
          reason: "A volumetric divisor is required.",
        },
      ],
      packagePreview: null,
      delhiveryCgm: null,
    });
    renderPanel();
    await screen.findByText("Shipping readiness");

    fireEvent.change(
      screen.getByRole("spinbutton", { name: /^Packed-unit weight \(g\)$/ }),
      {
      target: { value: "250" },
      }
    );
    fireEvent.change(
      screen.getByRole("spinbutton", { name: /^Length \(cm\)$/ }),
      {
      target: { value: "10" },
      }
    );
    fireEvent.change(
      screen.getByRole("spinbutton", { name: /^Width \(cm\)$/ }),
      {
      target: { value: "8" },
      }
    );
    fireEvent.change(
      screen.getByRole("spinbutton", { name: /^Height \(cm\)$/ }),
      {
      target: { value: "4" },
      }
    );
    fireEvent.change(
      screen.getByRole("spinbutton", { name: /^Quantity$/ }),
      {
      target: { value: "1" },
      }
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Preview package calculation" })
    );

    expect(
      await screen.findByText(/Preview unavailable: configuration is incomplete/i)
    ).toBeTruthy();
    expect(screen.queryByText("350")).toBeNull();
  });
});
