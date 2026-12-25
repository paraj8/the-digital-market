import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import ShippingPackagingProfilesPanel from "./ShippingPackagingProfilesPanel";
import {
  createShippingPackagingProfile,
  getShippingPackagingProfiles,
  updateShippingPackagingProfile,
  verifyShippingPackagingProfile,
  type ShippingPackagingProfile,
} from "../../../api/shippingPackagingProfileApi";

vi.mock("../../../api/shippingPackagingProfileApi", () => ({
  createShippingPackagingProfile: vi.fn(),
  getShippingPackagingProfiles: vi.fn(),
  updateShippingPackagingProfile: vi.fn(),
  verifyShippingPackagingProfile: vi.fn(),
  duplicateShippingPackagingProfile: vi.fn(),
  archiveShippingPackagingProfile: vi.fn(),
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
  revision: 2,
  verificationStatus: "unverified",
  verifiedAt: null,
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

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.mocked(getShippingPackagingProfiles).mockResolvedValue({
    records: [],
    pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
  });
});

describe("ShippingPackagingProfilesPanel", () => {
  it("creates a profile with gram-based tare and payload inputs and requires explicit verification", async () => {
    vi.mocked(createShippingPackagingProfile).mockResolvedValue(profile);
    vi.mocked(verifyShippingPackagingProfile).mockResolvedValue({
      ...profile,
      verificationStatus: "verified",
      verifiedAt: "2026-01-01T00:00:00.000Z",
    });
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Add package/i }));

    fireEvent.change(screen.getByLabelText("Profile code"), {
      target: { value: "small-box" },
    });
    fireEvent.change(screen.getByLabelText("Profile name"), {
      target: { value: "Small box" },
    });
    fireEvent.change(screen.getByLabelText("Empty packaging weight (g)"), {
      target: { value: "80" },
    });
    fireEvent.change(screen.getByLabelText("Maximum payload weight (g)"), {
      target: { value: "5000" },
    });
    fireEvent.change(screen.getByLabelText("Internal length (cm)"), {
      target: { value: "20" },
    });
    fireEvent.change(screen.getByLabelText("Internal width (cm)"), {
      target: { value: "15" },
    });
    fireEvent.change(screen.getByLabelText("Internal height (cm)"), {
      target: { value: "8" },
    });
    fireEvent.change(screen.getByLabelText("External length (cm)"), {
      target: { value: "22" },
    });
    fireEvent.change(screen.getByLabelText("External width (cm)"), {
      target: { value: "17" },
    });
    fireEvent.change(screen.getByLabelText("External height (cm)"), {
      target: { value: "10" },
    });
    const warehouseCheckbox = screen.getByRole("checkbox", {
      name: /North warehouse/,
    }) as HTMLInputElement;
    fireEvent.click(warehouseCheckbox);
    expect(warehouseCheckbox.checked).toBe(true);
    fireEvent.change(screen.getByLabelText("Compatible packing classes"), {
      target: { value: "polybag" },
    });
    fireEvent.submit(
      screen
        .getByRole("heading", { name: "Add package" })
        .closest("form") as HTMLFormElement
    );

    await waitFor(() => {
      expect(createShippingPackagingProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          code: "SMALL-BOX",
          emptyPackagingWeightGrams: 80,
          warehouseIds: ["warehouse-1"],
          compatiblePackingClasses: ["polybag"],
        })
      );
    });
    expect(
      (await screen.findByRole("status")).textContent
    ).toMatch(/Package SMALL-BOX saved/);
    expect(
      screen.getByRole("button", { name: "Verify physical profile" })
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Verify physical profile" })
    );
    await waitFor(() => {
      expect(verifyShippingPackagingProfile).toHaveBeenCalledWith(
        "profile-1",
        2
      );
    });
  });

  it("shows revision and status and applies profile filters to the paginated API", async () => {
    vi.mocked(getShippingPackagingProfiles).mockResolvedValue({
      records: [profile],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    renderPanel();

    expect(await screen.findByText(/Small box \(SMALL-BOX\)/)).toBeTruthy();
    expect(screen.getByText(/revision 2/)).toBeTruthy();
    expect(screen.getAllByText("Unverified").length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText("Profile status filter"), {
      target: { value: "inactive" },
    });
    await waitFor(() => {
      expect(getShippingPackagingProfiles).toHaveBeenCalledWith(
        expect.objectContaining({ status: "inactive", page: 1 })
      );
    });
  });

  it("requires verification before activation and exposes activation for verified profiles", async () => {
    vi.mocked(getShippingPackagingProfiles).mockResolvedValue({
      records: [profile],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    const { unmount } = renderPanel();

    const verificationRequiredButton = await screen.findByRole("button", {
      name: "Verify to activate",
    });
    expect((verificationRequiredButton as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Activate" })).toBeNull();
    unmount();

    const verifiedProfile = {
      ...profile,
      verificationStatus: "verified" as const,
      verifiedAt: "2026-01-01T00:00:00.000Z",
    };
    vi.mocked(getShippingPackagingProfiles).mockResolvedValue({
      records: [verifiedProfile],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.mocked(updateShippingPackagingProfile).mockResolvedValue({
      ...verifiedProfile,
      isActive: true,
    });
    renderPanel();

    fireEvent.click(await screen.findByRole("button", { name: "Activate" }));
    await waitFor(() => {
      expect(updateShippingPackagingProfile).toHaveBeenCalledWith(
        "profile-1",
        expect.objectContaining({ isActive: true, expectedRevision: 2 })
      );
    });
  });
});
