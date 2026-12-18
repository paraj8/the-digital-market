require("dotenv").config();

const mongoose = require("mongoose");

mongoose.set("autoIndex", false);

const ShippingPackagingProfile = require(
  "../modules/shipping/shipping_packaging_profile_model"
);
const ProductShippingMeasurementAudit = require(
  "../modules/shipping/shipping_measurement_audit_model"
);

const MODELS = [
  ShippingPackagingProfile,
  ProductShippingMeasurementAudit,
];
const INDEX_OPTIONS_TO_COMPARE = [
  "unique",
  "sparse",
  "hidden",
  "expireAfterSeconds",
  "partialFilterExpression",
  "collation",
  "wildcardProjection",
];

const stableStringify = (value) => {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
};

const sameIndexKeys = (left, right) =>
  stableStringify(Object.entries(left)) ===
  stableStringify(Object.entries(right));

const optionsMatch = (expected, existing) =>
  INDEX_OPTIONS_TO_COMPARE.every((key) => {
    if (key === "unique" || key === "sparse" || key === "hidden") {
      return Boolean(expected[key]) === Boolean(existing[key]);
    }
    return stableStringify(expected[key] ?? null) ===
      stableStringify(existing[key] ?? null);
  });

const classifyDeclaredIndex = (specification, existingIndexes) => {
  const [keys, options] = specification;
  const sameKeys = existingIndexes.filter((index) =>
    sameIndexKeys(index.key, keys)
  );
  if (sameKeys.some((index) => optionsMatch(options, index))) {
    return "present";
  }
  return sameKeys.length > 0 ? "conflict" : "missing";
};

const describeModel = async (model) => {
  const collectionName = model.collection.collectionName;
  const collectionExists = await mongoose.connection.db
    .listCollections({ name: collectionName }, { nameOnly: true })
    .hasNext();
  const existingIndexes = collectionExists
    ? await model.collection.indexes()
    : [];
  const indexes = model.schema.indexes().map((specification) => ({
    keys: specification[0],
    options: specification[1],
    status: collectionExists
      ? classifyDeclaredIndex(specification, existingIndexes)
      : "missing",
  }));
  return { model, collectionName, collectionExists, indexes };
};

const printPlan = (plan, execute) => {
  console.log(`Mode: ${execute ? "EXECUTE" : "DRY RUN (no database changes)"}`);
  console.log("Collections and declared indexes:");
  for (const entry of plan) {
    console.log(
      `- ${entry.model.modelName}: ${entry.collectionName} — ${
        entry.collectionExists ? "exists" : "missing"
      }`
    );
    if (!entry.indexes.length) {
      console.log("  No declared indexes.");
    }
    for (const index of entry.indexes) {
      const name = index.options.name || "(Mongoose-generated name)";
      const options = { ...index.options };
      delete options.name;
      console.log(
        `  - ${name} ${JSON.stringify(index.keys)} options=${JSON.stringify(options)}: ${index.status}`
      );
    }
  }
  console.log("Proposed changes:");
  let proposedChanges = 0;
  for (const entry of plan) {
    if (!entry.collectionExists) {
      console.log(`- Create collection ${entry.collectionName}`);
      proposedChanges += 1;
    }
    for (const index of entry.indexes) {
      if (index.status !== "missing") continue;
      console.log(
        `- Create declared index on ${entry.collectionName}: ${JSON.stringify(index.keys)} ${JSON.stringify(index.options)}`
      );
      proposedChanges += 1;
    }
  }
  if (proposedChanges === 0) {
    console.log("- No changes required.");
  }
  console.log(
    "Required MongoDB permissions: listCollections and listIndexes for inspection; " +
      "createCollection when a target collection is absent; createIndex on each target collection."
  );
};

const provision = async (plan) => {
  for (const entry of plan) {
    const collectionExists = await mongoose.connection.db
      .listCollections({ name: entry.collectionName }, { nameOnly: true })
      .hasNext();
    if (!collectionExists) {
      await entry.model.createCollection();
      console.log(`Created collection ${entry.collectionName}.`);
    }

    for (const [keys, options] of entry.model.schema.indexes()) {
      const existingIndexes = await entry.model.collection.indexes();
      const status = classifyDeclaredIndex([keys, options], existingIndexes);
      if (status === "present") continue;
      if (status === "conflict") {
        throw new Error(
          `Index conflict detected for ${entry.collectionName} ${JSON.stringify(keys)}; no existing index was changed.`
        );
      }
      await entry.model.collection.createIndex(keys, options);
      console.log(
        `Created index ${options.name || JSON.stringify(keys)} on ${entry.collectionName}.`
      );
    }
  }
};

const redactMongoUri = (message) =>
  String(message).replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "[redacted MongoDB URI]");

const main = async () => {
  const args = process.argv.slice(2);
  if (args.some((argument) => argument !== "--execute")) {
    throw new Error(
      "Only the optional --execute flag is supported. Without it, the script runs as a dry run."
    );
  }
  const execute = args.includes("--execute");
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is required to inspect the shipping collections.");
  }

  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false });
  const plan = [];
  for (const model of MODELS) {
    plan.push(await describeModel(model));
  }
  printPlan(plan, execute);

  const conflicts = plan.flatMap((entry) =>
    entry.indexes
      .filter((index) => index.status === "conflict")
      .map((index) => `${entry.collectionName} ${JSON.stringify(index.keys)}`)
  );
  if (conflicts.length > 0) {
    throw new Error(`Existing index conflicts require manual review: ${conflicts.join("; ")}`);
  }
  if (execute) {
    await provision(plan);
    console.log("Shipping collection provisioning completed.");
  } else {
    console.log("Dry run complete. No database changes were made.");
  }
};

if (require.main === module) {
  main()
    .catch((error) => {
      console.error("Shipping database provisioning failed:", redactMongoUri(error.message));
      process.exitCode = 1;
    })
    .finally(async () => {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    });
}

module.exports = {
  classifyDeclaredIndex,
  sameIndexKeys,
};
