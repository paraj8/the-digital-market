const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const ShippingQuote = require("../src/modules/shipping/shipping_quote_model");
const Shipment = require("../src/modules/shipping/shipment_model");

const ids = {
  product: new mongoose.Types.ObjectId(),
  variant: new mongoose.Types.ObjectId(),
  warehouse: new mongoose.Types.ObjectId(),
  profile: new mongoose.Types.ObjectId(),
};

const quotePackage = (additiveSnapshot = false) => ({
  packageNumber: 1,
  orderItemIndex: 0,
  productId: ids.product,
  variantId: ids.variant,
  warehouseId: ids.warehouse,
  quantity: 1,
  actualWeightKg: 0.33,
  volumetricWeightKg: 0.2,
  chargeableWeightKg: 0.33,
  lengthCm: 22,
  widthCm: 17,
  heightCm: 12,
  volumeCm3: 4488,
  ...(additiveSnapshot
    ? {
        contents: [
          {
            orderItemIndex: 0,
            productId: ids.product,
            variantId: ids.variant,
            sku: "POLY-50",
            quantity: 2,
            unitWeightKg: 0.125,
            unitLengthCm: 20,
            unitWidthCm: 15,
            unitHeightCm: 2,
          },
        ],
        packagingProfileSnapshot: {
          profileId: ids.profile,
          code: "SMALL-CARTON",
          name: "Small carton",
          type: "carton",
          revision: 3,
          internalDimensionsCm: {
            lengthCm: 20,
            widthCm: 15,
            heightCm: 8,
          },
          externalDimensionsCm: {
            lengthCm: 22,
            widthCm: 17,
            heightCm: 12,
          },
          emptyPackagingWeightKg: 0.08,
          maxPayloadWeightKg: 2,
        },
      }
    : {}),
});

test("legacy quote package snapshots validate without consolidated contents", () => {
  const packageArrayPath = ShippingQuote.schema.path(
    "packagePlan.packages"
  );
  const packageDocument = new packageArrayPath.Constructor(quotePackage());
  assert.equal(packageDocument.validateSync(), undefined);
  assert.equal(
    ShippingQuote.schema.path("packagePlan.packingPlanVersion").defaultValue,
    1
  );
  assert.equal(
    ShippingQuote.schema.path("packagePlan.fingerprint").defaultValue,
    null
  );
});

test("versioned quote package snapshots accept multi-item contents and profile snapshots", () => {
  const packageArrayPath = ShippingQuote.schema.path(
    "packagePlan.packages"
  );
  const packageDocument = new packageArrayPath.Constructor(quotePackage(true));
  assert.equal(packageDocument.validateSync(), undefined);
  assert.equal(packageDocument.contents[0].quantity, 2);
  assert.equal(packageDocument.packagingProfileSnapshot.revision, 3);
});

test("legacy shipment packages remain valid and additive multi-item fields are available", () => {
  const packageArrayPath = Shipment.schema.path("packages");
  const legacyDocument = new packageArrayPath.Constructor({
    ...quotePackage(),
    productId: ids.product,
  });
  assert.equal(legacyDocument.validateSync(), undefined);

  const versionedDocument = new packageArrayPath.Constructor(quotePackage(true));
  assert.equal(versionedDocument.validateSync(), undefined);
  assert.equal(versionedDocument.contents.length, 1);
  assert.equal(
    Shipment.schema.path("packingPlanVersion").defaultValue,
    1
  );
  assert.equal(
    Shipment.schema.path("packagePlanFingerprint").defaultValue,
    null
  );
});
