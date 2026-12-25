import { describe, expect, it } from "vitest";

import {
  formatCentimeters,
  formatCurrencyAmount,
  formatInrAmount,
  formatPackageWeight,
  formatOrderReference,
  formatStatusLabel,
} from "./orderFormatters";

describe("order formatters", () => {
  it("uses a consistent human-readable order reference", () => {
    expect(formatOrderReference("695f1234567890abcdef82780fd4"))
      .toBe("#82780FD4");
  });
  it("renders readable status labels and INR amounts", () => {
    expect(formatStatusLabel("booking_unknown")).toBe(
      "Shipment confirmation required"
    );
    expect(formatStatusLabel("cancellation_unknown")).toBe(
      "Cancellation confirmation required"
    );
    expect(formatStatusLabel("deducted")).toBe("Stock allocated");
    expect(formatInrAmount(1234.5)).toBe("₹1,234.50");
  });

  it("avoids floating-point package measurements in display values", () => {
    expect(formatPackageWeight(0.149)).toBe("149 g");
    expect(formatPackageWeight(0.14900000000000002)).toBe("149 g");
    expect(formatPackageWeight(1.234)).toBe("1.23 kg");
    expect(formatCentimeters(12.300000000000001)).toBe("12.3");
  });

  it("formats provider costs with their recorded currency", () => {
    expect(formatCurrencyAmount(39.07, "INR")).toBe("₹39.07");
    expect(formatCurrencyAmount(39, null)).toBe("₹39.00");
  });
});
