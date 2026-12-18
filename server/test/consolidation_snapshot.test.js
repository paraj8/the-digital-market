const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const ShippingQuote = require("../src/modules/shipping/shipping_quote_model");
const Shipment = require("../src/modules/shipping/shipment_model");
const {
  buildConsolidatedPackageSnapshot,
  buildConsolidationIdempotencyInputs,
} = require("../src/modules/shipping/consolidation_snapshot");

const ids = {
  productA: new mongoose.Types.ObjectId(),
  productB: new mongoose.Types.ObjectId(),
  variantA: new mongoose.Types.ObjectId(),
  warehouse: new mongoose.Types.ObjectId(),
  profile: new mongoose.Types.ObjectId(),
};

const plannedPackage = {
  packageNumber: 1,
  warehouseId: ids.warehouse,
  actualWeightKg: 0.78,
  volumetricWeightKg: 0.4,
  chargeableWeightKg: 0.78,
  lengthCm: 24,
  widthCm: 19,
  heightCm: 12,
  volumeCm3: 5472,
  contents: [
    {
      orderItemIndex: 0,
      productId: ids.productA,
      variantId: ids.variantA,
      sku: "POLY-25",
      quantity: 2,
      unitWeightKg: 0.25,
      unitLengthCm: 20,
      unitWidthCm: 15,
      unitHeightCm: 2,
    },
    {
      orderItemIndex: 1,
      productId: ids.productB,
      variantId: null,
      sku: "POLY-50",
      quantity: 1,
      unitWeightKg: 0.2,
      unitLengthCm: 14,
      unitWidthCm: 10,
      unitHeightCm: 3,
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
      lengthCm: 24,
      widthCm: 19,
      heightCm: 12,
    },
    emptyPackagingWeightKg: 0.08,
    maxPayloadWeightKg: 2,
  },
};

const createPlan = () => ({
  ready: true,
  packingMethod: "conservative_3d_first_fit_v1",
  unpacked: [],
  packages: [{ ...plannedPackage, contents: [...plannedPackage.contents] }],
});

const allocations = [
  {
    orderItemIndex: 0,
    productId: ids.productA,
    variantId: ids.variantA,
    warehouseId: ids.warehouse,
    quantity: 2,
  },
  {
    orderItemIndex: 1,
    productId: ids.productB,
    variantId: null,
    warehouseId: ids.warehouse,
    quantity: 1,
  },
];

test("builds a deterministic versioned snapshot for mixed contents", () => {
  const first = buildConsolidatedPackageSnapshot({
    plan: createPlan(),
    allocations,
  });
  const second = buildConsolidatedPackageSnapshot({
    plan: createPlan(),
    allocations,
  });

  assert.equal(first.packingPlanVersion, 2);
  assert.equal(first.packages[0].contents.length, 2);
  assert.equal(first.packages[0].quantity, undefined);
  assert.equal(first.packages[0].productId, undefined);
  assert.equal(
    first.packages[0].contents.reduce((total, item) => total + item.quantity, 0),
    3
  );
  assert.equal(first.fingerprint, second.fingerprint);
  const quotePackagePath = ShippingQuote.schema.path("packagePlan.packages");
  const shipmentPackagePath = Shipment.schema.path("packages");
  assert.equal(
    new quotePackagePath.Constructor(first.packages[0]).validateSync(),
    undefined
  );
  assert.equal(
    new shipmentPackagePath.Constructor(first.packages[0]).validateSync(),
    undefined
  );
});

test("rejects a consolidated snapshot that loses or duplicates ordered quantities", () => {
  const plan = createPlan();
  plan.packages[0].contents[0].quantity = 1;
  assert.throws(
    () => buildConsolidatedPackageSnapshot({ plan, allocations }),
    { code: "SHIPPING_CONSOLIDATION_SNAPSHOT_INVALID" }
  );
});

test("requires resolved chargeable weights and builds deterministic idempotency inputs", () => {
  const plan = createPlan();
  plan.packages[0].chargeableWeightKg = null;
  assert.throws(
    () => buildConsolidatedPackageSnapshot({ plan, allocations }),
    { code: "SHIPPING_CONSOLIDATION_SNAPSHOT_INVALID" }
  );

  const first = buildConsolidationIdempotencyInputs({
    orderId: "order-1",
    providerId: "delhivery",
    packagePlanFingerprint: "fingerprint-1",
    warehouseIds: ["warehouse-b", "warehouse-a", "warehouse-a"],
  });
  const second = buildConsolidationIdempotencyInputs({
    orderId: "order-1",
    providerId: "delhivery",
    packagePlanFingerprint: "fingerprint-1",
    warehouseIds: ["warehouse-a", "warehouse-b"],
  });
  assert.equal(first.key, second.key);
  assert.equal(first.version, 2);
});
