import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PackingRulesFields from "./PackingRulesFields";
import defaultPackingPolicy from "./packingPolicyDefaults";
import type { AdminPackingPolicy } from "./types";

afterEach(() => cleanup());

const StatefulPackingRulesFields = ({
  onChange,
}: {
  onChange: (policy: AdminPackingPolicy) => void;
}) => {
  const [policy, setPolicy] = useState<AdminPackingPolicy>(
    defaultPackingPolicy
  );
  return (
    <PackingRulesFields
      policy={policy}
      onChange={(nextPolicy) => {
        setPolicy(nextPolicy);
        onChange(nextPolicy);
      }}
    />
  );
};

describe("PackingRulesFields", () => {
  it("defaults to combined packaging and requires explicit verification", () => {
    render(
      <PackingRulesFields
        policy={defaultPackingPolicy}
        onChange={vi.fn()}
      />
    );

    expect(
      screen.queryByRole("combobox", { name: "Packing consolidation" })
    ).toBeNull();
    expect(
      screen.queryByRole("textbox", { name: "Compatibility class" })
    ).toBeNull();
    expect(
      (
        screen.getByLabelText(
          /I have physically verified these packing rules/
        ) as HTMLInputElement
      ).checked
    ).toBe(false);
  });

  it("keeps rotation and stacking controls without exposing compatibility-class controls", () => {
    const onChange = vi.fn();
    render(
      <StatefulPackingRulesFields onChange={onChange} />
    );

    fireEvent.change(
      screen.getByLabelText("Permitted rotation"),
      { target: { value: "base" } }
    );
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ rotationPolicy: "base" })
    );
    expect(
      screen.queryByRole("combobox", { name: "Packing consolidation" })
    ).toBeNull();
    expect(
      screen.queryByRole("textbox", { name: "Compatibility class" })
    ).toBeNull();
    fireEvent.click(
      screen.getByLabelText(/I have physically verified these packing rules/)
    );
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ verifyPackingRules: true })
    );
  });

  it("requires explicit confirmation before converting a legacy compatibility rule", () => {
    const onChange = vi.fn();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(
      <PackingRulesFields
        policy={{
          ...defaultPackingPolicy,
          consolidationMode: "compatible_class",
          compatibilityClass: "poly",
          measurementBasisConfirmed: true,
        }}
        onChange={onChange}
      />
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Review and convert legacy rule",
      })
    );

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        consolidationMode: "combine",
        combineWithOthers: true,
        requiresSeparatePackaging: false,
        compatibilityClass: null,
      })
    );
  });
});
