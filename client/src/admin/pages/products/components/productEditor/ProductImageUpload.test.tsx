import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ProductImageUpload from "./ProductImageUpload";

describe("ProductImageUpload", () => {
  it("reorders images and reports the new primary image order", () => {
    const images = [
      { publicId: "first", url: "/first.png" },
      { publicId: "second", url: "/second.png" },
    ];
    const onChange = vi.fn();
    render(<ProductImageUpload existingImages={images} onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Move image 1 later" }));

    expect(onChange).toHaveBeenLastCalledWith(
      [],
      [images[1], images[0]],
      ["existing:second", "existing:first"]
    );
    expect(
      screen.getByAltText("Product image 1").getAttribute("src")
    ).toBe("/second.png");
  });
});
