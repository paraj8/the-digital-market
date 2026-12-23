const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createDelhiveryAdapter,
  createDefaultExpressContract,
} = require("../src/modules/shipping/providers/delhivery/delhivery_adapter");
const {
  buildDelhiveryShipmentRequest,
  normalizeDelhiveryShipmentPayload,
} = require("../src/modules/shipping/providers/delhivery/delhivery_mapper");

const productionTestEnv = {
  DELHIVERY_EXPRESS_API_ENV: "production",
  DELHIVERY_EXPRESS_PRODUCTION_BASE_URL: "https://track.delhivery.com",
  DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "synthetic-token-for-test",
  DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED: "true",
  DELHIVERY_RATE_CURRENCY: "INR",
  DELHIVERY_RATE_CONTRACT_VERIFIED: "true",
};

const singlePrepaidShipment = {
  providerOrderReference: "dlv_unique-test-reference",
  warehouse: {
    warehouseName: "Dispatch warehouse",
    contactPerson: "Dispatch",
    addressLine1: "Warehouse road",
    city: "Gurugram",
    state: "Haryana",
    country: "India",
    postalCode: "122003",
    phone: "9876543210",
    pickupLocationName: "Registered Pickup",
  },
  destination: {
    fullName: "Synthetic recipient",
    phone: "9999999999",
    addressLine1: "Test address",
    city: "Gurugram",
    state: "Haryana",
    country: "India",
    postalCode: "122002",
    addressType: "home",
  },
  paymentMode: "prepaid",
  packages: [
    {
      quantity: 1,
      actualWeightKg: 0.251,
      lengthCm: 20,
      widthCm: 15,
      heightCm: 10,
    },
  ],
  declaredAmount: 1250,
  quantity: 1,
  productsDescription: "Synthetic item",
};

test("production manual-testing mode exposes implemented shipment operations only in production", () => {
  const production = createDelhiveryAdapter({
    env: productionTestEnv,
    httpClient: async () => ({ status: 200, data: {} }),
  });
  const capabilities = production.getCapabilities();
  assert.equal(capabilities.manualTestingEnabled, true);
  assert.equal(capabilities.shipmentCreation, true);
  assert.equal(capabilities.shipmentReconciliation, true);
  assert.equal(capabilities.cancellationReconciliation, true);
  assert.equal(capabilities.cancellation, true);
  assert.equal(capabilities.labelRetrieval, true);
  assert.equal(capabilities.tracking, true);
  assert.equal(
    capabilities.operationStatuses.createShipment,
    "manual_testing"
  );

  const staging = createDelhiveryAdapter({
    env: {
      ...productionTestEnv,
      DELHIVERY_EXPRESS_API_ENV: "staging",
      DELHIVERY_EXPRESS_STAGING_BASE_URL:
        "https://staging-express.delhivery.com",
      DELHIVERY_EXPRESS_STAGING_TOKEN: "synthetic-staging-token",
    },
    httpClient: async () => ({ status: 200, data: {} }),
  });
  assert.equal(staging.getCapabilities().manualTestingEnabled, false);
  assert.equal(staging.getCapabilities().shipmentCreation, false);
});

test("shipment request uses documented prepaid single-package fields and sanitizes response diagnostics", async () => {
  let requestOptions;
  const adapter = createDelhiveryAdapter({
    env: productionTestEnv,
    httpClient: async (options) => {
      requestOptions = options;
      return {
        status: 200,
        data: {
          success: true,
          waybill: "SYNTHETIC-AWB",
          name: "Synthetic recipient",
          phone: "9999999999",
        },
      };
    },
  });

  const result = await adapter.createShipment(singlePrepaidShipment);
  const encoded = new URLSearchParams(requestOptions.data);
  const manifest = JSON.parse(encoded.get("data"));
  const shipment = manifest.shipments[0];
  assert.equal(requestOptions.method, "POST");
  assert.equal(
    requestOptions.url,
    "https://track.delhivery.com/api/cmu/create.json"
  );
  assert.equal(requestOptions.headers.Authorization, "Token synthetic-token-for-test");
  assert.equal(encoded.get("format"), "json");
  assert.equal(shipment.order, "dlv_unique-test-reference");
  assert.equal(shipment.payment_mode, "Prepaid");
  assert.equal(shipment.weight, 251);
  assert.equal(shipment.total_amount, 1250);
  assert.equal(manifest.pickup_location.name, "Registered Pickup");
  assert.equal(result.outcome, "confirmed");
  assert.equal(result.awb, "SYNTHETIC-AWB");
  const diagnostic = JSON.stringify(result.providerDiagnostic);
  assert.equal(diagnostic.includes("9999999999"), false);
  assert.equal(diagnostic.includes("Synthetic recipient"), false);
  assert.equal(diagnostic.includes("synthetic-token-for-test"), false);
});

test("unknown mutation responses remain explicit and are never treated as success", async () => {
  const adapter = createDelhiveryAdapter({
    env: productionTestEnv,
    httpClient: async () => ({
      status: 200,
      data: { message: "Accepted for processing" },
    }),
  });

  const result = await adapter.createShipment(singlePrepaidShipment);
  assert.equal(result.outcome, "unknown");
  assert.equal(result.awb, null);
});

test("shipment mapping keeps conflicting and mixed-record evidence from becoming success", () => {
  const shipmentReference = "dlv_test-reference";
  const confirmed = normalizeDelhiveryShipmentPayload(
    { success: true, waybill: "SYNTHETIC-AWB" },
    { shipmentReference }
  );
  assert.deepEqual(confirmed, {
    outcome: "confirmed",
    shipmentReference,
    awb: "SYNTHETIC-AWB",
    actualCourierCost: null,
  });

  for (const response of [
    {
      success: true,
      successful: false,
      waybill: "SYNTHETIC-AWB",
    },
    { status: "rejected", waybill: "SYNTHETIC-AWB" },
    {
      success: true,
      shipments: [{ success: false, waybill: "SYNTHETIC-AWB" }],
    },
    {
      success: true,
      shipments: [
        { success: true, waybill: "SYNTHETIC-AWB-1" },
        { success: false, waybill: "SYNTHETIC-AWB-2" },
      ],
    },
  ]) {
    assert.equal(
      normalizeDelhiveryShipmentPayload(response, { shipmentReference })
        .outcome,
      "partial"
    );
  }

  assert.equal(
    normalizeDelhiveryShipmentPayload(
      { success: false, waybill: "SYNTHETIC-AWB" },
      { shipmentReference }
    ).outcome,
    "partial"
  );
  assert.equal(
    normalizeDelhiveryShipmentPayload(
      {
        success: true,
        awb: "SYNTHETIC-AWB-1",
        data: { awb: "SYNTHETIC-AWB-2" },
      },
      { shipmentReference }
    ).outcome,
    "unknown"
  );
});

test("the observed Delhivery warehouse rejection is retained as a safe, non-retryable diagnostic", async () => {
  const adapter = createDelhiveryAdapter({
    env: productionTestEnv,
    httpClient: async () => ({
      status: 200,
      data: {
        success: false,
        upload_wbn: null,
        packages: [],
        rmk: "ClientWarehouse matching query does not exist",
        error: true,
        package_count: 1,
        prepaid_count: 1,
      },
    }),
  });

  const result = await adapter.createShipment(singlePrepaidShipment);
  assert.equal(result.outcome, "rejected");
  assert.equal(result.failureCode, "CLIENT_WAREHOUSE_NOT_FOUND");
  assert.equal(result.awb, null);
  assert.equal(result.providerDiagnostic.httpStatus, 200);
  const response = result.providerDiagnostic.response.fields;
  assert.equal(response.success, false);
  assert.equal(response.upload_wbn, null);
  assert.deepEqual(response.packages, {
    type: "array",
    length: 0,
    items: [],
  });
  assert.equal(
    response.rmk,
    "ClientWarehouse matching query does not exist"
  );
  assert.equal(response.error, true);
  assert.equal(response.package_count, 1);
  assert.equal(response.prepaid_count, 1);
  const diagnostic = JSON.stringify(result.providerDiagnostic);
  assert.equal(diagnostic.includes("9876543210"), false);
  assert.equal(diagnostic.includes("9999999999"), false);
  assert.equal(diagnostic.includes("synthetic-token-for-test"), false);
});

test("safe rejection diagnostics redact private data embedded in provider messages", async () => {
  const adapter = createDelhiveryAdapter({
    env: productionTestEnv,
    httpClient: async () => ({
      status: 200,
      data: {
        success: false,
        upload_wbn: null,
        packages: [],
        rmk: "Failure for Synthetic recipient 9999999999 122002",
        error: true,
        package_count: 1,
        prepaid_count: 1,
      },
    }),
  });
  const result = await adapter.createShipment(singlePrepaidShipment);
  const diagnostic = JSON.stringify(result.providerDiagnostic);
  assert.equal(diagnostic.includes("Synthetic recipient"), false);
  assert.equal(diagnostic.includes("9999999999"), false);
  assert.equal(diagnostic.includes("122002"), false);
});

test("shipment request preserves the exact registered pickup-location name", () => {
  const input = {
    ...singlePrepaidShipment,
    warehouse: {
      ...singlePrepaidShipment.warehouse,
      pickupLocationName: "  Registered Pickup  ",
    },
  };
  const request = buildDelhiveryShipmentRequest(input);
  const manifest = JSON.parse(
    new URLSearchParams(request.data).get("data")
  );
  assert.equal(manifest.pickup_location.name, "  Registered Pickup  ");
});

test("tracking accepts only documented status pairs and unknown cancellation bodies stay unknown", async () => {
  const adapter = createDelhiveryAdapter({
    env: productionTestEnv,
    httpClient: async (options) => {
      if (options.url.includes("/api/v1/packages/json/")) {
        return {
          status: 200,
          data: {
            ShipmentData: [
              {
                Waybill: "SYNTHETIC-AWB",
                Scans: [
                  {
                    StatusType: "UD",
                    Status: "In Transit",
                    StatusDateTime: "2026-12-19T10:00:00Z",
                  },
                ],
              },
            ],
          },
        };
      }
      return { status: 200, data: { success: true } };
    },
  });

  const tracking = await adapter.trackShipment({ awb: "SYNTHETIC-AWB" });
  assert.equal(tracking.outcome, "recognized");
  assert.equal(tracking.status, "in_transit");
  assert.equal(tracking.events.length, 1);
  const cancellation = await adapter.cancelShipment({
    awb: "SYNTHETIC-AWB",
  });
  assert.equal(cancellation.outcome, "unrecognized");
});

test("cancellation reconciliation requires a cancellation scan for the requested AWB", async () => {
  const makeAdapter = (waybill, scan) =>
    createDelhiveryAdapter({
      env: productionTestEnv,
      httpClient: async () => ({
        status: 200,
        data: {
          ShipmentData: [
            {
              Waybill: waybill,
              Scans: [scan],
            },
          ],
        },
      }),
    });

  const confirmed = await makeAdapter("SYNTHETIC-AWB", {
    StatusType: "CN",
    Status: "Cancelled",
  }).reconcileShipment({
    reconciliationTarget: "cancellation",
    awb: "SYNTHETIC-AWB",
  });
  assert.equal(confirmed.status, "cancelled");
  assert.equal(confirmed.awb, "SYNTHETIC-AWB");

  const mismatched = await makeAdapter("OTHER-AWB", {
    StatusType: "CN",
    Status: "Cancelled",
  }).reconcileShipment({
    reconciliationTarget: "cancellation",
    awb: "SYNTHETIC-AWB",
  });
  assert.equal(mismatched.status, "unknown");

  const rtoOnly = await makeAdapter("SYNTHETIC-AWB", {
    StatusType: "RT",
    Status: "In Transit",
  }).reconcileShipment({
    reconciliationTarget: "cancellation",
    awb: "SYNTHETIC-AWB",
  });
  assert.equal(rtoOnly.status, "unknown");
});

test("labels use documented A4/4R parameters and accept only secure PDF URLs", async () => {
  let requestOptions;
  const adapter = createDelhiveryAdapter({
    env: productionTestEnv,
    httpClient: async (options) => {
      requestOptions = options;
      return {
        status: 200,
        data: "https://documents.example.test/synthetic-label.pdf",
      };
    },
  });
  const label = await adapter.retrieveLabel({
    awb: "SYNTHETIC-AWB",
    pdfSize: "4R",
  });
  assert.deepEqual(requestOptions.params, {
    wbns: "SYNTHETIC-AWB",
    pdf: "true",
    pdf_size: "4R",
  });
  assert.equal(label.url, "https://documents.example.test/synthetic-label.pdf");
  assert.equal(label.contentType, "application/pdf");

  assert.throws(
    () => createDefaultExpressContract().buildLabelRequest({
      awb: "SYNTHETIC-AWB",
      pdfSize: "Letter",
    }),
    { code: "DELHIVERY_OPERATION_INPUT_INVALID" }
  );
});
