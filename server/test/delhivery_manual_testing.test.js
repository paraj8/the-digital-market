const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createDelhiveryAdapter,
  createDefaultExpressContract,
} = require("../src/modules/shipping/providers/delhivery/delhivery_adapter");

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

test("unrecognized mutation responses remain explicit and are never treated as success", async () => {
  const adapter = createDelhiveryAdapter({
    env: productionTestEnv,
    httpClient: async () => ({
      status: 200,
      data: { message: "Accepted for processing" },
    }),
  });

  const result = await adapter.createShipment(singlePrepaidShipment);
  assert.equal(result.outcome, "unrecognized");
  assert.equal(result.awb, null);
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
