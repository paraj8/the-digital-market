import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Product } from "../../../../../shared/types/product";
import ProductForm from "./ProductForm";

vi.mock("../../../../api/shippingPackagingProfileApi", () => ({
  getShippingPackagingProfiles: vi.fn().mockResolvedValue({ records: [] }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const renderForm = (
  props: Partial<React.ComponentProps<typeof ProductForm>> = {}
) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <ProductForm
          mode="create"
          categories={[{ _id: "cat1", name: "Category" }]}
          onSubmit={onSubmit}
          onClose={vi.fn()}
          {...props}
        />
      </QueryClientProvider>
    </MemoryRouter>
  );
  return { onSubmit };
};

const fillGeneral = () => {
  fireEvent.change(screen.getByPlaceholderText("Enter product title"), {
    target: { value: "Test product" },
  });
  fireEvent.click(screen.getByRole("combobox", { name: "Category" }));
  fireEvent.click(screen.getByRole("option", { name: "Category" }));
};

describe("ProductForm", () => {
  it("preserves entered pricing while switching tabs", () => {
    renderForm();
    fireEvent.click(screen.getByRole("tab", { name: /Pricing/ }));
    fireEvent.change(document.querySelector('input[name="price"]')!, {
      target: { value: "25" },
    });

    fireEvent.click(screen.getByRole("tab", { name: /General/ }));
    fireEvent.click(screen.getByRole("tab", { name: /Pricing/ }));

    expect(
      (document.querySelector('input[name="price"]') as HTMLInputElement).value
    ).toBe("25");
  });

  it("creates a digital product from the tabbed editor", () => {
    const { onSubmit } = renderForm();
    fillGeneral();
    fireEvent.click(screen.getByRole("tab", { name: /Tax & More/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Digital product" }));
    fireEvent.click(screen.getByRole("button", { name: "Create Product" }));

    expect(onSubmit).toHaveBeenCalled();
    expect(onSubmit.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        title: "Test product",
        category: "cat1",
        isDigital: true,
      })
    );
  });

  it("updates an existing product and keeps the edit workflow", () => {
    const product = {
      _id: "product1",
      title: "Existing product",
      sku: "SKU-1",
      category: "cat1",
      isDigital: true,
      isActive: true,
      isFeatured: false,
      images: [],
      tags: [],
      variants: [],
      hasVariants: false,
      price: 10,
      costPrice: 0,
      salePrice: 0,
      gstRate: 18,
      gstIncluded: true,
      inventoryMode: "legacy",
      stock: 0,
    } as unknown as Product;
    const { onSubmit } = renderForm({
      mode: "edit",
      product,
    });

    fireEvent.click(screen.getByRole("tab", { name: /Pricing/ }));
    fireEvent.change(document.querySelector('input[name="price"]')!, {
      target: { value: "30" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Product" }));

    expect(onSubmit).toHaveBeenCalled();
    expect(onSubmit.mock.calls[0][0]).toEqual(
      expect.objectContaining({ title: "Existing product", price: 30 })
    );
  });

  it("clears stale warehouse assignments when switching to product-level inventory", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const product = {
      _id: "warehouse-product",
      title: "Warehouse product",
      sku: "WAREHOUSE-1",
      category: "cat1",
      isDigital: false,
      isActive: true,
      isFeatured: false,
      images: [],
      tags: [],
      variants: [],
      hasVariants: false,
      weight: 0.25,
      weightUnit: "kg",
      length: 10,
      width: 10,
      height: 10,
      packagingType: "carton",
      shippingChargeType: "charge",
      inventoryMode: "warehouse",
      stock: 0,
      legacyStock: 3,
      warehouseInventory: [{
        warehouseId: "warehouse-1",
        variantId: null,
        quantity: 5,
        initialQuantity: 5,
      }],
      price: 10,
      costPrice: 0,
      salePrice: 0,
      gstRate: 18,
      gstIncluded: true,
    } as unknown as Product;
    const { onSubmit } = renderForm({
      mode: "edit",
      product,
      warehouses: [{
        _id: "warehouse-1",
        name: "Test warehouse",
        code: "TEST",
        contactPerson: "Test",
        phone: "555-0100",
        email: "",
        addressLine1: "1 Test Street",
        addressLine2: "",
        city: "Test City",
        state: "Test State",
        postalCode: "361001",
        country: "India",
        isActive: true,
        createdAt: "",
        updatedAt: "",
      }],
    });

    fireEvent.click(screen.getByRole("tab", { name: /Inventory/ }));
    fireEvent.change(document.querySelector('select[name="inventoryMode"]')!, {
      target: { value: "legacy" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Update Product" }));

    expect(onSubmit).toHaveBeenCalled();
    expect(onSubmit.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        inventoryMode: "legacy",
        warehouseInventory: [],
        stock: 5,
        shippingChargeType: "charge",
        packagingType: "carton",
      })
    );
  });

  it("navigates to the first invalid tab", () => {
    renderForm();
    fillGeneral();
    fireEvent.click(screen.getByRole("button", { name: "Create Product" }));

    expect(
      screen.getByRole("tab", { name: /Shipping/ }).getAttribute("aria-selected")
    ).toBe("true");
    expect(screen.getByRole("alert").textContent).toContain(
      "Physical products require a positive weight"
    );
  });

  it("maps backend packing-rule errors to the shipping tab", async () => {
    const onSubmit = vi.fn().mockRejectedValue(
      new Error(
        "Compatible-class consolidation requires an explicit compatibility class."
      )
    );
    renderForm({ onSubmit });
    fillGeneral();
    fireEvent.click(screen.getByRole("tab", { name: /Tax & More/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Digital product" }));
    fireEvent.click(screen.getByRole("button", { name: "Create Product" }));

    await waitFor(() =>
      expect(
        screen.getByRole("tab", { name: /Shipping/ }).getAttribute(
          "aria-selected"
        )
      ).toBe("true")
    );
    expect(
      screen
        .getAllByRole("alert")
        .some((element) =>
          element.textContent?.includes("Compatible-class consolidation")
        )
    ).toBe(true);
    expect(
      screen.getByTestId("packing-rules").getAttribute("class")
    ).toContain("border-red");
  });

  it("does not infer grams from legacy weight metadata", () => {
    const product = {
      _id: "legacy-weight",
      title: "Legacy weight",
      sku: "LEGACY",
      category: "cat1",
      isDigital: false,
      isActive: true,
      isFeatured: false,
      images: [],
      tags: [],
      variants: [],
      hasVariants: false,
      weight: 600,
      weightUnit: undefined,
      length: 10,
      width: 10,
      height: 10,
      inventoryMode: "legacy",
      stock: 0,
      price: 10,
      costPrice: 0,
      salePrice: 0,
      gstRate: 18,
      gstIncluded: true,
    } as unknown as Product;
    renderForm({ mode: "edit", product });

    fireEvent.click(screen.getByRole("tab", { name: /Shipping/ }));

    expect(
      (document.querySelector(
        'input[name="weightInGrams"]'
      ) as HTMLInputElement).value
    ).toBe("");
    expect(screen.getByRole("alert").textContent).toContain(
      "Legacy weight unit metadata is missing"
    );
  });

  it("restores persisted packaging type and packing-rule values", () => {
    const product = {
      _id: "shipping-roundtrip",
      title: "Shipping round-trip",
      sku: "SHIPPING-ROUNDTRIP",
      category: "cat1",
      isDigital: false,
      isActive: true,
      isFeatured: false,
      images: [],
      tags: [],
      variants: [],
      hasVariants: false,
      weight: 0.099,
      weightUnit: "kg",
      length: 16,
      width: 14,
      height: 2,
      shippingClass: "light",
      packagingType: "envelope",
      shippingChargeType: "charge",
      packingPolicy: {
        consolidationMode: "combine",
        combineWithOthers: true,
        requiresSeparatePackaging: false,
        compatibilityClass: null,
        rotationPolicy: "fixed",
        stackingAllowed: true,
        maxStackLoadKg: 5,
        measurementBasis: "sellable_unit_excluding_outer_packaging",
      },
      inventoryMode: "legacy",
      stock: 0,
      price: 10,
      costPrice: 0,
      salePrice: 0,
      gstRate: 18,
      gstIncluded: true,
    } as unknown as Product;
    renderForm({ mode: "edit", product });

    fireEvent.click(screen.getByRole("tab", { name: /Shipping/ }));

    expect(
      (document.querySelector(
        'input[name="packagingType"][value="envelope"]'
      ) as HTMLInputElement).checked
    ).toBe(true);
    expect(
      (document.querySelector(
        'select[name="shippingChargeType"]'
      ) as HTMLSelectElement).value
    ).toBe("charge");
  });
});
