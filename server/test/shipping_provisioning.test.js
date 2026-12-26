const test = require("node:test");
const assert = require("node:assert/strict");

const ShippingPackagingProfile = require(
  "../src/modules/shipping/shipping_packaging_profile_model"
);
const ProductShippingMeasurementAudit = require(
  "../src/modules/shipping/shipping_measurement_audit_model"
);
const { classifyDeclaredIndex } = require(
  "../src/scripts/provision_shipping_collections"
);

test("shipping provisioning recognizes an existing declared index", () => {
  assert.equal(
    classifyDeclaredIndex(
      [{ product: 1, createdAt: -1 }, { name: "history" }],
      [{ key: { product: 1, createdAt: -1 }, name: "existing_history" }]
    ),
    "present"
  );
});

test("shipping provisioning reports incompatible same-key indexes", () => {
  assert.equal(
    classifyDeclaredIndex(
      [{ code: 1 }, { unique: true }],
      [{ key: { code: 1 }, unique: false }]
    ),
    "conflict"
  );
});

test("shipping models declare profile and audit history indexes", () => {
  const profileIndexes = ShippingPackagingProfile.schema.indexes();
  const auditIndexes = ProductShippingMeasurementAudit.schema.indexes();

  assert.equal(profileIndexes.length, 5);
  assert.ok(
    profileIndexes.some(
      ([keys, options]) =>
        keys.nominalSizePresetKey === 1 &&
        options.unique === true &&
        options.partialFilterExpression?.isDefaultForSize === true
    )
  );
  assert.ok(
    auditIndexes.some(
      ([keys]) =>
        keys.product === 1 &&
        keys.variantId === 1 &&
        keys.createdAt === -1 &&
        keys._id === -1
    )
  );
});
