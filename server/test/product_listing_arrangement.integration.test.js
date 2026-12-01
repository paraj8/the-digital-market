const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const Product = require("../src/modules/products/products_model");
const Category = require("../src/modules/categories/categories_model");
const ProductArrangement = require(
  "../src/modules/products/product_arrangement_model"
);
const ProductArrangementEntry = require(
  "../src/modules/products/product_arrangement_entry_model"
);
const productService = require(
  "../src/modules/products/products_service"
);
const productController = require(
  "../src/modules/products/products_controller"
);

const testUri = process.env.MONGO_TEST_URI;

const testDatabaseNameFromUri = (uri) => {
  try {
    return decodeURIComponent(
      new URL(uri).pathname.replace(/^\/+/, "").split("/")[0]
    );
  } catch {
    return "";
  }
};

const hasDedicatedTestDatabase =
  Boolean(testUri) &&
  /test/i.test(testDatabaseNameFromUri(testUri));

const makeProduct = ({
  suffix,
  category,
  date,
  price,
  isActive = true,
  ...overrides
}) => ({
  title: `Fixture ${suffix}`,
  slug: `fixture-${suffix}`.toLowerCase(),
  category,
  sku: `TST-${suffix}`.toUpperCase(),
  price,
  images: [],
  brand: "Fixture Brand",
  salePrice: 0,
  stock: 0,
  returnable: false,
  codAvailable: false,
  isDigital: false,
  isFeatured: false,
  ratingsAverage: 0,
  ratingsCount: 0,
  salesCount: 0,
  isActive,
  createdAt: new Date(date),
  updatedAt: new Date(date),
  ...overrides,
});

const productIds = (products) =>
  products.map((product) => String(product._id));

const callListingController = async (query) => {
  let statusCode;
  let responseBody;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  await productController.getAllProducts({ query }, res);
  return { statusCode, responseBody };
};

test(
  "public product listings honor arrangements and preserve existing filters",
  { skip: !testUri },
  async (t) => {
    assert.ok(
      hasDedicatedTestDatabase,
      "MONGO_TEST_URI must point to a database whose name contains 'test'."
    );

    const databaseName =
      `tdm_arrangement_test_${process.pid}_${Date.now()}`;
    await mongoose.connect(testUri, {
      dbName: databaseName,
      autoIndex: true,
    });

    try {
      await Promise.all([
        Product.init(),
        Category.init(),
        ProductArrangement.init(),
        ProductArrangementEntry.init(),
      ]);

      const suffix = `${process.pid}-${Date.now()}`;
      const [categoryA, categoryB, categoryMissing, categoryUninitialized] =
        await Category.create([
          {
            name: `Fixture A ${suffix}`,
            slug: `fixture-a-${suffix}`,
          },
          {
            name: `Fixture B ${suffix}`,
            slug: `fixture-b-${suffix}`,
          },
          {
            name: `Fixture Missing ${suffix}`,
            slug: `fixture-missing-${suffix}`,
          },
          {
            name: `Fixture Uninitialized ${suffix}`,
            slug: `fixture-uninitialized-${suffix}`,
          },
        ]);

      const [
        globalFirst,
        globalSecond,
        globalThird,
        globalFourth,
        globalInactive,
        globalMissingEntry,
        globalOtherCategory,
        filterTarget,
        missingScopeOld,
        missingScopeNew,
        uninitializedOld,
        uninitializedNew,
      ] = await Product.create([
        makeProduct({
          suffix: `first-${suffix}`,
          category: categoryA._id,
          date: "2024-01-01T00:00:00.000Z",
          price: 30,
          isFeatured: true,
          ratingsAverage: 4.1,
          salesCount: 7,
        }),
        makeProduct({
          suffix: `second-${suffix}`,
          category: categoryB._id,
          date: "2024-01-02T00:00:00.000Z",
          price: 10,
          ratingsAverage: 3.2,
          salesCount: 2,
        }),
        makeProduct({
          suffix: `third-${suffix}`,
          category: categoryA._id,
          date: "2024-01-03T00:00:00.000Z",
          price: 20,
          ratingsAverage: 4.8,
          salesCount: 20,
        }),
        makeProduct({
          suffix: `fourth-${suffix}`,
          category: categoryA._id,
          date: "2024-01-04T00:00:00.000Z",
          price: 40,
          isFeatured: true,
          ratingsAverage: 3.7,
          salesCount: 100,
        }),
        makeProduct({
          suffix: `inactive-${suffix}`,
          category: categoryA._id,
          date: "2024-01-05T00:00:00.000Z",
          price: 5,
          isActive: false,
        }),
        makeProduct({
          suffix: `missing-entry-${suffix}`,
          category: categoryA._id,
          date: "2024-01-06T00:00:00.000Z",
          price: 15,
        }),
        makeProduct({
          suffix: `other-category-${suffix}`,
          category: categoryB._id,
          date: "2024-01-02T12:00:00.000Z",
          price: 25,
        }),
        makeProduct({
          suffix: `filter-target-${suffix}`,
          category: categoryA._id,
          date: "2024-01-07T00:00:00.000Z",
          price: 80,
          brand: `Filter Brand ${suffix}`,
          salePrice: 60,
          stock: 8,
          returnable: true,
          codAvailable: true,
          isDigital: true,
          isFeatured: true,
          ratingsAverage: 4.5,
          ratingsCount: 3,
          salesCount: 50,
          description: "arrangementneedle",
        }),
        makeProduct({
          suffix: `missing-scope-old-${suffix}`,
          category: categoryMissing._id,
          date: "2024-01-01T12:00:00.000Z",
          price: 90,
        }),
        makeProduct({
          suffix: `missing-scope-new-${suffix}`,
          category: categoryMissing._id,
          date: "2024-01-08T00:00:00.000Z",
          price: 91,
        }),
        makeProduct({
          suffix: `uninitialized-old-${suffix}`,
          category: categoryUninitialized._id,
          date: "2024-01-01T18:00:00.000Z",
          price: 100,
        }),
        makeProduct({
          suffix: `uninitialized-new-${suffix}`,
          category: categoryUninitialized._id,
          date: "2024-01-09T00:00:00.000Z",
          price: 101,
        }),
      ]);

      const globalScope = {
        scopeType: "global",
        scopeId: null,
      };
      const categoryScope = {
        scopeType: "category",
        scopeId: categoryA._id,
      };

      await ProductArrangement.create([
        {
          ...globalScope,
          revision: 1,
          initialized: true,
        },
        {
          ...categoryScope,
          revision: 1,
          initialized: true,
        },
        {
          scopeType: "category",
          scopeId: categoryUninitialized._id,
          revision: 0,
          initialized: false,
        },
      ]);

      await ProductArrangementEntry.insertMany([
        ...[
          globalInactive,
          globalThird,
          globalOtherCategory,
          globalSecond,
          globalFirst,
          globalFourth,
          filterTarget,
        ].map((product, position) => ({
          ...globalScope,
          productId: product._id,
          position,
        })),
        ...[
          globalFourth,
          globalFirst,
          globalThird,
          globalInactive,
          filterTarget,
        ].map((product, position) => ({
          ...categoryScope,
          productId: product._id,
          position,
        })),
        {
          scopeType: "category",
          scopeId: categoryUninitialized._id,
          productId: uninitializedOld._id,
          position: 0,
        },
        {
          scopeType: "category",
          scopeId: categoryUninitialized._id,
          productId: uninitializedNew._id,
          position: 1,
        },
      ]);

      await t.test("global ordering and pagination", async () => {
        const firstPage = await productService.getAllProducts({
          page: "1",
          limit: "3",
        });
        const secondPage = await productService.getAllProducts({
          page: "2",
          limit: "3",
        });
        const thirdPage = await productService.getAllProducts({
          page: "3",
          limit: "3",
        });

        assert.deepEqual(
          productIds(firstPage.products),
          productIds([globalThird, globalOtherCategory, globalSecond])
        );
        assert.deepEqual(
          productIds(secondPage.products),
          productIds([globalFirst, globalFourth, filterTarget])
        );
        assert.deepEqual(
          productIds(thirdPage.products),
          productIds([
            uninitializedNew,
            missingScopeNew,
            globalMissingEntry,
          ])
        );
        assert.equal(firstPage.pagination.total, 11);
        assert.equal(firstPage.pagination.totalPages, 4);
        assert.equal(firstPage.pagination.page, 1);
        assert.equal(firstPage.pagination.limit, 3);
        assert.ok(
          !productIds([
            ...firstPage.products,
            ...secondPage.products,
            ...thirdPage.products,
          ])
            .includes(String(globalInactive._id))
        );
      });

      await t.test("category ordering and membership", async () => {
        const result = await productService.getAllProducts({
          category: String(categoryA._id),
          limit: "20",
        });

        assert.deepEqual(
          productIds(result.products),
          productIds([
            globalFourth,
            globalFirst,
            globalThird,
            filterTarget,
            globalMissingEntry,
          ])
        );
        assert.ok(
          result.products.every(
            (product) =>
              String(product.category._id) === String(categoryA._id)
          )
        );
      });

      await t.test("explicit sorting bypasses arrangements", async () => {
        const sortCases = [
          ["newest", { createdAt: -1 }],
          ["oldest", { createdAt: 1 }],
          ["priceLow", { price: 1 }],
          ["priceHigh", { price: -1 }],
          ["rating", { ratingsAverage: -1 }],
          ["featured", { isFeatured: -1, createdAt: -1 }],
          ["bestSelling", { salesCount: -1 }],
          ["name", { title: 1 }],
        ];

        for (const [sort, expectedSort] of sortCases) {
          const result = await productService.getAllProducts({
            sort,
            limit: "20",
          });
          const expected = await Product.find({ isActive: true })
            .sort(expectedSort)
            .limit(1)
            .lean();

          assert.equal(
            String(result.products[0]._id),
            String(expected[0]?._id),
            `${sort} should retain its existing field sort`
          );
        }
      });

      await t.test("multi-category filters use newest-first fallback", async () => {
        const result = await productService.getAllProducts({
          category: `${categoryA._id},${categoryB._id}`,
          limit: "20",
        });

        assert.deepEqual(
          productIds(result.products),
          productIds([
            filterTarget,
            globalMissingEntry,
            globalFourth,
            globalThird,
            globalOtherCategory,
            globalSecond,
            globalFirst,
          ])
        );
        assert.equal(result.pagination.total, 7);
      });

      await t.test("all existing filters are applied before paging", async () => {
        const result = await productService.getAllProducts({
          search: "arrangementneedle",
          category: String(categoryA._id),
          brand: `Filter Brand ${suffix}`,
          featured: "true",
          deals: "true",
          inStock: "true",
          returnable: "true",
          cod: "true",
          digital: "true",
          rating: "4",
          minPrice: "50",
          maxPrice: "100",
          limit: "1",
        });

        assert.deepEqual(
          productIds(result.products),
          productIds([filterTarget])
        );
        assert.equal(result.pagination.total, 1);
        assert.equal(result.pagination.totalPages, 1);
      });

      await t.test("missing and uninitialized scopes fall back to newest", async () => {
        const missingScopeResult =
          await productService.getAllProducts({
            category: String(categoryMissing._id),
          });
        const uninitializedResult =
          await productService.getAllProducts({
            category: String(categoryUninitialized._id),
          });

        assert.deepEqual(
          productIds(missingScopeResult.products),
          productIds([missingScopeNew, missingScopeOld])
        );
        assert.deepEqual(
          productIds(uninitializedResult.products),
          productIds([uninitializedNew, uninitializedOld])
        );
      });

      await t.test("invalid category IDs return a client error", async () => {
        const result = await callListingController({
          category: "not-an-object-id",
        });

        assert.equal(result.statusCode, 400);
        assert.equal(result.responseBody.success, false);
        assert.equal(result.responseBody.message, "Invalid category ID.");
      });

      await t.test("response envelope remains compatible", async () => {
        const result = await callListingController({ limit: "2" });

        assert.equal(result.statusCode, 200);
        assert.equal(result.responseBody.success, true);
        assert.ok(Array.isArray(result.responseBody.data));
        assert.equal(
          typeof result.responseBody.data[0].category.name,
          "string"
        );
        assert.deepEqual(
          Object.keys(result.responseBody.pagination).sort(),
          ["limit", "page", "total", "totalPages"]
        );
      });

      await t.test("equal fallback timestamps use ascending product ID", async () => {
        const tieCategory = await Category.create({
          name: `Fixture Tie ${suffix}`,
          slug: `fixture-tie-${suffix}`,
        });
        const tieDate = "2024-02-01T00:00:00.000Z";
        const lowerId = new mongoose.Types.ObjectId(
          "000000000000000000000001"
        );
        const higherId = new mongoose.Types.ObjectId(
          "000000000000000000000002"
        );
        const tiedProducts = await Product.create([
          makeProduct({
            suffix: `tie-high-${suffix}`,
            category: tieCategory._id,
            date: tieDate,
            price: 10,
            _id: higherId,
          }),
          makeProduct({
            suffix: `tie-low-${suffix}`,
            category: tieCategory._id,
            date: tieDate,
            price: 11,
            _id: lowerId,
          }),
        ]);

        const result = await productService.getAllProducts({
          category: String(tieCategory._id),
        });

        assert.deepEqual(
          productIds(result.products),
          productIds([tiedProducts[1], tiedProducts[0]])
        );
      });

      await t.test("missing global scope falls back to newest", async () => {
        await ProductArrangementEntry.deleteMany(globalScope);
        await ProductArrangement.deleteOne(globalScope);

        const result = await productService.getAllProducts({
          limit: "20",
        });

        assert.equal(
          String(result.products[0]._id),
          String(uninitializedNew._id)
        );
      });
    } finally {
      if (mongoose.connection.readyState === 1) {
        await mongoose.connection.dropDatabase();
      }
      await mongoose.disconnect();
    }
  }
);
