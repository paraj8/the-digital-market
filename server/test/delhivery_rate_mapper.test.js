const test = require("node:test");
const assert = require("node:assert/strict");

const capturedResponses = require("./fixtures/delhivery_rate_responses.json");
const {
  normalizeDelhiveryRateEstimatePayload,
} = require("../src/modules/shipping/providers/delhivery/delhivery_mapper");
const {
  createDelhiveryAdapter,
  createDefaultExpressContract,
} = require("../src/modules/shipping/providers/delhivery/delhivery_adapter");

const makeRateInput = (chargeableWeightGrams) => ({
  origin: { postalCode: "700012" },
  destination: { postalCode: "136118" },
  shippingMode: "S",
  shipmentStatus: "Delivered",
  paymentMode: "prepaid",
  volumetricDivisorCm3PerKg: 5000,
  packages: [{ chargeableWeightKg: chargeableWeightGrams / 1000 }],
});

test("captured Delhivery rate responses map tax-inclusive total amounts", () => {
  const expectedTotals = [65.98, 65.98, 125.92, 205.46];
  for (const [index, fixture] of capturedResponses.entries()) {
    assert.deepEqual(
      normalizeDelhiveryRateEstimatePayload(fixture.response, {
        currency: "INR",
        shipmentStatus: "Delivered",
        chargeableWeightGrams: fixture.chargeableWeightGrams,
        volumetricDivisorCm3PerKg: 5000,
      }),
      {
        estimatedCost: expectedTotals[index],
        currency: "INR",
        estimatedDeliveryDays: null,
        historicalPerformance: null,
      }
    );
  }
});

test("Delhivery rate mapper rejects malformed, mismatched and inconsistent totals", () => {
  const fixture = capturedResponses[0];
  const contractInput = {
    currency: "INR",
    shipmentStatus: "Delivered",
    chargeableWeightGrams: 250,
    volumetricDivisorCm3PerKg: 5000,
  };
  for (const response of [
    null,
    {},
    [],
    [{ ...fixture.response[0], total_amount: "65.98" }],
    [{ ...fixture.response[0], charged_weight: 500 }],
    [{ ...fixture.response[0], divisor: 4000 }],
    [{
      ...fixture.response[0],
      tax_data: { SGST: 5.03, CGST: 5.02 },
    }],
    [{
      ...fixture.response[0],
      total_amount: 65.99,
    }],
  ]) {
    assert.throws(
      () =>
        normalizeDelhiveryRateEstimatePayload(response, contractInput),
      { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
    );
  }
  assert.throws(
    () =>
      normalizeDelhiveryRateEstimatePayload(fixture.response, {
        ...contractInput,
        currency: "",
      }),
    { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
  );
});

test("Delhivery adapter rounds fractional gram weights upward and maps captured rates", async () => {
  let requestOptions;
  const env = {
    DELHIVERY_EXPRESS_API_ENV: "staging",
    DELHIVERY_EXPRESS_STAGING_BASE_URL:
      "https://staging-express.delhivery.com",
    DELHIVERY_EXPRESS_STAGING_TOKEN: "fixture-token",
    DELHIVERY_RATE_CONTRACT_VERIFIED: "true",
    DELHIVERY_RATE_CURRENCY: " inr ",
  };
  const adapter = createDelhiveryAdapter({
    env,
    contract: createDefaultExpressContract({
      rateCurrency: env.DELHIVERY_RATE_CURRENCY,
    }),
    httpClient: async (options) => {
      requestOptions = options;
      return {
        data: [
          {
            ...capturedResponses[0].response[0],
            charged_weight: 251,
          },
        ],
      };
    },
  });

  assert.equal(adapter.getCapabilities().rateEstimation, true);
  const rate = await adapter.rateEstimate({
    ...makeRateInput(250),
    packages: [{ chargeableWeightKg: 0.2505 }],
  });
  assert.equal(rate.estimatedCost, 65.98);
  assert.equal(rate.currency, "INR");
  assert.equal(requestOptions.params.cgm, 251);
  assert.equal(requestOptions.params.md, "S");
  assert.equal(requestOptions.params.ss, "Delivered");
  assert.equal(requestOptions.params.pt, "Pre-paid");
});

test("Delhivery rate estimation remains disabled without explicit contract activation", () => {
  const env = {
    DELHIVERY_EXPRESS_API_ENV: "production",
    DELHIVERY_EXPRESS_PRODUCTION_BASE_URL:
      "https://track.delhivery.com",
    DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "fixture-token",
    DELHIVERY_RATE_CURRENCY: "INR",
  };
  const adapter = createDelhiveryAdapter({
    env,
    contract: createDefaultExpressContract({
      rateCurrency: env.DELHIVERY_RATE_CURRENCY,
    }),
    httpClient: async () => {
      throw new Error("rate must stay gated");
    },
  });
  assert.equal(adapter.getCapabilities().rateEstimation, false);
});
