const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const productAdminMiddleware = require(
  "../src/modules/products/admin/product_admin_middleware"
);
const {
  buildAuditRecord,
  buildRawMeasurementFingerprint,
  createShippingMeasurementAuditService,
  normalizeCorrectionInput,
  parsePagination,
  readRawSnapshot,
} = require("../src/modules/shipping/shipping_measurement_audit_service");
const {
  buildVerificationFingerprint,
} = require("../src/modules/shipping/measurement_verification");

const adminId = new mongoose.Types.ObjectId();

const buildProduct = (overrides = {}) => ({
  _id: new mongoose.Types.ObjectId(),
  title: "Synthetic parcel",
  sku: "SYN-1",
  __v: 0,
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  isDigital: false,
  weight: 0.8,
  weightUnit: "kg",
  length: 20,
  width: 10,
  height: 5,
  variants: [],
  ...overrides,
});

const verifiedProduct = (product) => {
  product.shippingMeasurementVerification = {
    status: "verified",
    source: "product",
    fingerprint: buildVerificationFingerprint({
      productId: product._id,
      source: "product",
      measurements: {
        weight: product.weight,
        length: product.length,
        width: product.width,
        height: product.height,
      },
      weightUnit: product.weightUnit,
    }),
    verifiedAt: new Date("2026-01-02T00:00:00.000Z"),
    verifiedBy: adminId,
  };
  return product;
};

const buildRequest = (product, target, values = {}) => {
  const record =
    target.scope === "variant"
      ? product.variants.find(
          (variant) => String(variant._id) === String(target.variantId)
        )
      : product;
  return {
    expectedVersion: product.__v ?? 0,
    expectedVersionPresent: Object.prototype.hasOwnProperty.call(
      product,
      "__v"
    ),
    measurementFingerprint: buildRawMeasurementFingerprint({
      productId: product._id,
      variantId: target.variantId ?? null,
      measurements: readRawSnapshot(record),
    }),
    confirmation: true,
    ...values,
  };
};

const createFakeService = (
  product,
  orders = [],
  beforeUpdate = () => {}
) => {
  const audits = [];
  const ProductModel = {
    collection: {
      findOne: async () => ({
        ...product,
        variants: product.variants.map((variant) => ({ ...variant })),
      }),
      updateOne: async (filter, update) => {
        beforeUpdate();
        if (
          String(filter._id) !== String(product._id) ||
          (typeof filter.__v === "number" &&
            product.__v !== filter.__v) ||
          (filter.__v?.$exists === false &&
            Object.prototype.hasOwnProperty.call(product, "__v"))
        ) {
          return { matchedCount: 0 };
        }
        const variant = filter["variants._id"]
          ? product.variants.find(
              (candidate) =>
                String(candidate._id) ===
                String(filter["variants._id"])
            )
          : null;
        if (filter["variants._id"] && !variant) {
          return { matchedCount: 0 };
        }
        for (const [path, value] of Object.entries(update.$set)) {
          if (path.startsWith("variants.$.")) {
            variant[path.slice("variants.$.".length)] = value;
          } else {
            product[path] = value;
          }
        }
        product.__v = (product.__v ?? 0) + update.$inc.__v;
        return { matchedCount: 1 };
      },
    },
  };
  const AuditModel = {
    createCollection: async () => {},
    create: async (entries) => {
      audits.push(...entries);
      return entries;
    },
  };
  const service = createShippingMeasurementAuditService({
    ProductModel,
    AuditModel,
    runTransaction: async (operation) => operation(null),
    getConfig: () => null,
    now: () => new Date("2026-02-01T00:00:00.000Z"),
  });
  return { service, audits, orders };
};

test("admin grams convert to kilograms for 250 g and 1200 g corrections", async () => {
  const product = buildProduct({
    weight: 1200,
    weightUnit: undefined,
  });
  delete product.weightUnit;
  const { service, audits, orders } = createFakeService(
    product,
    [{ historicalWeight: 2, historicalLength: 20 }]
  );
  const orderSnapshotBefore = structuredClone(orders[0]);
  const target = { scope: "product" };

  await service.saveMeasurementReview(
    String(product._id),
    target,
    buildRequest(product, target, {
      weightInGrams: 250,
      lengthCm: 21,
      widthCm: 11,
      heightCm: 6,
    }),
    adminId
  );
  assert.equal(product.weight, 0.25);
  assert.equal(product.weightUnit, "kg");
  assert.equal(audits[0].before.weightUnitPresent, false);
  assert.equal(audits[0].after.weight, 0.25);
  assert.deepEqual(orders[0], orderSnapshotBefore);

  const variantId = new mongoose.Types.ObjectId();
  const variant = {
    _id: variantId,
    sku: "SYN-1-V1",
    weight: null,
    length: null,
    width: null,
    height: null,
  };
  const variantProduct = buildProduct({ variants: [variant] });
  const { service: variantService, audits: variantAudits } =
    createFakeService(variantProduct);
  const variantTarget = {
    scope: "variant",
    variantId: String(variantId),
  };
  await variantService.saveMeasurementReview(
    String(variantProduct._id),
    variantTarget,
    buildRequest(variantProduct, variantTarget, {
      weightInGrams: 1200,
      lengthCm: 25,
      widthCm: 15,
      heightCm: 8,
    }),
    adminId
  );
  assert.equal(variant.weight, 1.2);
  assert.equal(variant.weightUnit, "kg");
  assert.equal(variantAudits[0].action, "correct_variant");
  assert.equal(variant.shippingMeasurementVerification.status, "verified");
});

test("missing raw weightUnit is never inferred and is reported for review", () => {
  const product = buildProduct({ weight: 250 });
  delete product.weightUnit;
  const record = buildAuditRecord(product, null, null);
  assert.equal(record.weightUnitPresent, false);
  assert.equal(record.weightGramsEquivalent, null);
  assert.equal(record.verified, false);
  assert.ok(record.issues.includes("missing_weight_unit"));
  assert.ok(record.issues.includes("needs_review"));
});

test("invalid weights and dimensions are independently identified", () => {
  const product = buildProduct({ weight: -1, length: 0, width: NaN });
  const record = buildAuditRecord(product, null, null);
  assert.ok(record.issues.includes("invalid_weight"));
  assert.ok(record.issues.includes("invalid_dimensions"));
});

test("audit pagination filters measurement records and keeps global summary counts", async () => {
  const first = buildProduct({ sku: "PACK-A" });
  const second = buildProduct({ sku: "PACK-B", weight: 0 });
  const products = [first, second];
  const ProductModel = {
    collection: {
      find(filter) {
        assert.ok(filter.$or[0].title instanceof RegExp);
        return {
          sort() {
            return this;
          },
          batchSize() {
            return this;
          },
          async *[Symbol.asyncIterator]() {
            yield* products;
          },
          async close() {},
        };
      },
    },
  };
  const service = createShippingMeasurementAuditService({
    ProductModel,
    AuditModel: { createCollection: async () => {}, create: async () => {} },
    getConfig: () => null,
  });
  const result = await service.listMeasurements({
    page: 2,
    limit: 1,
    status: "needs_review",
    search: "pack",
  });
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].productSku, "PACK-B");
  assert.equal(result.pagination.total, 2);
  assert.equal(result.summary.total, 2);
  assert.equal(result.summary.invalidWeight, 1);
  assert.equal(result.packageLimitsAvailable, false);
  assert.throws(() => parsePagination({ limit: 101 }), {
    code: "MEASUREMENT_AUDIT_QUERY_INVALID",
  });
});

test("configured package thresholds flag overweight packed units", () => {
  const product = buildProduct({ weight: 0.6 });
  const record = buildAuditRecord(product, null, {
    packagingWeightOverheadKg: 0.1,
    dimensionOverheadCm: 0,
    maxPackageWeightKg: 0.65,
    maxPackageLengthCm: 100,
    maxPackageWidthCm: 100,
    maxPackageHeightCm: 100,
  });
  assert.ok(record.issues.includes("package_limit"));
});

test("incomplete variants are identified as product fallback and require explicit fallback verification", async () => {
  const product = verifiedProduct(buildProduct({
    variants: [{
      _id: new mongoose.Types.ObjectId(),
      sku: "SYN-1-V1",
      weight: null,
      length: null,
      width: null,
      height: null,
    }],
  }));
  const variant = product.variants[0];
  const record = buildAuditRecord(product, variant, null);
  assert.ok(record.issues.includes("variant_fallback"));
  assert.equal(record.productMeasurementsVerified, true);

  const { service, audits } = createFakeService(product);
  const target = { scope: "variant", variantId: String(variant._id) };
  await service.saveMeasurementReview(
    String(product._id),
    target,
    buildRequest(product, target, { action: "verify_fallback" }),
    adminId
  );
  assert.equal(audits[0].action, "verify_variant_fallback");
  assert.equal(variant.shippingMeasurementVerification.source, "product_fallback");
  assert.equal(variant.weight, null);
});

test("explicit confirmation and valid correction measurements are required", () => {
  const validSnapshot = {
    expectedVersion: 0,
    expectedVersionPresent: true,
    measurementFingerprint: "a".repeat(64),
  };
  assert.throws(
    () => normalizeCorrectionInput({ ...validSnapshot, confirmation: false }),
    { code: "MEASUREMENT_CONFIRMATION_REQUIRED" }
  );
  assert.throws(
    () =>
      normalizeCorrectionInput({
        ...validSnapshot,
        confirmation: true,
        weightInGrams: 0,
        lengthCm: 10,
        widthCm: 10,
        heightCm: 10,
      }),
    { code: "MEASUREMENT_WEIGHT_INVALID" }
  );
  assert.throws(
    () =>
      normalizeCorrectionInput({
        ...validSnapshot,
        confirmation: true,
        weightInGrams: 250,
        lengthCm: 10,
        widthCm: -1,
        heightCm: 10,
      }),
    { code: "MEASUREMENT_DIMENSIONS_INVALID" }
  );
});

test("stale measurement fingerprints reject concurrent corrections", async () => {
  const product = buildProduct();
  const { service, audits } = createFakeService(product);
  const target = { scope: "product" };
  const request = buildRequest(product, target, {
    weightInGrams: 250,
    lengthCm: 10,
    widthCm: 10,
    heightCm: 10,
  });
  product.weight = 0.9;
  await assert.rejects(
    service.saveMeasurementReview(
      String(product._id),
      target,
      request,
      adminId
    ),
    { code: "MEASUREMENT_SNAPSHOT_STALE", statusCode: 409 }
  );
  assert.equal(audits.length, 0);
});

test("atomic version checks reject a write that races after the snapshot read", async () => {
  const product = buildProduct();
  const { service, audits } = createFakeService(
    product,
    [],
    () => {
      product.__v += 1;
    }
  );
  const target = { scope: "product" };
  await assert.rejects(
    service.saveMeasurementReview(
      String(product._id),
      target,
      buildRequest(product, target, {
        weightInGrams: 250,
        lengthCm: 10,
        widthCm: 10,
        heightCm: 10,
      }),
      adminId
    ),
    { code: "MEASUREMENT_SNAPSHOT_STALE", statusCode: 409 }
  );
  assert.equal(audits.length, 0);
});

test("measurement audit endpoints use existing admin/staff authorization", () => {
  const invoke = (role) => {
    let status;
    let body;
    let continued = false;
    productAdminMiddleware(
      { user: { role } },
      {
        status(value) {
          status = value;
          return this;
        },
        json(value) {
          body = value;
          return this;
        },
      },
      () => {
        continued = true;
      }
    );
    return { status, body, continued };
  };
  assert.equal(invoke("admin").continued, true);
  assert.equal(invoke("staff").continued, true);
  assert.equal(invoke("customer").status, 403);
});

test("measurement readiness summarizes verified, stale, invalid, and quote-blocking records in one scan", async () => {
  const directProduct = buildProduct({ hasVariants: true });
  const directVariant = {
    _id: new mongoose.Types.ObjectId(),
    sku: "SYN-1-V1",
    weight: 0.4,
    weightUnit: "kg",
    length: 12,
    width: 8,
    height: 4,
  };
  directVariant.shippingMeasurementVerification = {
    status: "verified",
    source: "variant",
    fingerprint: buildVerificationFingerprint({
      productId: directProduct._id,
      variantId: directVariant._id,
      source: "variant",
      measurements: {
        weight: directVariant.weight,
        length: directVariant.length,
        width: directVariant.width,
        height: directVariant.height,
      },
      weightUnit: directVariant.weightUnit,
    }),
  };
  directProduct.variants = [directVariant];
  verifiedProduct(directProduct);

  const staleProduct = verifiedProduct(
    buildProduct({ hasVariants: false })
  );
  staleProduct.weight = 0.9;

  const fallbackProduct = verifiedProduct(
    buildProduct({
      hasVariants: true,
      variants: [
        {
          _id: new mongoose.Types.ObjectId(),
          sku: "SYN-3-V1",
          weight: null,
          length: null,
          width: null,
          height: null,
        },
      ],
    })
  );

  const invalidProduct = buildProduct({
    hasVariants: false,
    weight: -1,
  });
  delete invalidProduct.weightUnit;

  const products = [
    directProduct,
    staleProduct,
    fallbackProduct,
    invalidProduct,
  ];
  let scanCount = 0;
  const ProductModel = {
    collection: {
      find(filter, options) {
        assert.deepEqual(filter, { isDigital: { $ne: true } });
        assert.ok(options.projection.shippingMeasurementVerification);
        const cursor = {
          batchSize() {
            return this;
          },
          async *[Symbol.asyncIterator]() {
            scanCount += 1;
            yield* products;
          },
          async close() {},
        };
        return cursor;
      },
    },
  };
  const service = createShippingMeasurementAuditService({
    ProductModel,
    AuditModel: {},
    getConfig: () => ({
      weightUnit: "kg",
      dimensionUnit: "cm",
      maxPackageWeightKg: 20,
      maxPackageLengthCm: 100,
      maxPackageWidthCm: 100,
      maxPackageHeightCm: 100,
      packagingWeightOverheadKg: 0,
      dimensionOverheadCm: 0,
    }),
  });

  const summary = await service.getMeasurementReadinessSummary();
  assert.equal(scanCount, 1);
  assert.equal(summary.totalPhysicalProducts, 4);
  assert.equal(summary.verifiedProducts, 2);
  assert.equal(summary.totalVariants, 2);
  assert.equal(summary.verifiedVariants, 1);
  assert.equal(summary.unverifiedMeasurements, 3);
  assert.equal(summary.staleVerifications, 1);
  assert.equal(summary.invalidMeasurements, 2);
  assert.equal(summary.productsBlockedFromQuotePlanning, 3);
});
