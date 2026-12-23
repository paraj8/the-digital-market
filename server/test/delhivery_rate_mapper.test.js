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
  const expectedTotals = [65.98, 65.98, 125.92, 205.46, 39.07];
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

test("the captured 231 g response normalizes with the booking divisor and rejects a missing divisor", () => {
  const fixture = capturedResponses.find(
    (response) => response.chargeableWeightGrams === 231
  );
  assert.ok(fixture);
  assert.deepEqual(
    normalizeDelhiveryRateEstimatePayload(fixture.response, {
      currency: "INR",
      shipmentStatus: "Delivered",
      chargeableWeightGrams: 231,
      volumetricDivisorCm3PerKg: 5000,
    }),
    {
      estimatedCost: 39.07,
      currency: "INR",
      estimatedDeliveryDays: null,
      historicalPerformance: null,
    }
  );
  assert.throws(
    () =>
      normalizeDelhiveryRateEstimatePayload(fixture.response, {
        currency: "INR",
        shipmentStatus: "Delivered",
        chargeableWeightGrams: 231,
        volumetricDivisorCm3PerKg: undefined,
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

test("Delhivery rate inputs are validated before any provider request", async () => {
  let requestCount = 0;
  const env = {
    DELHIVERY_EXPRESS_API_ENV: "production",
    DELHIVERY_EXPRESS_PRODUCTION_BASE_URL: "https://track.delhivery.com",
    DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "fixture-token",
    DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED: "true",
    DELHIVERY_RATE_CONTRACT_VERIFIED: "true",
    DELHIVERY_RATE_CURRENCY: "INR",
  };
  const adapter = createDelhiveryAdapter({
    env,
    contract: createDefaultExpressContract({ rateCurrency: "INR" }),
    httpClient: async () => {
      requestCount += 1;
      return { status: 200, data: capturedResponses[0].response };
    },
  });
  const validInput = {
    ...makeRateInput(231),
    packages: [{ chargeableWeightKg: 0.2304 }],
  };
  assert.equal(adapter.validateRateEstimateInput(validInput).params.cgm, 231);
  assert.throws(
    () =>
      adapter.validateRateEstimateInput({
        ...validInput,
        volumetricDivisorCm3PerKg: undefined,
      }),
    { code: "DELHIVERY_RATE_DIVISOR_INVALID" }
  );
  await assert.rejects(
    adapter.rateEstimate({
      ...validInput,
      volumetricDivisorCm3PerKg: undefined,
    }),
    { code: "DELHIVERY_RATE_DIVISOR_INVALID" }
  );
  assert.equal(requestCount, 0);
});

test("rate cache separates normalization context and raw diagnostics", async () => {
  let requestCount = 0;
  const fixture = capturedResponses.find(
    (response) => response.chargeableWeightGrams === 231
  );
  const env = {
    DELHIVERY_EXPRESS_API_ENV: "production",
    DELHIVERY_EXPRESS_PRODUCTION_BASE_URL: "https://track.delhivery.com",
    DELHIVERY_EXPRESS_PRODUCTION_TOKEN: "fixture-token",
    DELHIVERY_PRODUCTION_MANUAL_TESTING_ENABLED: "true",
    DELHIVERY_RATE_CONTRACT_VERIFIED: "true",
    DELHIVERY_RATE_CURRENCY: "INR",
  };
  const adapter = createDelhiveryAdapter({
    env,
    contract: createDefaultExpressContract({ rateCurrency: "INR" }),
    httpClient: async () => {
      requestCount += 1;
      return { status: 200, data: fixture.response };
    },
  });
  const input = {
    ...makeRateInput(231),
    packages: [{ chargeableWeightKg: 0.2304 }],
  };

  assert.equal((await adapter.rateEstimate(input)).estimatedCost, 39.07);
  assert.deepEqual(
    await adapter.readOnlyDiagnostic("rateEstimate", input),
    { status: 200, data: fixture.response }
  );
  await assert.rejects(
    adapter.rateEstimate({
      ...input,
      volumetricDivisorCm3PerKg: 4000,
    }),
    { code: "SHIPPING_PROVIDER_RESPONSE_INVALID" }
  );
  assert.equal(requestCount, 3);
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
