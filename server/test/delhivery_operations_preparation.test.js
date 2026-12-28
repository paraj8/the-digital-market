const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildDelhiveryLabelRequest,
  validateDelhiveryLabelDocument,
  groupPickupReadiness,
  buildDelhiveryPickupRequest,
} = require("../src/modules/shipping/providers/delhivery/delhivery_operations_preparation");
const {
  createDelhiveryAdapter,
} = require("../src/modules/shipping/providers/delhivery/delhivery_adapter");
const Shipment = require("../src/modules/shipping/shipment_model");

const makeShipment = (overrides = {}) => ({
  providerId: "delhivery",
  bookingState: "booked",
  awb: "1234567890",
  orderStatus: "processing",
  warehouse: {
    warehouseId: "warehouse-1",
    warehouseName: "North",
    warehouseCode: "NORTH",
  },
  packages: [{ packageNumber: 1 }, { packageNumber: 2 }],
  tracking: { status: "shipment_created", handedOverAt: null },
  ...overrides,
});

const makePickupInput = (overrides = {}) => ({
  warehouseId: "warehouse-1",
  pickupLocationName: "  Registered Pickup  ",
  pickupLocationVerified: true,
  pickupDate: "2026-12-19",
  pickupTime: "11:00:00",
  shipments: [makeShipment()],
  expectedPackageCount: 2,
  duplicatePickupConfirmed: true,
  automaticPickupChecked: true,
  ...overrides,
});

test("Delhivery label request requires an AWB and a documented size", () => {
  assert.throws(() => buildDelhiveryLabelRequest({ awb: "" }), {
    code: "DELHIVERY_OPERATION_INPUT_INVALID",
  });
  assert.throws(
    () => buildDelhiveryLabelRequest({ awb: "123456", pdfSize: "Letter" }),
    { code: "DELHIVERY_OPERATION_INPUT_INVALID" }
  );
  assert.deepEqual(buildDelhiveryLabelRequest({ awb: "123456", pdfSize: "4R" }), {
    method: "GET",
    path: "/api/p/packing_slip",
    params: { wbns: "123456", pdf: "true", pdf_size: "4R" },
  });
  assert.equal(
    buildDelhiveryLabelRequest({ awb: "123456" }).params.pdf_size,
    "A4"
  );
});

test("label documents reject unsafe URLs and non-PDF content types", () => {
  assert.deepEqual(
    validateDelhiveryLabelDocument({
      url: "https://documents.example.test/label.pdf?temporary=signature",
      contentType: "application/pdf",
    }),
    {
      url: "https://documents.example.test/label.pdf?temporary=signature",
      contentType: "application/pdf",
    }
  );
  for (const url of [
    "http://documents.example.test/label.pdf",
    "https://user:password@documents.example.test/label.pdf",
    "https://localhost/label.pdf",
    "https://service.internal/label.pdf",
  ]) {
    assert.throws(
      () =>
        validateDelhiveryLabelDocument({
          url,
          contentType: "application/pdf",
        }),
      { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
    );
  }
  assert.throws(
    () =>
      validateDelhiveryLabelDocument({
        url: "https://documents.example.test/label.pdf",
        contentType: "text/html",
      }),
    { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
  );
});

test("pickup preparation preserves the registered name and counts physical packages", () => {
  const shipment = makeShipment();
  const initialTrackingStatus = shipment.tracking.status;
  const request = buildDelhiveryPickupRequest(
    makePickupInput({ shipments: [shipment] })
  );
  assert.deepEqual(request.data, {
    pickup_location: "  Registered Pickup  ",
    pickup_date: "2026-12-19",
    pickup_time: "11:00:00",
    expected_package_count: 2,
  });
  assert.equal(request.method, "POST");
  assert.equal(request.path, "/fm/request/new/");
  assert.equal(shipment.tracking.status, initialTrackingStatus);
});

test("pickup preparation rejects missing or unverified registered locations", () => {
  for (const location of [
    { pickupLocationName: "", pickupLocationVerified: true },
    { pickupLocationName: "North", pickupLocationVerified: false },
  ]) {
    assert.throws(
      () => buildDelhiveryPickupRequest(makePickupInput(location)),
      { code: "DELHIVERY_OPERATION_INPUT_INVALID" }
    );
  }
});

test("pickup preparation rejects invalid dates, times, counts and duplicate uncertainty", () => {
  for (const input of [
    { pickupDate: "2026-02-30" },
    { pickupDate: "19-12-2026" },
    { pickupTime: "25:00:00" },
    { expectedPackageCount: 1 },
    { duplicatePickupConfirmed: false },
    { automaticPickupChecked: false },
  ]) {
    assert.throws(
      () => buildDelhiveryPickupRequest(makePickupInput(input)),
      { code: "DELHIVERY_OPERATION_INPUT_INVALID" }
    );
  }
});

test("pickup preparation excludes unbooked, cancelled, scheduled and collected shipments", () => {
  for (const shipment of [
    makeShipment({ bookingState: "booking_unknown" }),
    makeShipment({ orderStatus: "cancelled" }),
    makeShipment({ tracking: { status: "pickup_scheduled" } }),
    makeShipment({ tracking: { status: "picked_up" } }),
    makeShipment({ tracking: { status: "in_transit" } }),
  ]) {
    assert.throws(
      () =>
        buildDelhiveryPickupRequest(
          makePickupInput({
            shipments: [shipment],
            expectedPackageCount: 2,
          })
        ),
      { code: "DELHIVERY_OPERATION_INPUT_INVALID" }
    );
  }
});

test("pickup readiness groups package counts by warehouse and blocks unverified mappings", () => {
  const groups = groupPickupReadiness(
    [
      makeShipment(),
      makeShipment({
        warehouse: {
          warehouseId: "warehouse-2",
          warehouseName: "South",
          warehouseCode: "SOUTH",
        },
        packages: [{ packageNumber: 1 }],
      }),
    ],
    [
      {
        _id: "warehouse-1",
        isActive: true,
        delhiveryPickupLocationName: "North pickup",
        delhiveryPickupLocationVerifiedAt: new Date(),
        delhiveryPickupLocationVerifiedBy: "admin-1",
      },
      {
        _id: "warehouse-2",
        isActive: true,
        delhiveryPickupLocationName: "South pickup",
      },
    ]
  );
  assert.equal(groups.length, 2);
  assert.equal(groups[0].candidatePackageCount, 2);
  assert.equal(groups[0].schedulingEnabled, false);
  assert.equal(groups[1].candidatePackageCount, 0);
  assert.equal(groups[1].pickupLocationStatus, "unverified");
});

test("pickup request preparation rejects packages from multiple warehouses", () => {
  assert.throws(
    () =>
      buildDelhiveryPickupRequest(
        makePickupInput({
          shipments: [
            makeShipment(),
            makeShipment({
              warehouse: {
                warehouseId: "warehouse-2",
                warehouseName: "South",
                warehouseCode: "SOUTH",
              },
            }),
          ],
          expectedPackageCount: 4,
        })
      ),
    { code: "DELHIVERY_OPERATION_INPUT_INVALID" }
  );
});

test("Delhivery label requests require a configured runtime before any request", async () => {
  const previousManual =
    process.env.DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED;
  const previousToken = process.env.DELHIVERY_EXPRESS_PRODUCTION_TOKEN;
  delete process.env.DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED;
  delete process.env.DELHIVERY_EXPRESS_PRODUCTION_TOKEN;
  try {
  let requests = 0;
  const adapter = createDelhiveryAdapter({
    contract: {
      verified: true,
      buildLabelRequest: () => ({
        method: "GET",
        path: "/api/p/packing_slip",
      }),
      mapLabelResponse: () => ({ url: "https://documents.example.test/x.pdf" }),
    },
    httpClient: async () => {
      requests += 1;
      throw new Error("Unexpected request");
    },
  });
  assert.equal(adapter.getCapabilities().labelRetrieval, false);
  assert.notEqual(adapter.getCapabilities().pickupScheduling, true);
  await assert.rejects(
    adapter.retrieveLabel({ awb: "1234567890" }),
    { code: "DELHIVERY_API_CONTRACT_NOT_CONFIGURED" }
  );
  assert.equal(requests, 0);
  } finally {
    if (previousManual === undefined) {
      delete process.env.DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED;
    } else {
      process.env.DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED = previousManual;
    }
    if (previousToken === undefined) {
      delete process.env.DELHIVERY_EXPRESS_PRODUCTION_TOKEN;
    } else {
      process.env.DELHIVERY_EXPRESS_PRODUCTION_TOKEN = previousToken;
    }
  }
});

test("pickup scheduling stays unavailable because uncertain outcomes are not reconcilable", () => {
  const adapter = createDelhiveryAdapter();
  assert.notEqual(adapter.getCapabilities().pickupScheduling, true);
  assert.equal(adapter.schedulePickup, undefined);
});

test("Delhivery label URLs are not exposed in serialized shipment responses", () => {
  const shipment = new Shipment({
    providerId: "delhivery",
    label: {
      url: "https://documents.example.test/label.pdf?token=private",
      contentType: "application/pdf",
    },
  });
  assert.equal(shipment.toJSON().label.url, null);
});
