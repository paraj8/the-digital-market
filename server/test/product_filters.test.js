const test = require("node:test");
const assert = require("node:assert/strict");

const { buildProductFilters } = require(
  "../src/modules/products/products_service"
);

test("multiple brands use OR semantics, including repeated query values", () => {
  const { filters } = buildProductFilters({
    brand: ["Samsung,Apple", "Xiaomi, Samsung"],
  });

  assert.deepEqual(filters.brand, {
    $in: ["Samsung", "Apple", "Xiaomi"],
  });
});

test("multiple categories use ObjectId membership semantics", () => {
  const firstCategory = "65a000000000000000000001";
  const secondCategory = "65a000000000000000000002";
  const { filters, categoryIds } = buildProductFilters({
    category: `${firstCategory},${secondCategory}`,
  });

  assert.deepEqual(
    filters.category.$in.map(String),
    [firstCategory, secondCategory]
  );
  assert.equal(categoryIds.length, 2);
});

test("different filter groups compose as AND conditions", () => {
  const firstCategory = "65a000000000000000000001";
  const secondCategory = "65a000000000000000000002";
  const { filters } = buildProductFilters({
    search: "phone",
    brand: "Samsung,Apple",
    category: `${firstCategory},${secondCategory}`,
    rating: "4,3",
    minPrice: "100",
    maxPrice: "500",
    inStock: "true",
  });

  assert.deepEqual(filters.brand, {
    $in: ["Samsung", "Apple"],
  });
  assert.equal(filters.category.$in.length, 2);
  assert.deepEqual(filters.ratingsAverage, { $gte: 3 });
  assert.deepEqual(filters.price, { $gte: 100, $lte: 500 });
  assert.deepEqual(filters.$text, { $search: "phone" });
  assert.deepEqual(filters.stock, { $gt: 0 });
  assert.equal(filters.isActive, true);
});

test("empty values are ignored and invalid category IDs are rejected", () => {
  const { filters } = buildProductFilters({
    brand: " , ",
    category: ",,",
    rating: "not-a-rating",
    minPrice: "",
    maxPrice: "not-a-price",
  });

  assert.deepEqual(filters, {
    isActive: true,
    isDeleted: { $ne: true },
  });
  assert.throws(
    () => buildProductFilters({ category: "not-an-object-id" }),
    { statusCode: 400 }
  );
});
