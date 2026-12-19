const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createDefaultExpressContract,
  createDelhiveryAdapter,
} = require("../src/modules/shipping/providers/delhivery/delhivery_adapter");
const {
  mapDelhiveryDocumentedForwardStatus,
} = require("../src/modules/shipping/providers/delhivery/delhivery_mapper");

test("tracking builder prepares documented single and multiple waybill requests", () => {
  const contract = createDefaultExpressContract();
  assert.deepEqual(contract.buildTrackingRequest({ awb: "awb-1" }).params, {
    waybill: "awb-1",
  });
  assert.deepEqual(
    contract.buildTrackingRequest({
      awbs: ["awb-1", "awb-2"],
      refIds: "order-1,order-2",
    }).params,
    {
      waybill: "awb-1,awb-2",
      ref_ids: "order-1,order-2",
    }
  );
  assert.equal(
    contract.buildTrackingRequest({
      awb: Array.from({ length: 50 }, (_, index) => `awb-${index + 1}`).join(","),
    }).params.waybill.split(",").length,
    50
  );
});

test("tracking builder rejects empty, duplicate, malformed and more than 50 AWBs", () => {
  const build = createDefaultExpressContract().buildTrackingRequest;
  for (const input of [
    {},
    { awb: "" },
    { awbs: ["awb-1", "awb-1"] },
    { awbs: ["awb-1", "awb-2", ...Array.from({ length: 49 }, (_, i) => `awb-${i + 3}`)] },
    { awbs: ["awb-1", "awb,2"] },
    { awbs: ["awb-1"], refIds: ["order-1"] },
  ]) {
    assert.throws(() => build(input), {
      code: input.refIds
        ? "SHIPPING_TRACKING_REFERENCE_INVALID"
        : "SHIPPING_TRACKING_WAYBILL_INVALID",
    });
  }
});

test("documented forward and RTO status pairs map to supported internal statuses", () => {
  const documented = [
    ["UD", "Manifested", "shipment_created"],
    ["UD", "Not Picked", "shipment_created"],
    ["UD", "In Transit", "in_transit"],
    ["UD", "Pending", "in_transit"],
    ["UD", "Dispatched", "out_for_delivery"],
    ["DL", "Delivered", "delivered"],
    ["RT", "In Transit", "return_to_origin"],
    ["RT", "Pending", "return_to_origin"],
    ["RT", "Dispatched", "return_to_origin"],
    ["DL", "RTO", "return_to_origin"],
  ];
  for (const [type, status, expected] of documented) {
    assert.equal(mapDelhiveryDocumentedForwardStatus(type, status), expected);
  }
});

test("undocumented attempts, exceptions and lost states remain unknown", () => {
  for (const [type, status] of [
    ["UD", "Picked Up"],
    ["UD", "Delivery Attempted"],
    ["UD", "Exception"],
    ["UD", "Lost"],
    ["PP", "Scheduled"],
    ["UN", "anything"],
  ]) {
    assert.equal(mapDelhiveryDocumentedForwardStatus(type, status), "unknown");
  }
});

test("polling and webhook capabilities remain disabled without verified contracts", async () => {
  let requests = 0;
  const adapter = createDelhiveryAdapter({
    env: {
      DELHIVERY_EXPRESS_API_ENV: "production",
      DELHIVERY_EXPRESS_PRODUCTION_BASE_URL: "https://track.delhivery.com",
      DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "synthetic-token-for-test",
    },
    httpClient: async () => {
      requests += 1;
      throw new Error("Unexpected carrier request");
    },
  });
  const capabilities = adapter.getCapabilities();
  assert.equal(capabilities.tracking, false);
  assert.equal(capabilities.trackingWebhookVerification, false);
  await assert.rejects(adapter.trackShipment({ awb: "awb-1" }), {
    code: "SHIPPING_OPERATION_UNSUPPORTED",
  });
  await assert.rejects(
    adapter.verifyTrackingWebhook({
      headers: {},
      rawBody: Buffer.from("{}"),
    }),
    { code: "SHIPPING_OPERATION_UNSUPPORTED" }
  );
  assert.equal(requests, 0);
});
