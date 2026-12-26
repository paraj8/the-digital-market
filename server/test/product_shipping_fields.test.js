const test = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizeShippingFields,
  normalizeProductBooleanFields,
  normalizeProductTags,
  parseBooleanField,
  weightKgFromGrams,
  validateImageOrder,
  applyImageOrder,
} = require("../src/modules/products/admin/admin_product_service");

test("normalizes physical product weight from grams to kilogram storage", () => {
  const data = { isDigital: false, weightInGrams: 500 };
  normalizeShippingFields(data);
  assert.equal(data.weight, 0.5);
  assert.equal(data.weightUnit, "kg");
});

test("accepts only supported product packaging types", () => {
  const envelope = { isDigital: false, packagingType: "envelope" };
  normalizeShippingFields(envelope, { weight: 0.2 });
  assert.equal(envelope.packagingType, "envelope");

  const carton = { isDigital: false, packagingType: "carton" };
  normalizeShippingFields(carton, { weight: 0.2 });
  assert.equal(carton.packagingType, "carton");

  assert.throws(
    () =>
      normalizeShippingFields(
        { isDigital: false, packagingType: "courier_bag" },
        { weight: 0.2 }
      ),
    /Choose Envelope or Carton/
  );
});

test("validates and applies explicit product image order", () => {
  const existing = [{ publicId: "old", url: "/old.png" }];
  const uploaded = [
    { publicId: "new-1", url: "/new-1.png" },
    { publicId: "new-2", url: "/new-2.png" },
  ];
  const order = ["new:1", "existing:old", "new:0"];

  assert.doesNotThrow(() => validateImageOrder(order, existing, uploaded.length));
  assert.deepEqual(applyImageOrder(order, existing, uploaded), [
    uploaded[1],
    existing[0],
    uploaded[0],
  ]);
  assert.throws(
    () => validateImageOrder(["new:0", "new:0"], existing, uploaded.length),
    /Image order/
  );
});

test("normalizes 1500 grams to 1.5 kilograms", () => {
  const data = { isDigital: false, weightInGrams: 1500 };
  normalizeShippingFields(data);
  assert.equal(data.weight, 1.5);
  assert.equal(data.weightUnit, "kg");
});

test("normalizes 200 grams to exactly 0.2 kilograms once", () => {
  const data = { isDigital: false, weightInGrams: "200" };
  normalizeShippingFields(data);
  assert.equal(data.weight, 0.2);
  assert.equal(weightKgFromGrams(200), 0.2);
});

test("normalizes tag arrays and recovers unambiguously serialized legacy tags", () => {
  assert.deepEqual(
    normalizeProductTags([
      "gaming",
      '["controller","accessories"]',
      '"[\\"legacy\\"]"',
      " Gaming ",
      "C++ & #1",
      "",
    ]),
    ["gaming", "controller", "accessories", "legacy", "C++ & #1"]
  );
  assert.deepEqual(
    normalizeProductTags('["gaming","controller"]'),
    ["gaming", "controller"]
  );
});

test("existing kilogram values are not reinterpreted as grams", () => {
  const data = { isDigital: false };
  normalizeShippingFields(data, { weight: 1.5, shippingChargeType: "free" });
  assert.equal(data.shippingChargeType, "free");
});

test("zero and invalid physical weights are rejected", () => {
  assert.throws(
    () => normalizeShippingFields({ isDigital: false, weightInGrams: 0 }),
    /positive weight/
  );
  assert.throws(
    () => normalizeShippingFields({ isDigital: false, weightInGrams: "abc" }),
    /positive weight/
  );
});

test("digital products receive safe free-shipping settings", () => {
  const data = { isDigital: true, weightInGrams: 500 };
  normalizeShippingFields(data);
  assert.equal(data.weight, 0);
  assert.equal(data.shippingRequired, false);
  assert.equal(data.shippingChargeType, "free");
});

test("existing and new physical products default to free shipping", () => {
  const existing = {};
  normalizeShippingFields(existing, { isDigital: false, weight: 1 });
  assert.equal(existing.shippingChargeType, "free");

  const created = { isDigital: false, weightInGrams: 500 };
  normalizeShippingFields(created);
  assert.equal(created.shippingChargeType, "free");

  const chargeable = {
    isDigital: false,
    weightInGrams: 500,
    shippingChargeType: "charge",
  };
  normalizeShippingFields(chargeable);
  assert.equal(chargeable.shippingChargeType, "charge");
});

test("normalizes FormData string false and true for isDigital", () => {
  const physical = { isDigital: "false", weightInGrams: 500 };
  normalizeProductBooleanFields(physical);
  normalizeShippingFields(physical);
  assert.equal(physical.isDigital, false);

  const digital = { isDigital: "true", weightInGrams: 500 };
  normalizeProductBooleanFields(digital);
  normalizeShippingFields(digital);
  assert.equal(digital.isDigital, true);
  assert.equal(digital.shippingRequired, false);
  assert.equal(digital.shippingChargeType, "free");
});

test("accepts boolean isDigital values", () => {
  assert.equal(parseBooleanField(false, "isDigital"), false);
  assert.equal(parseBooleanField(true, "isDigital"), true);
});

test("missing isDigital preserves the existing product value", () => {
  const update = { title: "Updated title" };
  normalizeProductBooleanFields(update, { isDigital: true });
  normalizeShippingFields(update, {
    isDigital: true,
    weight: 1,
    shippingChargeType: "free",
  });
  assert.equal("isDigital" in update, false);
  assert.equal(update.shippingRequired, false);
  assert.equal(update.shippingChargeType, "free");
});

test("invalid and null isDigital values are handled safely", () => {
  assert.throws(
    () => parseBooleanField("yes", "isDigital"),
    /Invalid isDigital value/
  );
  const partial = { isDigital: null, title: "Changed" };
  normalizeProductBooleanFields(partial, { isDigital: false });
  normalizeShippingFields(partial, { isDigital: false, weight: 1 });
  assert.equal(partial.isDigital, undefined);
});
