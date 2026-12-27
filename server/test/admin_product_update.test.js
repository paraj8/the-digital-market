const test = require("node:test");
const assert = require("node:assert/strict");
const Product = require("../src/modules/products/products_model");
const {
  updateProduct,
} = require("../src/modules/products/admin/admin_product_service");

test("updates a product inheriting packaging defaults without a database", async () => {
  const product = {
    _id: "aaaaaaaaaaaaaaaaaaaaaaaa",
    sku: "CTRL-1",
    title: "Game controller",
    category: null,
    isDigital: false,
    shippingRequired: true,
    shippingChargeType: "free",
    packagingType: null,
    shippingMeasurementVerification: {
      status: "verified",
      fingerprint: "unchanged-measurement-fingerprint",
    },
    weight: 0.2,
    weightUnit: "kg",
    length: 10,
    width: 8,
    height: 4,
    packingPolicy: {
      consolidationMode: "combine",
      combineWithOthers: true,
      requiresSeparatePackaging: false,
      compatibilityClass: null,
      rotationPolicy: "fixed",
      stackingAllowed: false,
      maxStackLoadKg: null,
      measurementBasis: null,
    },
    packagingType: "envelope",
    packagingProfileId: null,
    variants: [],
    images: [],
    inventoryMode: "legacy",
    stock: 0,
    legacyStock: 0,
    toObject() {
      return { ...this };
    },
  };
  const originalFindById = Product.findById;
  const originalFindOne = Product.findOne;
  const originalFindByIdAndUpdate = Product.findByIdAndUpdate;
  let updatePayload;
  const query = {
    select() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(product).then(resolve, reject);
    },
  };

  Product.findById = () => query;
  Product.findOne = async () => null;
  Product.findByIdAndUpdate = (_id, data) => ({
    async populate() {
      updatePayload = data;
      assert.equal(data.weight, 0.2);
      assert.equal(data.packagingType, "envelope");
      assert.deepEqual(data.tags, ["gaming", "controller"]);
      return { ...product, ...data };
    },
  });

  test("product schema persists the product-level packaging type", () => {
    assert.equal(
      Product.schema.path("packagingType")?.options.enum.join(","),
      "envelope,carton"
    );
  });

  try {
    const updated = await updateProduct(
      product._id,
      {
        title: "Updated controller",
        isDigital: "false",
        weightInGrams: "200",
        hasVariants: "false",
        packingPolicy: {
          consolidationMode: "combine",
          combineWithOthers: true,
          requiresSeparatePackaging: false,
          compatibilityClass: null,
          rotationPolicy: "fixed",
          stackingAllowed: false,
          maxStackLoadGrams: 0,
          measurementBasisConfirmed: false,
          verifyPackingRules: false,
        },
        tags: '["gaming","controller"]',
      }
    );

    assert.equal(updated.title, "Updated controller");
    assert.equal(updated.weight, 0.2);
    assert.equal(updated.packagingProfileId, null);
    assert.equal(updated.packagingType, "envelope");
    assert.deepEqual(updated.tags, ["gaming", "controller"]);
    assert.deepEqual(
      updated.shippingMeasurementVerification,
      product.shippingMeasurementVerification
    );
    assert.equal("shippingMeasurementVerification" in updatePayload, false);
  } finally {
    Product.findById = originalFindById;
    Product.findOne = originalFindOne;
    Product.findByIdAndUpdate = originalFindByIdAndUpdate;
  }
});
