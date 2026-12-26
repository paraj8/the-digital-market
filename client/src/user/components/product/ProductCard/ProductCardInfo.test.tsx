import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { Product } from "../../../../shared/types/product";
import ProductCardInfo from "./ProductCardInfo";

afterEach(cleanup);

const createProduct = (overrides: Partial<Product> = {}) =>
  ({
    title: "Test product",
    brand: "Test brand",
    ratingsAverage: 4.7,
    ratingsCount: 0,
    variants: [],
    hasVariants: false,
    trackInventory: false,
    allowBackorder: false,
    stock: 5,
    ...overrides,
  }) as Product;

describe("ProductCardInfo", () => {
  it("keeps the default stars but hides the default rating text without reviews", () => {
    render(<ProductCardInfo product={createProduct()} />);

    const stars = screen.getByRole("img", {
      name: "4.5 out of 5 stars. Default score; not yet reviewed.",
    });
    expect(stars.querySelectorAll("[data-star-fill]")).toHaveLength(5);
    expect(
      screen.queryByText(/4\.5\/5|Default score|Default rating|Not yet reviewed/)
    ).toBeNull();
    expect(screen.getByText("In stock")).toBeTruthy();
  });

  it("shows only the stars for products with genuine reviews", () => {
    render(
      <ProductCardInfo
        product={createProduct({
          hasVariants: true,
          ratingsCount: 3,
          variants: [
            {
              attributes: {},
              sku: "TEST-1",
              costPrice: 1,
              price: 2,
              salePrice: 0,
              stock: 1,
              isActive: true,
            },
          ],
        })}
      />
    );

    expect(
      screen.getByRole("img", { name: "4.7 out of 5 stars; 3 reviews" })
    ).toBeTruthy();
    expect(screen.queryByText("4.7/5 · 3 reviews")).toBeNull();
    expect(screen.getByText("Options available")).toBeTruthy();
  });
});
