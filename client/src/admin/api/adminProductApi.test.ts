import { describe, expect, it } from "vitest";

import { buildAdminProductFormData } from "./adminProductApi";

describe("buildAdminProductFormData", () => {
  it("serializes physical isDigital as the supported string false", () => {
    const data = buildAdminProductFormData({ isDigital: false });
    expect(data.get("isDigital")).toBe("false");
  });

  it("serializes digital isDigital as the supported string true", () => {
    const data = buildAdminProductFormData({ isDigital: true });
    expect(data.get("isDigital")).toBe("true");
  });

  it("omits undefined and null fields without overwriting existing values", () => {
    const data = buildAdminProductFormData({
      title: "Updated",
      isDigital: undefined,
      weight: null,
    });
    expect(data.get("title")).toBe("Updated");
    expect(data.has("isDigital")).toBe(false);
    expect(data.has("weight")).toBe(false);
  });

  it("serializes tags as a JSON array of strings for the existing API contract", () => {
    const data = buildAdminProductFormData({
      tags: ["phone", "laptop", "courier bags"],
    });
    expect(JSON.parse(String(data.get("tags")))).toEqual([
      "phone",
      "laptop",
      "courier bags",
    ]);
  });
});
