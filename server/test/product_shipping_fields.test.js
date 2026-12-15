const test = require("node:test");
const assert = require("node:assert/strict");

const {
  normalizeShippingFields,
  normalizeProductBooleanFields,
  parseBooleanField,
} = require("../src/modules/products/admin/admin_product_service");

test("normalizes physical product weight from grams to kilogram storage", () => {
  const data = { isDigital: false, weightInGrams: 500 };
  normalizeShippingFields(data);
  assert.equal(data.weight, 0.5);
  assert.equal(data.weightUnit, "kg");
});

test("normalizes 1500 grams to 1.5 kilograms", () => {
  const data = { isDigital: false, weightInGrams: 1500 };
  normalizeShippingFields(data);
  assert.equal(data.weight, 1.5);
  assert.equal(data.weightUnit, "kg");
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
