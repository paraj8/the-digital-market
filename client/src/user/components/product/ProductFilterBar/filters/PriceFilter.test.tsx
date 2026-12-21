import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import PriceFilter from "./PriceFilter";

afterEach(cleanup);

describe("PriceFilter", () => {
  it("remains open while interacting with the price controls", () => {
    render(
      <MemoryRouter>
        <PriceFilter
          min={0}
          max={1000}
          value={{}}
          onApply={vi.fn()}
        />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "Price" }));
    fireEvent.pointerDown(screen.getByText("Price Range"));

    expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
  });
});
