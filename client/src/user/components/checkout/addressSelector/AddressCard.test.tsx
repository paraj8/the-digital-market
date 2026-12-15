import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import AddressCard from "./AddressCard";

const address = {
  _id: "address-1",
  fullName: "Customer",
  phone: "9000000000",
  addressLine1: "1 Market Road",
  city: "Kolkata",
  state: "West Bengal",
  postalCode: "700012",
  country: "India",
};

afterEach(cleanup);

describe("AddressCard", () => {
  it("announces and visibly marks the selected address", () => {
    render(
      <AddressCard
        address={address}
        selected
        onSelect={vi.fn()}
      />
    );

    expect(screen.getByRole("button").getAttribute("aria-pressed")).toBe(
      "true"
    );
    expect(screen.getByText("Selected")).toBeTruthy();
  });

  it("selects the chosen saved address", () => {
    const onSelect = vi.fn();
    render(
      <AddressCard
        address={address}
        selected={false}
        onSelect={onSelect}
      />
    );

    fireEvent.click(screen.getByRole("button"));
    expect(onSelect).toHaveBeenCalledWith("address-1");
  });
});
