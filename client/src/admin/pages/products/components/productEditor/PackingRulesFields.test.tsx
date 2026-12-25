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
      (
        screen.getByTestId("packing-rules").querySelector(
          '[aria-label="Packing consolidation"]'
        ) as HTMLSelectElement
      )
        .value
    ).toBe("combine");
    expect(
      screen.getByText(/Ordinary eligible products combine/)
    ).toBeTruthy();
    expect(
      (
        screen.getByLabelText(
          /I have physically verified these packing rules/
        ) as HTMLInputElement
      ).checked
    ).toBe(false);
  });

  it("requires a class and sellable-unit basis before compatible rules can be verified", () => {
    const onChange = vi.fn();
    render(
      <StatefulPackingRulesFields onChange={onChange} />
    );

    fireEvent.change(
      screen
        .getByTestId("packing-rules")
        .querySelector('[aria-label="Packing consolidation"]') as Element,
      {
      target: { value: "compatible_class" },
      }
    );
    expect(screen.getAllByLabelText("Compatibility class")).toHaveLength(1);
    expect(
      screen.getByText(/complete sellable unit and exclude the outer courier package/)
    ).toBeTruthy();
    fireEvent.click(
      screen.getByLabelText(/I have physically verified these packing rules/)
    );
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ verifyPackingRules: true })
    );
  });
});
