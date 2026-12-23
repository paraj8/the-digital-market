const test = require("node:test");
const assert = require("node:assert/strict");
const {
  applyPickupLocationVerification,
  normalizeWarehouseData,
} = require("../src/modules/warehouses/warehouse_service");

const warehouseInput = {
  name: "Main fulfilment warehouse",
  code: "MAIN",
  contactPerson: "Warehouse Contact",
  phone: "5550100",
  email: "",
  addressLine1: "10 Depot Road",
  addressLine2: "",
  city: "Origin City",
  state: "Origin State",
  postalCode: "200001",
  country: "India",
  isActive: true,
};

test("warehouse pickup location is optional and does not inherit the internal warehouse name", () => {
  const normalized = normalizeWarehouseData(warehouseInput);
  assert.equal(normalized.delhiveryPickupLocationName, null);
});

test("warehouse pickup location preserves exact case and spacing when explicitly supplied", () => {
  const registeredName = "  Main Depot - East  ";
  const normalized = normalizeWarehouseData({
    ...warehouseInput,
    delhiveryPickupLocationName: registeredName,
  });
  assert.equal(normalized.delhiveryPickupLocationName, registeredName);
});

test("pickup location verification records explicit actor and timestamp and is cleared when mapping changes", () => {
  const warehouse = {
    delhiveryPickupLocationName: "Registered Main",
    delhiveryPickupLocationVerifiedAt: null,
    delhiveryPickupLocationVerifiedBy: null,
  };
  const actorId = "0123456789abcdef01234567";
  const verifiedAt = new Date("2026-12-18T00:00:00.000Z");
  applyPickupLocationVerification(
    warehouse,
    { delhiveryPickupLocationVerified: true },
    "Registered Main",
    actorId,
    verifiedAt
  );
  assert.equal(warehouse.delhiveryPickupLocationVerifiedAt, verifiedAt);
  assert.equal(warehouse.delhiveryPickupLocationVerifiedBy, actorId);

  warehouse.delhiveryPickupLocationName = "Registered Main Updated";
  applyPickupLocationVerification(
    warehouse,
    {},
    "Registered Main",
    actorId,
    verifiedAt
  );
  assert.equal(warehouse.delhiveryPickupLocationVerifiedAt, null);
  assert.equal(warehouse.delhiveryPickupLocationVerifiedBy, null);
});

test("legacy warehouse data receives no inferred pickup mapping or verification", () => {
  const normalized = normalizeWarehouseData(warehouseInput, {
    ...warehouseInput,
    delhiveryPickupLocationName: undefined,
  });
  const warehouse = { ...normalized };
  applyPickupLocationVerification(warehouse, {}, null, null);
  assert.equal(warehouse.delhiveryPickupLocationName, null);
  assert.equal(warehouse.delhiveryPickupLocationVerifiedAt, null);
  assert.equal(warehouse.delhiveryPickupLocationVerifiedBy, null);
});

test("explicit administrator re-verification clears a provider rejection review flag", () => {
  const verifiedAt = new Date("2026-12-22T00:00:00.000Z");
  const warehouse = {
    delhiveryPickupLocationName: "Jamnagar",
    delhiveryPickupLocationVerifiedAt: new Date("2026-12-21T00:00:00.000Z"),
    delhiveryPickupLocationVerifiedBy: "0123456789abcdef01234567",
    delhiveryPickupLocationReviewRequiredAt: new Date(
      "2026-12-21T12:00:00.000Z"
    ),
    delhiveryPickupLocationReviewReason: "CLIENT_WAREHOUSE_NOT_FOUND",
  };
  applyPickupLocationVerification(
    warehouse,
    { delhiveryPickupLocationVerified: true },
    "Jamnagar",
    "1123456789abcdef01234567",
    verifiedAt
  );
  assert.equal(warehouse.delhiveryPickupLocationVerifiedAt, verifiedAt);
  assert.equal(
    warehouse.delhiveryPickupLocationVerifiedBy,
    "1123456789abcdef01234567"
  );
  assert.equal(warehouse.delhiveryPickupLocationReviewRequiredAt, null);
  assert.equal(warehouse.delhiveryPickupLocationReviewReason, null);
});
