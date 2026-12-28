import { beforeEach, describe, expect, it, vi } from "vitest";

import { adminApi } from "../../api/axios";
import {
  buildAdminProductFormData,
  createProduct,
  updateProduct,
} from "./adminProductApi";

vi.mock("../../api/axios", () => ({
  adminApi: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}));

describe("buildAdminProductFormData", () => {
  beforeEach(() => vi.clearAllMocks());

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

  it("does not serialize stale warehouse assignments in product-level inventory mode", () => {
    const data = buildAdminProductFormData({
      inventoryMode: "legacy",
      warehouseInventory: [
        { warehouseId: "warehouse-1", quantity: 3 },
      ],
      legacyStock: 99,
      stock: 3,
    });
    expect(data.get("inventoryMode")).toBe("legacy");
    expect(data.get("stock")).toBe("3");
    expect(data.has("warehouseInventory")).toBe(false);
    expect(data.has("legacyStock")).toBe(false);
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

  it("serializes packaging type and ordered images at the multipart boundary", () => {
    const data = buildAdminProductFormData(
      { packagingType: "envelope" },
      [{ publicId: "primary", url: "/primary.png" }],
      [],
      ["existing:primary"]
    );
    expect(data.get("packagingType")).toBe("envelope");
    expect(JSON.parse(String(data.get("imageOrder")))).toEqual([
      "existing:primary",
    ]);
  });

  it("normalizes previously serialized tag arrays without adding another encoding layer", () => {
    const data = buildAdminProductFormData({
      tags: ['["gaming","controller"]', " accessories ", "GAMING"],
      variants: [{ sku: "SKU-RED", weightInGrams: 200 }],
    });
    expect(data.get("tags")).toBe(
      JSON.stringify(["gaming", "controller", "accessories"])
    );
    expect(JSON.parse(String(data.get("variants")))).toEqual([
      { sku: "SKU-RED", weightInGrams: 200 },
    ]);
  });

  it("uses the create and edit endpoints with product and variant form data", async () => {
    const product = { _id: "product-1", title: "Game controller" };
    const createResponse = { success: true, data: product };
    const updateResponse = { success: true, data: { ...product, title: "Updated controller" } };
    vi.mocked(adminApi.post).mockResolvedValue({ data: createResponse });
    vi.mocked(adminApi.put).mockResolvedValue({ data: updateResponse });

    const createData = buildAdminProductFormData({
      title: product.title,
      weightInGrams: 200,
      tags: ["gaming", "controller"],
      variants: [{ sku: "CTRL-RED", weightInGrams: 200 }],
    });
    const updateData = buildAdminProductFormData({
      title: "Updated controller",
      weightInGrams: 200,
      tags: ["gaming", "controller"],
      variants: [{ _id: "variant-1", sku: "CTRL-RED", weightInGrams: 200 }],
    });

    await expect(createProduct(createData)).resolves.toEqual(product);
    await expect(updateProduct(product._id, updateData)).resolves.toEqual(
      updateResponse.data
    );
    expect(adminApi.post).toHaveBeenCalledWith("/admin/products", createData);
    expect(adminApi.put).toHaveBeenCalledWith(
      `/admin/products/${product._id}`,
      updateData
    );
    expect(JSON.parse(String(updateData.get("variants")))[0]).toMatchObject({
      _id: "variant-1",
      weightInGrams: 200,
    });
  });
});
