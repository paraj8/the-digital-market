import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { ChangeEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ShippingFields from "./ShippingFields";

afterEach(cleanup);

describe("ShippingFields weight units", () => {
  it("displays stored 0.2 kg as 200 g and reports edited grams unchanged", () => {
    const onChange = vi.fn();
    render(
      <ShippingFields
        form={{ weight: 0.2, weightInGrams: 200 }}
        onChange={onChange}
      />
    );

    const weight = screen.getAllByRole("spinbutton")[0];
    expect(weight instanceof HTMLInputElement).toBe(true);
    expect((weight as HTMLInputElement).value).toBe("200");
    fireEvent.change(weight, { target: { value: "250" } });
    expect(onChange.mock.calls[0][0].target).toMatchObject({
      name: "weightInGrams",
      value: "250",
    });
  });

  it("offers packaging type without exposing a profile or package-size selector", () => {
    const onChange = vi.fn();
    render(
      <ShippingFields
        form={{ packagingType: "envelope" }}
        onChange={onChange}
      />
    );

    expect(
      (screen.getByRole("radio", { name: /Packaging Polybag/i }) as HTMLInputElement)
        .checked
    ).toBe(true);
    expect(
      (screen.getByRole("radio", { name: /Corrugated Box/i }) as HTMLInputElement)
        .checked
    ).toBe(false);
    expect(screen.queryByLabelText(/packaging profile|package size/i)).toBeNull();
  });

  it("uses the canonical Light, Medium, and Heavy product classes", () => {
    const changedValue = vi.fn();
    const onChange = (
      event: ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >
    ) => changedValue({
      name: event.target.name,
      value: event.target.value,
    });
    render(
      <ShippingFields
        form={{ packagingType: "carton", shippingClass: "medium" }}
        onChange={onChange}
      />
    );

    const classSelector = screen.getByLabelText(
      "Packaging class"
    ) as HTMLSelectElement;
    expect(classSelector.value).toBe("medium");
    expect(
      Array.from(classSelector.options).map((option) => option.value)
    ).toEqual(["light", "medium", "heavy"]);

    fireEvent.change(classSelector, { target: { value: "heavy" } });
    expect(changedValue).toHaveBeenCalledWith({
      name: "shippingClass",
      value: "heavy",
    });
  });
});
