import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import FilterDropdown from "./FilterDropdown";

afterEach(cleanup);

function renderFilter(onApply = vi.fn()) {
  return {
    onApply,
    ...render(
      <MemoryRouter>
        <FilterDropdown
          title="Categories"
          items={["Kitchen", "Garden"]}
          selected={[]}
          getLabel={(item) => item}
          getValue={(item) => item}
          onApply={onApply}
        />
      </MemoryRouter>
    ),
  };
}

describe("FilterDropdown", () => {
  it("keeps the popover open for internal selection and applies the selection", () => {
    const onApply = vi.fn();
    renderFilter(onApply);

    fireEvent.click(screen.getByRole("button", { name: /Categories/ }));
    fireEvent.click(screen.getByRole("button", { name: "Garden" }));

    expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect(onApply).toHaveBeenCalledWith(["Garden"]);
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
  });

  it("dismisses on outside pointer interaction", () => {
    renderFilter();
    fireEvent.click(screen.getByRole("button", { name: /Categories/ }));
    fireEvent.pointerDown(document.body, { pointerType: "mouse" });

    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
  });
});
