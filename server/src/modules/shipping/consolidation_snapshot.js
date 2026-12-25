const crypto = require("node:crypto");

const createSnapshotError = (message) => {
  const error = new Error(message);
  error.code = "SHIPPING_CONSOLIDATION_SNAPSHOT_INVALID";
  error.statusCode = 400;
  return error;
};

const stableStringify = (value) => {
  if (value === undefined) return "null";
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableStringify(value[key])}`
      )
      .join(",")}}`;
  }
  return JSON.stringify(value);
};

const hash = (value) =>
  crypto
    .createHash("sha256")
    .update(stableStringify(value))
    .digest("hex");

const allocationKey = ({
  orderItemIndex,
  allocationIndex,
  productId,
  variantId,
  warehouseId,
}) =>
  [
    orderItemIndex ?? allocationIndex,
    String(productId || ""),
    variantId ? String(variantId) : "",
    String(warehouseId || ""),
  ].join("|");

const addQuantity = (quantities, key, quantity) =>
  quantities.set(key, (quantities.get(key) || 0) + quantity);

const validPositiveNumber = (value) =>
  Number.isFinite(Number(value)) && Number(value) > 0;

const buildConsolidatedPackageSnapshot = ({ plan, allocations }) => {
  if (
    plan?.ready !== true ||
    !Array.isArray(plan.packages) ||
    !Array.isArray(allocations) ||
    !Array.isArray(plan.unpacked) ||
    plan.unpacked.length > 0
  ) {
    throw createSnapshotError(
      "A complete, ready consolidated plan is required for snapshotting."
    );
  }

  const expected = new Map();
  allocations.forEach((allocation, allocationIndex) => {
    const quantity = Number(allocation.quantity);
    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      !allocation.productId ||
      !allocation.warehouseId
    ) {
      throw createSnapshotError(
        "Every snapshot allocation requires a product, warehouse, and positive whole-number quantity."
      );
    }
    addQuantity(
      expected,
      allocationKey({
        ...allocation,
        orderItemIndex: Number.isInteger(allocation.orderItemIndex)
          ? allocation.orderItemIndex
          : allocationIndex,
        allocationIndex,
      }),
      quantity
    );
  });

  const packed = new Map();
  const packages = plan.packages.map((plannedPackage, packageIndex) => {
    if (
      !Array.isArray(plannedPackage.contents) ||
      plannedPackage.contents.length === 0 ||
      !plannedPackage.warehouseId ||
      !plannedPackage.packagingProfileSnapshot
    ) {
      throw createSnapshotError(
        "Every package must include contents, a warehouse, and a packaging profile snapshot."
      );
    }
    const profile = plannedPackage.packagingProfileSnapshot;
    const externalDimensions = profile.externalDimensionsCm || {};
    if (
      !Number.isInteger(Number(profile.revision)) ||
      Number(profile.revision) < 1 ||
      !profile.code ||
      !profile.name ||
      !["carton", "courier_bag", "other"].includes(profile.type) ||
      !validPositiveNumber(profile.emptyPackagingWeightKg) ||
      !validPositiveNumber(profile.maxPayloadWeightKg) ||
      !validPositiveNumber(externalDimensions.lengthCm) ||
      !validPositiveNumber(externalDimensions.widthCm) ||
      !validPositiveNumber(externalDimensions.heightCm)
    ) {
      throw createSnapshotError(
        "A verified, revisioned packaging profile snapshot is required."
      );
    }

    const contents = plannedPackage.contents.map((content) => {
      const quantity = Number(content.quantity);
      const dimensions = content.unitDimensionsCm || {};
      const unitLengthCm = Number(content.unitLengthCm ?? dimensions.lengthCm);
      const unitWidthCm = Number(content.unitWidthCm ?? dimensions.widthCm);
      const unitHeightCm = Number(content.unitHeightCm ?? dimensions.heightCm);
      if (
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        !Number.isInteger(Number(content.orderItemIndex)) ||
        Number(content.orderItemIndex) < 0 ||
        !content.productId ||
        !validPositiveNumber(content.unitWeightKg) ||
        !validPositiveNumber(unitLengthCm) ||
        !validPositiveNumber(unitWidthCm) ||
        !validPositiveNumber(unitHeightCm)
      ) {
        throw createSnapshotError(
          "Package contents require valid identities, quantities, weight, and dimensions."
        );
      }
      const key = allocationKey({
        orderItemIndex: content.orderItemIndex,
        productId: content.productId,
        variantId: content.variantId,
        warehouseId: plannedPackage.warehouseId,
      });
      addQuantity(packed, key, quantity);
      return {
        orderItemIndex: Number(content.orderItemIndex),
        productId: content.productId,
        variantId: content.variantId || null,
        sku: String(content.sku || ""),
        quantity,
        unitWeightKg: Number(content.unitWeightKg),
        unitLengthCm,
        unitWidthCm,
        unitHeightCm,
      };
    });

    const snapshot = {
      packageNumber: Number(plannedPackage.packageNumber || packageIndex + 1),
      warehouseId: plannedPackage.warehouseId,
      actualWeightKg: Number(plannedPackage.actualWeightKg),
      volumetricWeightKg: Number(plannedPackage.volumetricWeightKg),
      chargeableWeightKg: Number(plannedPackage.chargeableWeightKg),
      lengthCm: Number(plannedPackage.lengthCm),
      widthCm: Number(plannedPackage.widthCm),
      heightCm: Number(plannedPackage.heightCm),
      volumeCm3: Number(plannedPackage.volumeCm3),
      contents,
      ...(Array.isArray(plannedPackage.placements)
        ? {
            placements: plannedPackage.placements.map((placement) => ({
              placementId: String(
                placement.placementId ||
                `package-${plannedPackage.packageNumber || packageIndex + 1}:unit-${placement.orderItemIndex}`
              ),
              packageId: String(
                placement.packageId ||
                `package-${plannedPackage.packageNumber || packageIndex + 1}`
              ),
              orderItemIndex: Number(placement.orderItemIndex),
              productId: placement.productId,
              variantId: placement.variantId || null,
              productName: String(placement.productName || ""),
              sku: String(placement.sku || ""),
              originalDimensionsCm: {
                lengthCm: Number(
                  placement.originalDimensionsCm?.lengthCm ??
                  placement.unitLengthCm ??
                  0
                ),
                widthCm: Number(
                  placement.originalDimensionsCm?.widthCm ??
                  placement.unitWidthCm ??
                  0
                ),
                heightCm: Number(
                  placement.originalDimensionsCm?.heightCm ??
                  placement.unitHeightCm ??
                  0
                ),
              },
              orientedDimensionsCm: {
                lengthCm: Number(
                  placement.orientedDimensionsCm?.lengthCm ??
                  placement.lengthCm
                ),
                widthCm: Number(
                  placement.orientedDimensionsCm?.widthCm ??
                  placement.widthCm
                ),
                heightCm: Number(
                  placement.orientedDimensionsCm?.heightCm ??
                  placement.heightCm
                ),
              },
              xCm: Number(placement.xCm ?? 0),
              yCm: Number(placement.yCm ?? 0),
              zCm: Number(placement.zCm ?? 0),
              orientation: String(
                placement.orientation ||
                placement.rotation ||
                "012"
              ),
              weightKg: Number(
                placement.weightKg ??
                plannedPackage.actualWeightKg
              ),
            })),
          }
        : {}),
      ...(plannedPackage.internalDimensionsCm
        ? { internalDimensionsCm: plannedPackage.internalDimensionsCm }
        : {}),
      ...(Number.isFinite(plannedPackage.occupiedProductVolumeCm3)
        ? { occupiedProductVolumeCm3: plannedPackage.occupiedProductVolumeCm3 }
        : {}),
      ...(Number.isFinite(plannedPackage.spaceUtilizationPercent)
        ? { spaceUtilizationPercent: plannedPackage.spaceUtilizationPercent }
        : {}),
      ...(plannedPackage.packingStrategy
        ? { packingStrategy: plannedPackage.packingStrategy }
        : {}),
      packagingProfileSnapshot: {
        profileId: profile.profileId || null,
        code: String(profile.code),
        name: String(profile.name),
        type: profile.type,
        revision: Number(profile.revision),
        internalDimensionsCm: {
          lengthCm: Number(profile.internalDimensionsCm?.lengthCm),
          widthCm: Number(profile.internalDimensionsCm?.widthCm),
          heightCm: Number(profile.internalDimensionsCm?.heightCm),
        },
        externalDimensionsCm: {
          lengthCm: Number(externalDimensions.lengthCm),
          widthCm: Number(externalDimensions.widthCm),
          heightCm: Number(externalDimensions.heightCm),
        },
        emptyPackagingWeightKg: Number(profile.emptyPackagingWeightKg),
        maxPayloadWeightKg: Number(profile.maxPayloadWeightKg),
      },
    };
    const payloadWeightKg = contents.reduce(
      (total, content) => total + content.unitWeightKg * content.quantity,
      0
    );
    const expectedVolumeCm3 =
      snapshot.packagingProfileSnapshot.externalDimensionsCm.lengthCm *
      snapshot.packagingProfileSnapshot.externalDimensionsCm.widthCm *
      snapshot.packagingProfileSnapshot.externalDimensionsCm.heightCm;
    if (
      !Number.isInteger(snapshot.packageNumber) ||
      snapshot.packageNumber < 1 ||
      ![
        snapshot.packagingProfileSnapshot.internalDimensionsCm.lengthCm,
        snapshot.packagingProfileSnapshot.internalDimensionsCm.widthCm,
        snapshot.packagingProfileSnapshot.internalDimensionsCm.heightCm,
      ].every(validPositiveNumber) ||
      Math.abs(
        snapshot.actualWeightKg -
          payloadWeightKg -
          snapshot.packagingProfileSnapshot.emptyPackagingWeightKg
      ) > 1e-9 ||
      Math.abs(snapshot.lengthCm - externalDimensions.lengthCm) > 1e-9 ||
      Math.abs(snapshot.widthCm - externalDimensions.widthCm) > 1e-9 ||
      Math.abs(snapshot.heightCm - externalDimensions.heightCm) > 1e-9 ||
      Math.abs(snapshot.volumeCm3 - expectedVolumeCm3) > 1e-9 ||
      Math.abs(
        snapshot.chargeableWeightKg -
          Math.max(snapshot.actualWeightKg, snapshot.volumetricWeightKg)
      ) > 1e-9
    ) {
      throw createSnapshotError(
        "Package totals do not reconcile with contents and verified external packaging measurements."
      );
    }
    if (
      ![
        plannedPackage.actualWeightKg,
        plannedPackage.volumetricWeightKg,
        plannedPackage.chargeableWeightKg,
        plannedPackage.lengthCm,
        plannedPackage.widthCm,
        plannedPackage.heightCm,
        plannedPackage.volumeCm3,
      ].every(
        (value) =>
          typeof value === "number" &&
          Number.isFinite(value) &&
          value >= 0
      )
    ) {
      throw createSnapshotError(
        "Final package weights and external dimensions must be resolved before snapshotting."
      );
    }
    if (contents.length === 1) {
      snapshot.orderItemIndex = contents[0].orderItemIndex;
      snapshot.productId = contents[0].productId;
      snapshot.variantId = contents[0].variantId;
      snapshot.quantity = contents[0].quantity;
    }
    return snapshot;
  });

  if (
    expected.size !== packed.size ||
    [...expected].some(([key, quantity]) => packed.get(key) !== quantity)
  ) {
    throw createSnapshotError(
      "Consolidated package contents do not exactly reconcile with ordered quantities and warehouse allocations."
    );
  }

  const snapshot = {
    packingPlanVersion: 2,
    packingMethod: String(plan.packingMethod),
    packages,
  };
  snapshot.fingerprint = hash(snapshot);
  return snapshot;
};

const buildConsolidationIdempotencyInputs = ({
  orderId,
  providerId,
  packagePlanFingerprint,
  warehouseIds,
}) => {
  if (
    !orderId ||
    !providerId ||
    !packagePlanFingerprint ||
    !Array.isArray(warehouseIds) ||
    warehouseIds.some((warehouseId) => !warehouseId)
  ) {
    throw createSnapshotError(
      "Order, provider, package-plan fingerprint, and warehouse IDs are required for idempotency inputs."
    );
  }
  const input = {
    version: 2,
    orderId: String(orderId),
    providerId: String(providerId),
    packagePlanFingerprint: String(packagePlanFingerprint),
    warehouseIds: [...new Set(warehouseIds.map(String))].sort(),
  };
  return {
    ...input,
    key: hash(input),
  };
};

module.exports = {
  buildConsolidatedPackageSnapshot,
  buildConsolidationIdempotencyInputs,
};
