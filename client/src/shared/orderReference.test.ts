import { describe, expect, it } from "vitest";
import { formatOrderReference } from "./orderReference";

describe("formatOrderReference", () => {
  it("formats MongoDB order IDs consistently", () => {
    expect(formatOrderReference("6b2eb36eb500cbf100e5cb77")).toBe("#00E5CB77");
  });

  it("does not substitute an internal ID", () => {
    expect(formatOrderReference(null)).toBe("N/A");
  });
});
