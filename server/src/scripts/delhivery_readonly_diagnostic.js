const path = require("path");
const dotenv = require("dotenv");
const { createDelhiveryAdapter } = require(
  "../modules/shipping/providers/delhivery/delhivery_adapter"
);
const { getDelhiveryRuntimeConfig } = require(
  "../modules/shipping/shipping_config"
);
const { normalizeIndianPinCode } = require(
  "../modules/shipping/serviceability_evidence"
);

const USAGE =
  "Usage: npm run delhivery:readonly-diagnostic -- --execute-read-only --environment production --operations <serviceability,expectedTat,rateEstimate> [--pins <comma-separated-PINs>] [--origin-pin <PIN> --destination-pin <PIN> --transport-mode <S|E|N>] [--shipment-status Delivered --confirm-pre-shipment-status-verified --weights-grams 250,500,1000,2000]";

const parseArguments = (args) => {
  const values = new Map();
  const allowedOptions = new Set([
    "--environment",
    "--operations",
    "--pins",
    "--origin-pin",
    "--destination-pin",
    "--transport-mode",
    "--shipment-status",
    "--weights-grams",
  ]);
  const booleanOptions = new Set([
    "--execute-read-only",
    "--confirm-pre-shipment-status-verified",
  ]);
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (booleanOptions.has(argument)) {
      if (values.has(argument)) {
        throw new Error(`Duplicate option: ${argument}.`);
      }
      values.set(argument, true);
      continue;
    }
    if (!allowedOptions.has(argument) || index + 1 >= args.length) {
      throw new Error(USAGE);
    }
    if (values.has(argument)) {
      throw new Error(`Duplicate option: ${argument}.`);
    }
    values.set(argument, args[index + 1]);
    index += 1;
  }
  if (!values.has("--execute-read-only")) {
    throw new Error(
      `No request was made. Add --execute-read-only only when ready to send these read-only diagnostics. ${USAGE}`
    );
  }

  const environment = values.get("--environment");
  if (environment !== "production") {
    throw new Error(
      `The read-only verification requires explicit --environment production. ${USAGE}`
    );
  }
  const operations = String(values.get("--operations") || "")
    .split(",")
    .map((operation) => operation.trim());
  if (
    operations.length === 0 ||
    operations.some(
      (operation) =>
        !["serviceability", "expectedTat", "rateEstimate"].includes(
          operation
        )
    ) ||
    new Set(operations).size !== operations.length
  ) {
    throw new Error(`Invalid diagnostic inputs. ${USAGE}`);
  }

  const input = {
    environment,
    operations,
  };
  if (operations.includes("serviceability")) {
    const rawPins = String(values.get("--pins") || "")
      .split(",")
      .map((pin) => pin.trim())
      .filter(Boolean);
    if (
      rawPins.length < 1 ||
      rawPins.length > 10 ||
      new Set(rawPins).size !== rawPins.length ||
      rawPins.some((pin) => !/^[1-9]\d{5}$/.test(pin))
    ) {
      throw new Error(`Invalid serviceability PINs. ${USAGE}`);
    }
    input.pins = rawPins.map(normalizeIndianPinCode);
  } else if (values.has("--pins")) {
    throw new Error(`--pins requires serviceability in --operations. ${USAGE}`);
  }

  if (operations.includes("rateEstimate")) {
    if (operations.length !== 1) {
      throw new Error(
        `Rate diagnostics must be run separately from other operations. ${USAGE}`
      );
    }
    const transportMode = values.get("--transport-mode");
    const shipmentStatus = values.get("--shipment-status");
    const weightsGrams = String(values.get("--weights-grams") || "")
      .split(",")
      .map((weight) => Number(weight.trim()));
    if (
      transportMode !== "S" ||
      shipmentStatus !== "Delivered" ||
      !values.has("--confirm-pre-shipment-status-verified") ||
      weightsGrams.length !== 4 ||
      weightsGrams.some(
        (weight, index) =>
          !Number.isInteger(weight) ||
          weight !== [250, 500, 1000, 2000][index]
      )
    ) {
      throw new Error(
        `Rate diagnostics require Surface mode, ss=Delivered, the pre-shipment status confirmation flag, and weights 250,500,1000,2000 g. ${USAGE}`
      );
    }
    input.rateEstimate = {
      originPin: normalizeIndianPinCode(values.get("--origin-pin")),
      destinationPin: normalizeIndianPinCode(
        values.get("--destination-pin")
      ),
      transportMode,
      shipmentStatus,
      weightsGrams,
    };
  } else if (operations.includes("expectedTat")) {
    if (
      values.has("--shipment-status") ||
      values.has("--weights-grams") ||
      values.has("--confirm-pre-shipment-status-verified")
    ) {
      throw new Error(`Rate diagnostic inputs require rateEstimate. ${USAGE}`);
    }
    const transportMode = values.get("--transport-mode");
    if (!["S", "E", "N"].includes(transportMode)) {
      throw new Error(`Invalid Expected TAT mode. ${USAGE}`);
    }
    input.originPin = normalizeIndianPinCode(
      values.get("--origin-pin")
    );
    input.destinationPin = normalizeIndianPinCode(
      values.get("--destination-pin")
    );
    input.transportMode = transportMode;
  } else if (
    values.has("--origin-pin") ||
    values.has("--destination-pin") ||
    values.has("--transport-mode") ||
    values.has("--shipment-status") ||
    values.has("--weights-grams") ||
    values.has("--confirm-pre-shipment-status-verified")
  ) {
    throw new Error(`TAT inputs require expectedTat in --operations. ${USAGE}`);
  }
  return input;
};

const redact = (value, depth = 0) => {
  if (depth > 8) return "[maximum depth]";
  if (typeof value === "string") {
    return value
      .replace(/\bToken\s+\S+/gi, "Token [redacted]")
      .replace(/([?&](?:token|authorization)=)[^&\s]+/gi, "$1[redacted]");
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => redact(item, depth + 1));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 75)
        .map(([key, item]) => [
          key,
          /^center$/i.test(key)
            ? Array.isArray(item)
              ? { count: item.length, entries: "[redacted]" }
              : "[redacted]"
            : /token|authorization|password|secret|email|phone|mobile|address|customer|^u$/i.test(
                key
              )
            ? "[redacted]"
            : redact(item, depth + 1),
        ])
    );
  }
  return value;
};

const printResult = (operation, result) => {
  const output = JSON.stringify(
    {
      operation,
      status: result.status,
      response: redact(result.data),
    },
    null,
    2
  );
  console.log(
    output.length > 12000
      ? `${output.slice(0, 12000)}\n[response truncated]`
      : output
  );
};

const runDiagnostics = async (input, adapter) => {
  const serviceabilityCount = input.pins?.length || 0;
  const expectedTatCount = input.operations.includes("expectedTat") ? 1 : 0;
  const rateEstimateCount = input.rateEstimate?.weightsGrams.length || 0;
  const plannedRequestCount =
    serviceabilityCount + expectedTatCount + rateEstimateCount;
  console.log(
    JSON.stringify({
      environment: input.environment,
      plannedRequestCount,
      operations: {
        serviceability: serviceabilityCount,
        expectedTat: expectedTatCount,
        rateEstimate: rateEstimateCount,
      },
    })
  );
  const operations = [];
  for (const pin of input.pins || []) {
    operations.push([
      `serviceability:${pin}`,
      () =>
        adapter.readOnlyDiagnostic("serviceability", {
          destination: { postalCode: pin },
        }),
    ]);
  }
  if (input.operations.includes("expectedTat")) {
    operations.push([
      `expectedTat:${input.originPin}->${input.destinationPin}`,
      () =>
        adapter.readOnlyDiagnostic("expectedTat", {
          origin: { postalCode: input.originPin },
          destination: { postalCode: input.destinationPin },
          transportMode: input.transportMode,
        }),
    ]);
  }
  if (input.rateEstimate) {
    const {
      originPin,
      destinationPin,
      transportMode,
      shipmentStatus,
      weightsGrams,
    } = input.rateEstimate;
    for (const weightGrams of weightsGrams) {
      operations.push([
        `rateEstimate:${originPin}->${destinationPin}:${weightGrams}g`,
        () =>
          adapter.readOnlyDiagnostic("rateEstimate", {
            origin: { postalCode: originPin },
            destination: { postalCode: destinationPin },
            shippingMode: transportMode,
            shipmentStatus,
            paymentMode: "prepaid",
            packages: [{ chargeableWeightKg: weightGrams / 1000 }],
          }),
      ]);
    }
  }

  let failed = false;
  for (const [operation, run] of operations) {
    try {
      printResult(operation, await run());
    } catch (error) {
      failed = true;
      console.error(
        JSON.stringify({
          operation,
          code: error?.code || "DELHIVERY_DIAGNOSTIC_FAILED",
          message:
            error?.message ||
            "The read-only Delhivery diagnostic request failed.",
        })
      );
    }
  }
  return failed;
};

const main = async () => {
  let input;
  try {
    input = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
    return;
  }

  dotenv.config({ path: path.resolve(__dirname, "../..", ".env") });
  if (
    process.env.DELHIVERY_EXPRESS_API_ENV?.trim().toLowerCase() !==
    input.environment
  ) {
    console.error(
      "Configured Delhivery environment must match the explicitly requested production environment."
    );
    process.exitCode = 2;
    return;
  }
  if (!process.env.DELHIVERY_EXPRESS_PRODUCTION_TOKEN?.trim()) {
    console.error(
      "Read-only production verification requires DELHIVERY_EXPRESS_PRODUCTION_TOKEN; the legacy shared token fallback is not accepted."
    );
    process.exitCode = 2;
    return;
  }
  try {
    getDelhiveryRuntimeConfig();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
    return;
  }
  const failed = await runDiagnostics(
    input,
    createDelhiveryAdapter()
  );
  if (failed) process.exitCode = 1;
};

if (require.main === module) {
  main().catch(() => {
    console.error(
      "The read-only Delhivery diagnostics could not be completed."
    );
    process.exitCode = 1;
  });
}

module.exports = {
  parseArguments,
  redact,
  runDiagnostics,
};
