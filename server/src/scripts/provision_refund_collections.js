const mongoose = require("mongoose");

const PaymentRefund = require("../modules/razorpay/refund_model");
const RefundWebhookEvent = require(
  "../modules/razorpay/refund_webhook_event_model"
);

const MODELS = [PaymentRefund, RefundWebhookEvent];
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
    if (["unique", "sparse", "hidden"].includes(key)) {
      return Boolean(expected[key]) === Boolean(existing[key]);
    }
    return (
      stableStringify(expected[key] ?? null) ===
      stableStringify(existing[key] ?? null)
    );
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

const getTopologyReport = (hello) => {
  const topology =
    hello?.msg === "isdbgrid"
      ? "mongos"
      : hello?.setName
        ? `replica set (${hello.setName})`
        : "standalone or unknown";
  const sessionsAvailable = Number.isFinite(
    hello?.logicalSessionTimeoutMinutes
  );
  const transactionsSupportedByTopology =
    sessionsAvailable &&
    (hello?.msg === "isdbgrid" || Boolean(hello?.setName));
  return {
    topology,
    sessionsAvailable,
    transactionsSupportedByTopology,
  };
};

const privilegeAppliesTo = (privilege, action, databaseName, collectionName) => {
  const resource = privilege?.resource || {};
  const resourceDatabase = resource.db || "";
  const resourceCollection = resource.collection || "";
  return (
    Array.isArray(privilege.actions) &&
    privilege.actions.includes(action) &&
    (resourceDatabase === databaseName || resourceDatabase === "*") &&
    (!resourceCollection ||
      resourceCollection === collectionName ||
      resourceCollection === "*")
  );
};

const hasPrivilege = (
  privileges,
  action,
  databaseName,
  collectionName = ""
) => {
  if (!Array.isArray(privileges)) return null;
  return privileges.some((privilege) =>
    privilegeAppliesTo(privilege, action, databaseName, collectionName)
  );
};

const inspectDatabaseReadiness = async (database, databaseName) => {
  const hello = await database.admin().command({ hello: 1 });
  let privileges = null;
  let authenticatedUserCount = 0;
  let privilegeInspectionCode = null;
  try {
    const connectionStatus = await database.admin().command({
      connectionStatus: 1,
      showPrivileges: true,
    });
    privileges =
      connectionStatus?.authInfo?.authenticatedUserPrivileges ?? null;
    authenticatedUserCount =
      connectionStatus?.authInfo?.authenticatedUsers?.length ?? 0;
  } catch (error) {
    privilegeInspectionCode = error.codeName || error.code || "unavailable";
  }
  return {
    topology: getTopologyReport(hello),
    privilegeInspectionAvailable:
      Array.isArray(privileges) && authenticatedUserCount > 0,
    privilegeInspectionCode,
    canCreateCollection: hasPrivilege(
      privileges,
      "createCollection",
      databaseName
    ),
    canCreateIndexes: Object.fromEntries(
      MODELS.map((model) => [
        model.collection.collectionName,
        hasPrivilege(
          privileges,
          "createIndex",
          databaseName,
          model.collection.collectionName
        ),
      ])
    ),
  };
};

const describeModel = async (model, database) => {
  const collectionName = model.collection.collectionName;
  const collectionExists = await database
    .listCollections({ name: collectionName }, { nameOnly: true })
    .hasNext();
  const existingIndexes = collectionExists
    ? await model.collection.indexes()
    : [];
  return {
    model,
    collectionName,
    collectionExists,
    indexes: model.schema.indexes().map((specification) => ({
      keys: specification[0],
      options: specification[1],
      status: collectionExists
        ? classifyDeclaredIndex(specification, existingIndexes)
        : "missing",
    })),
  };
};

const printPlan = (plan, execute, { databaseName, targetHost, readiness }) => {
  console.log(`Mode: ${execute ? "EXECUTE" : "DRY RUN (no database changes)"}`);
  console.log(`Configured MongoDB target: ${targetHost || "(host unavailable)"} / ${databaseName || "(unnamed database)"}`);
  console.log(
    `Topology: ${readiness.topology.topology}; sessions ${
      readiness.topology.sessionsAvailable ? "available" : "unavailable"
    }; transaction support by topology ${
      readiness.topology.transactionsSupportedByTopology
        ? "supported"
        : "not supported"
    }. No transaction was started by this read-only dry run.`
  );
  console.log(
    `Privilege inspection: ${
      readiness.privilegeInspectionAvailable
        ? "available"
        : `unavailable (${readiness.privilegeInspectionCode || "not reported"})`
    }`
  );
  if (readiness.privilegeInspectionAvailable) {
    console.log(
      `  - createCollection on ${databaseName}: ${
        readiness.canCreateCollection ? "granted" : "not granted"
      }`
    );
    for (const [collectionName, granted] of Object.entries(
      readiness.canCreateIndexes
    )) {
      console.log(
        `  - createIndex on ${collectionName}: ${
          granted === null ? "not verifiable" : granted ? "granted" : "not granted"
        }`
      );
    }
  }
  console.log("Collections and declared indexes:");
  for (const entry of plan) {
    console.log(
      `- ${entry.model.modelName}: ${entry.collectionName} — ${
        entry.collectionExists ? "exists" : "missing"
      }`
    );
    for (const index of entry.indexes) {
      const options = { ...index.options };
      delete options.name;
      console.log(
        `  - ${index.options.name || "(Mongoose-generated name)"} ` +
          `${JSON.stringify(index.keys)} options=${JSON.stringify(options)}: ${index.status}`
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
        `- Create declared index on ${entry.collectionName}: ` +
          `${JSON.stringify(index.keys)} ${JSON.stringify(index.options)}`
      );
      proposedChanges += 1;
    }
  }
  if (proposedChanges === 0) console.log("- No changes required.");
  console.log(
    "Required MongoDB permissions: listCollections and listIndexes for inspection; " +
      "createCollection when absent; createIndex on each target collection. " +
      "No document write permission is required. Collection creation and index " +
      "permissions are not exercised by dry-run mode."
  );
  console.log(
    "Provisioning safety: model autoCreate/autoIndex are disabled; no seed documents, " +
      "collection drops, or index replacements are proposed."
  );
};

const provision = async (plan, database) => {
  for (const entry of plan) {
    const collectionExists = await database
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
    throw new Error("MONGO_URI is required to inspect the refund collections.");
  }

  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false });
  const database = mongoose.connection.db;
  const databaseName = mongoose.connection.name || "";
  const readiness = await inspectDatabaseReadiness(database, databaseName);
  const plan = [];
  for (const model of MODELS) {
    plan.push(await describeModel(model, database));
  }
  printPlan(plan, execute, {
    databaseName,
    targetHost: mongoose.connection.host,
    readiness,
  });

  const conflicts = plan.flatMap((entry) =>
    entry.indexes
      .filter((index) => index.status === "conflict")
      .map(
        (index) =>
          `${entry.collectionName} ${JSON.stringify(index.keys)}`
      )
  );
  if (conflicts.length > 0) {
    throw new Error(
      `Existing index conflicts require manual review: ${conflicts.join("; ")}`
    );
  }
  if (execute) {
    await provision(plan, database);
    console.log("Refund collection provisioning completed.");
  } else {
    console.log("Dry run complete. No database changes were made.");
  }
};

if (require.main === module) {
  require("dotenv").config();
  main()
    .catch((error) => {
      console.error(
        "Refund database provisioning failed:",
        redactMongoUri(error.message)
      );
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
  getTopologyReport,
  hasPrivilege,
  optionsMatch,
  sameIndexKeys,
};
