import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import SearchableCategorySelect from "./SearchableCategorySelect";

afterEach(cleanup);

const categories = [
  { _id: "alpha", name: "Alpha" },
  { _id: "beta", name: "Beta Category" },
];

describe("SearchableCategorySelect", () => {
  it("filters categories and returns the selected category ID", () => {
    const onChange = vi.fn();
    render(
      <SearchableCategorySelect
        categories={categories}
        value="alpha"
        onChange={onChange}
      />
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Category" }));
    fireEvent.change(
      screen.getByRole("combobox", { name: "Search categories" }),
      { target: { value: "beta" } }
    );

    expect(screen.queryByRole("option", { name: "Alpha" })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: "Beta Category" }));

    expect(onChange).toHaveBeenCalledWith("beta");
    expect(screen.queryByRole("listbox", { name: "Categories" })).toBeNull();
  });

  it("supports keyboard selection and Escape dismissal", () => {
    const onChange = vi.fn();
    render(
      <SearchableCategorySelect
        categories={categories}
        value="alpha"
        onChange={onChange}
      />
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Category" }));
    const search = screen.getByRole("combobox", {
      name: "Search categories",
    });
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith("beta");

    fireEvent.click(screen.getByRole("combobox", { name: "Category" }));
    fireEvent.keyDown(
      screen.getByRole("combobox", { name: "Search categories" }),
      { key: "Escape" }
    );
    expect(screen.queryByRole("listbox", { name: "Categories" })).toBeNull();
  });

  it("shows an empty state for unmatched categories", () => {
    render(
      <SearchableCategorySelect
        categories={categories}
        value=""
        onChange={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("combobox", { name: "Category" }));
    fireEvent.change(
      screen.getByRole("combobox", { name: "Search categories" }),
      { target: { value: "missing" } }
    );

    expect(screen.getByText("No categories found.")).toBeTruthy();
  });
});
