import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import AdminProductsPage from "./AdminProductsPage";

vi.mock("../../hooks/useAdminProduct", () => ({
  useAdminProduct: () => ({
    data: undefined,
    isLoading: false,
    isError: false,
    error: null,
  }),
}));

vi.mock("../../../user/features/products/hooks/useProducts", () => ({
  useProducts: () => ({ data: { data: [] }, isLoading: false, isError: false }),
}));

vi.mock("../../../user/features/categories/hooks/useCategories", () => ({
  useCategories: () => ({ data: [] }),
}));

vi.mock("../../hooks/useAdminProductMutations", () => ({
  useCreateProduct: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useDeleteProduct: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateProduct: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));

vi.mock("../../hooks/useAdminWarehouses", () => ({
  useAllActiveAdminWarehouses: () => ({
    data: [],
    isLoading: false,
    isError: false,
  }),
}));

vi.mock("./components/ShippingPackagingProfilesPanel", () => ({
  default: ({
    isProductEditorOpen,
    assignedProfileCode,
    onOpenAssignedProducts,
    onCloseAssignedProducts,
    onOpenProductEditor,
  }: {
    isProductEditorOpen: boolean;
    assignedProfileCode: string | null;
    onOpenAssignedProducts: (profileCode: string) => void;
    onCloseAssignedProducts: () => void;
    onOpenProductEditor: (productId: string) => void;
  }) => (
    <section>
      <button onClick={() => onOpenAssignedProducts("SMALL-BOX")}>
        View assigned products
      </button>
      {assignedProfileCode && !isProductEditorOpen && (
        <div role="dialog">
          <span>Assigned profile {assignedProfileCode}</span>
          <button onClick={() => onOpenProductEditor("product-1")}>
            Edit assigned product
          </button>
          <button onClick={onCloseAssignedProducts}>
            Close assigned products
          </button>
        </div>
      )}
    </section>
  ),
}));

vi.mock("./components/ShippingMeasurementsPanel", () => ({
  default: ({
    onOpenProductEditor,
  }: {
    onOpenProductEditor: (productId: string) => void;
  }) => (
    <button onClick={() => onOpenProductEditor("measurement-product")}>
      Edit measurement product
    </button>
  ),
}));

vi.mock("./components/ShippingReadinessPanel", () => ({
  default: () => <div>Shipping readiness content</div>,
}));

vi.mock("./components/productEditor/ProductFormModal", () => ({
  default: ({
    isOpen,
    onClose,
  }: {
    isOpen: boolean;
    onClose: () => void;
  }) =>
    isOpen ? (
      <div role="dialog" aria-label="Product editor">
        <button onClick={onClose}>Close editor</button>
      </div>
    ) : null,
}));

function LocationProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <output data-testid="location">
      {location.pathname}
      {location.search}
      <button onClick={() => navigate(-1)}>Back</button>
      <button onClick={() => navigate(1)}>Forward</button>
    </output>
  );
}

function renderPage(initialUrl: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialUrl]}>
        <Routes>
          <Route
            path="/admin/products"
            element={
              <>
                <AdminProductsPage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(cleanup);

describe("AdminProductsPage navigation", () => {
  it("returns from the assigned-product editor to its profile modal and keeps tabs usable", () => {
    renderPage("/admin/products?section=shipping-packaging");

    fireEvent.click(
      screen.getByRole("button", { name: "View assigned products" })
    );
    expect(screen.getByText("Assigned profile SMALL-BOX")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Edit assigned product" })
    );
    expect(screen.getByRole("dialog", { name: "Product editor" })).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toContain(
      "assignments=SMALL-BOX"
    );
    expect(screen.getByTestId("location").textContent).toContain(
      "edit=product-1"
    );

    fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
    expect(screen.getByText("Assigned profile SMALL-BOX")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Product editor" })).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Close assigned products" })
    );
    for (const [label, expectedSection] of [
      ["Shipping Overview", "shipping-readiness"],
      ["Packaging Profiles", "shipping-packaging"],
      ["Products", "products"],
      ["Shipping Measurements", "shipping-measurements"],
    ]) {
      fireEvent.click(screen.getByRole("tab", { name: label }));
      expect(screen.getByTestId("location").textContent).toContain(
        `section=${expectedSection}`
      );
      expect(
        screen.getByRole("tab", { name: label }).getAttribute("aria-selected")
      ).toBe("true");
    }
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("tab", { name: "Products" }).getAttribute("aria-selected")).toBe(
      "true"
    );
    fireEvent.click(screen.getByRole("button", { name: "Forward" }));
    expect(
      screen.getByRole("tab", { name: "Shipping Measurements" }).getAttribute(
        "aria-selected"
      )
    ).toBe("true");
  });

  it("returns an editor opened from Shipping Measurements to that section", () => {
    renderPage("/admin/products?section=shipping-measurements");

    fireEvent.click(
      screen.getByRole("button", { name: "Edit measurement product" })
    );
    expect(screen.getByRole("dialog", { name: "Product editor" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close editor" }));

    expect(screen.getByRole("tab", { name: "Shipping Measurements" }).getAttribute("aria-selected")).toBe(
      "true"
    );
  });

  it("uses Products as the fallback for a direct editor URL", () => {
    renderPage("/admin/products?edit=direct-product");

    expect(screen.getByRole("dialog", { name: "Product editor" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
    expect(screen.getByRole("tab", { name: "Products" }).getAttribute("aria-selected")).toBe(
      "true"
    );
  });
});
