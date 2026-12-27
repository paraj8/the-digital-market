import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ShippingPackagingProfilesPanel from "./ShippingPackagingProfilesPanel";
import {
  createShippingPackagingProfile,
  getAssignedPackagingProducts,
  getShippingPackagingPolybagPresets,
  getShippingPackagingProfiles,
  updateShippingPackagingProfile,
  unarchiveShippingPackagingProfile,
  type ShippingPackagingProfile,
} from "../../../api/shippingPackagingProfileApi";

vi.mock("../../../api/shippingPackagingProfileApi", () => ({
  archiveShippingPackagingProfile: vi.fn(),
  createShippingPackagingProfile: vi.fn(),
  deleteShippingPackagingProfile: vi.fn(),
  duplicateShippingPackagingProfile: vi.fn(),
  getAssignedPackagingProducts: vi.fn(),
  getShippingPackagingPolybagPresets: vi.fn(),
  getShippingPackagingProfiles: vi.fn(),
  reassignShippingPackagingProduct: vi.fn(),
  setDefaultShippingPackagingProfile: vi.fn(),
  updateShippingPackagingProfile: vi.fn(),
  unarchiveShippingPackagingProfile: vi.fn(),
}));

vi.mock("../../../hooks/useAdminWarehouses", () => ({
  useAllActiveAdminWarehouses: () => ({
    data: [{ _id: "warehouse-1", name: "North warehouse", code: "NORTH" }],
    isLoading: false,
    isError: false,
  }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const profile: ShippingPackagingProfile = {
  _id: "profile-1",
  code: "SMALL-BOX",
  name: "Small box",
  type: "carton",
  geometry: "rigid",
  internalDimensionsCm: { lengthCm: 20, widthCm: 15, heightCm: 8 },
  externalDimensionsCm: { lengthCm: 22, widthCm: 17, heightCm: 10 },
  emptyPackagingWeightKg: 0.08,
  maxPayloadWeightKg: 1,
  warehouseIds: ["warehouse-1"],
  compatiblePackingClasses: ["polybag"],
  allowSingleItemPacking: true,
  rotationPolicy: "fixed",
  stackingAllowed: false,
  isActive: false,
  isDefault: false,
  isDefaultForSize: false,
  isVerified: false,
  assignedProductCount: 0,
  directAssignedProductCount: 0,
  variantOverrideCount: 0,
  inheritedProductCount: 0,
  revision: 2,
  verificationStatus: "unverified",
  verifiedAt: null,
  archivedAt: null,
  status: "unverified",
};

const renderPanel = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ShippingPackagingProfilesPanel />
    </QueryClientProvider>
  );
};

const saveDraft = () =>
  fireEvent.submit(
    screen
      .getByRole("heading", { name: "Add package" })
      .closest("form") as HTMLFormElement
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.mocked(getShippingPackagingProfiles).mockResolvedValue({
    records: [],
    pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
  });
  vi.mocked(getAssignedPackagingProducts).mockResolvedValue({
    records: [],
    counts: { direct: 0, variantOverride: 0, inherited: 0 },
    pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
  });
  vi.mocked(getShippingPackagingPolybagPresets).mockResolvedValue([
    {
      key: "6x8",
      label: "6 × 8 in",
      nominalDimensionsCm: { lengthCm: 20.32, widthCm: 15.24 },
      reusableMeasurements: null,
    },
    {
      key: "10x12",
      label: "10 × 12 in",
      nominalDimensionsCm: { lengthCm: 30.48, widthCm: 25.4 },
      reusableMeasurements: {
        profileId: "verified-polybag",
        flexibleBagConstraints: {
          usableOpeningWidthCm: 22,
          usableBagLengthCm: 28,
          sealingAllowanceCm: 1.5,
          maximumFillThicknessCm: 4,
          maximumGirthCm: 80,
          externalDimensionAllowanceCm: {
            lengthCm: 1,
            widthCm: 1,
            heightCm: 0.5,
          },
        },
        emptyPackagingWeightKg: 0.025,
        maxPayloadWeightKg: 4,
        compatiblePackingClasses: ["light", "heavy"],
        allowSingleItemPacking: false,
        rotationPolicy: "any_orthogonal",
        stackingAllowed: true,
      },
    },
    {
      key: "12x16",
      label: "12 × 16 in",
      nominalDimensionsCm: { lengthCm: 40.64, widthCm: 30.48 },
      reusableMeasurements: null,
    },
    {
      key: "16x20",
      label: "16 × 20 in",
      nominalDimensionsCm: { lengthCm: 50.8, widthCm: 40.64 },
      reusableMeasurements: null,
    },
  ]);
});

describe("ShippingPackagingProfilesPanel", () => {
  it("defaults to 6 × 8 and offers only the four business polybag presets", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Add package/i }));

    const size = await screen.findByLabelText("Nominal polybag size");
    expect((size as HTMLSelectElement).value).toBe("6x8");
    expect(
      Array.from((size as HTMLSelectElement).options).map(
        (option) => option.value
      )
    ).toEqual(["", "6x8", "10x12", "12x16", "16x20"]);
    expect((screen.getByLabelText("Profile name") as HTMLInputElement).value)
      .toBe("Packaging Polybag 6 × 8 in");
    expect((screen.getByLabelText("Nominal length (cm)") as HTMLInputElement).value)
      .toBe("20.32");
    expect((screen.getByLabelText("Nominal width (cm)") as HTMLInputElement).value)
      .toBe("15.24");
    expect(screen.queryByLabelText("Internal height (cm)")).toBeNull();
    expect(screen.queryByLabelText("External height (cm)")).toBeNull();
    expect(window.confirm).not.toHaveBeenCalled();
  });

  it("suggests a distinct profile code for each new package", async () => {
    vi.mocked(createShippingPackagingProfile).mockResolvedValue(profile);
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Add package/i }));
    fireEvent.click(await screen.findByText("Advanced configuration"));
    const firstCode = (
      await screen.findByLabelText("Profile code")
    ) as HTMLInputElement;
    const firstCodeValue = firstCode.value;

    saveDraft();
    await waitFor(() => {
      expect(createShippingPackagingProfile).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getAllByRole("button", { name: /Add package/i })[0]);
    fireEvent.click(await screen.findByText("Advanced configuration"));
    expect(
      (await screen.findByLabelText("Profile code") as HTMLInputElement).value
    ).not.toBe(firstCodeValue);
  });

  it("populates verified default measurements and updates all standard dimensions", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Add package/i }));
    const size = await screen.findByLabelText("Nominal polybag size");

    fireEvent.change(size, { target: { value: "10x12" } });
    expect((screen.getByLabelText("Nominal length (cm)") as HTMLInputElement).value)
      .toBe("30.48");
    expect((screen.getByLabelText("Nominal width (cm)") as HTMLInputElement).value)
      .toBe("25.4");
    expect((screen.getByLabelText("Usable opening width (cm)") as HTMLInputElement).value)
      .toBe("22");
    expect((screen.getByLabelText("Usable bag length (cm)") as HTMLInputElement).value)
      .toBe("28");
    expect((screen.getByLabelText("Empty packaging weight (g)") as HTMLInputElement).value)
      .toBe("25");
    expect((screen.getByLabelText("Maximum payload weight (g)") as HTMLInputElement).value)
      .toBe("4000");
    expect((screen.getByLabelText("Light") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Heavy") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Profile rotation policy") as HTMLSelectElement).value)
      .toBe("any_orthogonal");

    for (const [index, [key, length, width]] of [
      ["12x16", "40.64", "30.48"],
      ["16x20", "50.8", "40.64"],
      ["6x8", "20.32", "15.24"],
    ].entries()) {
      fireEvent.change(size, { target: { value: key } });
      if (index === 0) {
        fireEvent.click(
          screen.getByRole("button", { name: "Replace values" })
        );
      }
      expect((screen.getByLabelText("Nominal length (cm)") as HTMLInputElement).value)
        .toBe(length);
      expect((screen.getByLabelText("Nominal width (cm)") as HTMLInputElement).value)
        .toBe(width);
    }
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("recognizes standard dimensions and returns to Custom after manual changes", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Add package/i }));
    fireEvent.click(
      await screen.findByRole("tab", { name: /Dimensions/ })
    );
    const size = screen.getByLabelText("Nominal polybag size");
    const length = screen.getByLabelText("Nominal length (cm)");
    const width = screen.getByLabelText("Nominal width (cm)");

    fireEvent.change(length, { target: { value: "30.48" } });
    fireEvent.change(width, { target: { value: "25.4" } });
    expect((size as HTMLSelectElement).value).toBe("10x12");

    fireEvent.change(width, { target: { value: "25.5" } });
    expect((size as HTMLSelectElement).value).toBe("");

    fireEvent.change(width, { target: { value: "25.4" } });
    expect((size as HTMLSelectElement).value).toBe("10x12");
  });

  it("requires styled confirmation before replacing manually entered bag measurements", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Add package/i }));
    fireEvent.click(await screen.findByText("Advanced configuration"));
    fireEvent.change(screen.getByLabelText("Usable opening width (cm)"), {
      target: { value: "12" },
    });
    fireEvent.change(await screen.findByLabelText("Nominal polybag size"), {
      target: { value: "10x12" },
    });

    expect(
      screen.getByRole("alertdialog", { name: "Replace saved package values?" })
    ).toBeTruthy();
    expect((screen.getByLabelText("Usable opening width (cm)") as HTMLInputElement).value)
      .toBe("12");
    fireEvent.click(screen.getByRole("button", { name: "Replace values" }));
    expect((screen.getByLabelText("Usable opening width (cm)") as HTMLInputElement).value)
      .toBe("22");
  });

  it("keeps carton and polybag drafts separate and saves incomplete boxes inactive", async () => {
    vi.mocked(createShippingPackagingProfile).mockResolvedValue(profile);
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Add package/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Corrugated Box" }));

    expect(screen.getByText("Corrugated box · Free size / Custom dimensions"))
      .toBeTruthy();
    expect(screen.getByLabelText("Internal height (cm)")).toBeTruthy();
    expect(screen.queryByLabelText("Nominal length (cm)")).toBeNull();
    fireEvent.change(screen.getByLabelText("Internal length (cm)"), {
      target: { value: "25" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Packaging Polybag" }));
    expect((screen.getByLabelText("Nominal length (cm)") as HTMLInputElement).value)
      .toBe("20.32");
    fireEvent.click(screen.getByRole("button", { name: "Corrugated Box" }));
    expect((screen.getByLabelText("Internal length (cm)") as HTMLInputElement).value)
      .toBe("25");

    saveDraft();
    await waitFor(() => {
      expect(createShippingPackagingProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "carton",
          geometry: "rigid",
          isActive: false,
          emptyPackagingWeightGrams: undefined,
          internalDimensionsCm: expect.objectContaining({ lengthCm: 25 }),
        })
      );
    });
  });

  it("preserves fractional gram input and synchronizes selectable packing classes", async () => {
    vi.mocked(createShippingPackagingProfile).mockResolvedValue(profile);
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Add package/i }));
    fireEvent.change(await screen.findByLabelText("Empty packaging weight (g)"), {
      target: { value: "0.5" },
    });
    fireEvent.click(screen.getByLabelText("Medium"));
    expect((screen.getByLabelText("Medium") as HTMLInputElement).checked).toBe(true);

    saveDraft();
    await waitFor(() => {
      expect(createShippingPackagingProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          emptyPackagingWeightGrams: 0.5,
          compatiblePackingClasses: ["medium"],
        })
      );
    });
  });

  it("initializes from saved dimensions rather than a mismatched preset label", async () => {
    const savedBag: ShippingPackagingProfile = {
      ...profile,
      code: "LEGACY-BAG",
      name: "Saved legacy envelope",
      type: "courier_bag",
      geometry: "flexible_bag",
      nominalSizePresetKey: "8x12",
      nominalDimensionsCm: { lengthCm: 30.48, widthCm: 20.32 },
      flexibleBagConstraints: {
        usableOpeningWidthCm: 18,
        usableBagLengthCm: 28,
        sealingAllowanceCm: 2,
        maximumFillThicknessCm: 3,
        maximumGirthCm: 80,
        externalDimensionAllowanceCm: {
          lengthCm: 1,
          widthCm: 1,
          heightCm: 0.5,
        },
      },
    };
    vi.mocked(getShippingPackagingProfiles).mockResolvedValue({
      records: [savedBag],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });

    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));

    expect((screen.getByLabelText("Nominal polybag size") as HTMLSelectElement).value)
      .toBe("");
    expect(
      Array.from(
        (screen.getByLabelText("Nominal polybag size") as HTMLSelectElement)
          .options
      ).map((option) => option.value)
    ).toEqual(["", "6x8", "10x12", "12x16", "16x20"]);
    expect((screen.getByLabelText("Nominal length (cm)") as HTMLInputElement).value)
      .toBe("30.48");
    expect((screen.getByLabelText("Usable opening width (cm)") as HTMLInputElement).value)
      .toBe("18");
  });

  it("offers unarchive for archived profiles without activating them", async () => {
    const archivedProfile: ShippingPackagingProfile = {
      ...profile,
      status: "archived",
      archivedAt: "2026-01-01T00:00:00.000Z",
      isActive: false,
    };
    vi.mocked(getShippingPackagingProfiles).mockResolvedValue({
      records: [archivedProfile],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(unarchiveShippingPackagingProfile).mockResolvedValue({
      ...archivedProfile,
      status: "verified_inactive",
      archivedAt: null,
      isActive: false,
    });
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "Unarchive" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Unarchive profile" })
    );

    await waitFor(() =>
      expect(unarchiveShippingPackagingProfile).toHaveBeenCalledWith(
        archivedProfile._id
      )
    );
  });

  it("saves a verified polybag without creating a default assignment", async () => {
    const verifiedBag: ShippingPackagingProfile = {
      ...profile,
      code: "BAG-6X8",
      name: "Verified 6 × 8 polybag",
      type: "courier_bag",
      geometry: "flexible_bag",
      nominalSizePresetKey: "6x8",
      nominalDimensionsCm: { lengthCm: 20.32, widthCm: 15.24 },
      flexibleBagConstraints: {
        usableOpeningWidthCm: 12,
        usableBagLengthCm: 18,
        sealingAllowanceCm: 1,
        maximumFillThicknessCm: 2,
        maximumGirthCm: 60,
        externalDimensionAllowanceCm: {
          lengthCm: 1,
          widthCm: 1,
          heightCm: 0.5,
        },
      },
      verificationStatus: "verified",
      isVerified: true,
    };
    vi.mocked(getShippingPackagingProfiles).mockResolvedValue({
      records: [verifiedBag],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(updateShippingPackagingProfile).mockResolvedValue(verifiedBag);
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(updateShippingPackagingProfile).toHaveBeenCalledWith(
        "profile-1",
        expect.objectContaining({
          nominalSizePresetKey: "6x8",
          expectedRevision: 2,
        })
      );
    });
  });

});
