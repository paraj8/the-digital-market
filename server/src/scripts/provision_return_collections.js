const mongoose = require("mongoose");

const WarehouseReturnCase = require("../modules/returns/warehouse_return_case_model");
const InventoryAdjustment = require(
  "../modules/inventory/inventory_adjustment_model"
);
const Product = require("../modules/products/products_model");
const Order = require("../modules/orders/order_model");
const Warehouse = require("../modules/warehouses/warehouse_model");

const RETURN_INDEX_NAME = "unique_inventory_adjustment_per_return_line";
const COLLECTION_COUNTS = [
  { label: "products", model: Product },
  { label: "orders", model: Order },
  { label: "warehouses", model: Warehouse },
  { label: "inventory adjustments", model: InventoryAdjustment },
  { label: "return cases", model: WarehouseReturnCase },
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

const INDEX_OPTIONS_TO_COMPARE = [
  "unique",
  "sparse",
  "hidden",
  "partialFilterExpression",
  "collation",
  "expireAfterSeconds",
  "wildcardProjection",
  "weights",
  "default_language",
  "language_override",
  "storageEngine",
];

const optionsMatch = (expected, existing) =>
  INDEX_OPTIONS_TO_COMPARE.every((key) =>
    key === "unique" || key === "sparse" || key === "hidden"
      ? Boolean(expected[key]) === Boolean(existing[key])
      : stableStringify(expected[key] ?? null) ===
        stableStringify(existing[key] ?? null)
  );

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
        ? "replica set"
        : "standalone or unknown";
  const sessionsAvailable = Number.isFinite(
    hello?.logicalSessionTimeoutMinutes
  );
  return {
    topology,
    sessionsAvailable,
    logicalSessionTimeoutMinutes:
      hello?.logicalSessionTimeoutMinutes ?? null,
    transactionsSupportedByTopology:
      sessionsAvailable &&
      (hello?.msg === "isdbgrid" || Boolean(hello?.setName)),
  };
};

const inspectCollectionCounts = async (database) => {
  const counts = [];
  for (const { label, model } of COLLECTION_COUNTS) {
    const collectionName = model.collection.collectionName;
    const exists = await database
      .listCollections({ name: collectionName }, { nameOnly: true })
      .hasNext();
    counts.push({
      label,
      collectionName,
      exists,
      count: exists
        ? await database.collection(collectionName).countDocuments({})
        : null,
    });
  }
  return counts;
};

const inspectUniqueIndexDuplicates = async (plan, database) => {
  const checks = [];
  for (const target of plan) {
    if (!target.collectionExists) {
      checks.push({
        collectionName: target.collectionName,
        indexName: "unique_return_case_per_source_shipment",
        duplicateGroups: null,
        duplicateDocuments: null,
      });
      continue;
    }

    if (target.model === WarehouseReturnCase) {
      const groups = await database
        .collection(target.collectionName)
        .aggregate([
          {
            $group: {
              _id: "$sourceShipment",
              count: { $sum: 1 },
            },
          },
          { $match: { count: { $gt: 1 } } },
        ])
        .toArray();
      checks.push({
        collectionName: target.collectionName,
        indexName: "unique_return_case_per_source_shipment",
        duplicateGroups: groups.length,
        duplicateDocuments: groups.reduce(
          (sum, group) => sum + group.count,
          0
        ),
      });
      continue;
    }

    const groups = await database
      .collection(target.collectionName)
      .aggregate([
        {
          $match: {
            sourceReturnCase: { $type: "objectId" },
            sourceReturnLineKey: { $type: "string" },
          },
        },
        {
          $group: {
            _id: {
              sourceReturnCase: "$sourceReturnCase",
              sourceReturnLineKey: "$sourceReturnLineKey",
            },
            count: { $sum: 1 },
          },
        },
        { $match: { count: { $gt: 1 } } },
      ])
      .toArray();
    checks.push({
      collectionName: target.collectionName,
      indexName: RETURN_INDEX_NAME,
      duplicateGroups: groups.length,
      duplicateDocuments: groups.reduce(
        (sum, group) => sum + group.count,
        0
      ),
    });
  }
  return checks;
};

const TARGETS = [
  {
    model: WarehouseReturnCase,
    collectionName: WarehouseReturnCase.collection.collectionName,
    mustExist: false,
    indexes: WarehouseReturnCase.schema.indexes(),
  },
  {
    model: InventoryAdjustment,
    collectionName: InventoryAdjustment.collection.collectionName,
    mustExist: true,
    indexes: InventoryAdjustment.schema
      .indexes()
      .filter(([, options]) => options?.name === RETURN_INDEX_NAME),
  },
];

const describeTarget = async (target, database) => {
  const collectionExists = await database
    .listCollections({ name: target.collectionName }, { nameOnly: true })
    .hasNext();
  const existingIndexes = collectionExists
    ? await database.collection(target.collectionName).indexes()
    : [];
  return {
    ...target,
    collectionExists,
    existingIndexes,
    indexes: target.indexes.map((specification) => ({
      keys: specification[0],
      options: specification[1],
      status: classifyDeclaredIndex(specification, existingIndexes),
    })),
  };
};

const privilegeAppliesTo = (
  privilege,
  action,
  databaseName,
  collectionName
) => {
  const resource = privilege?.resource || {};
  return (
    Array.isArray(privilege.actions) &&
    privilege.actions.includes(action) &&
    (resource.db === databaseName ||
      resource.db === "*" ||
      resource.db === "") &&
    (!resource.collection ||
      resource.collection === collectionName ||
      resource.collection === "*")
  );
};

const hasPrivilege = (
  privileges,
  action,
  databaseName,
  collectionName = ""
) =>
  Array.isArray(privileges)
    ? privileges.some((privilege) =>
        privilegeAppliesTo(
          privilege,
          action,
          databaseName,
          collectionName
        )
      )
    : null;

const inspectDatabaseReadiness = async (database, databaseName) => {
  const hello = await database.admin().command({ hello: 1 });
  let privileges = null;
  let authenticatedUserCount = 0;
  let privilegeInspectionCode = null;
  try {
    const status = await database.admin().command({
      connectionStatus: 1,
      showPrivileges: true,
    });
    privileges = status?.authInfo?.authenticatedUserPrivileges ?? null;
    authenticatedUserCount =
      status?.authInfo?.authenticatedUsers?.length ?? 0;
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
      databaseName,
      WarehouseReturnCase.collection.collectionName
    ),
    canCreateIndexes: Object.fromEntries(
      TARGETS.map((target) => [
        target.collectionName,
        hasPrivilege(
          privileges,
          "createIndex",
          databaseName,
          target.collectionName
        ),
      ])
    ),
    canListCollections: hasPrivilege(
      privileges,
      "listCollections",
      databaseName
    ),
    canListIndexes: Object.fromEntries(
      TARGETS.map((target) => [
        target.collectionName,
        hasPrivilege(
          privileges,
          "listIndexes",
          databaseName,
          target.collectionName
        ),
      ])
    ),
    canReadCollections: Object.fromEntries(
      COLLECTION_COUNTS.map(({ model }) => [
        model.collection.collectionName,
        hasPrivilege(
          privileges,
          "find",
          databaseName,
          model.collection.collectionName
        ),
      ])
    ),
  };
};

const printPlan = (
  plan,
  execute,
  { databaseName, targetHost, nodeEnvironment, readiness, collectionCounts, duplicateChecks }
) => {
  console.log(`Mode: ${execute ? "EXECUTE" : "DRY RUN (no database changes)"}`);
  console.log(`NODE_ENV: ${nodeEnvironment || "(unset)"}`);
  console.log(
    `Configured MongoDB target: ${targetHost || "(host unavailable)"} / ${
      databaseName || "(unnamed database)"
    }`
  );
  console.log(
    `Topology: ${readiness.topology.topology}; sessions ${
      readiness.topology.sessionsAvailable ? "available" : "unavailable"
    }; transaction support by topology ${
      readiness.topology.transactionsSupportedByTopology
        ? "supported"
        : "not supported"
    }; logical session timeout ${
      readiness.topology.logicalSessionTimeoutMinutes == null
        ? "not reported"
        : `${readiness.topology.logicalSessionTimeoutMinutes} minutes`
    }. No transaction was started by this inspection.`
  );
  console.log("Existing document counts:");
  for (const entry of collectionCounts) {
    console.log(
      `- ${entry.label} (${entry.collectionName}): ${
        entry.exists ? entry.count : "collection missing"
      }`
    );
  }
  console.log(
    `Privilege inspection: ${
      readiness.privilegeInspectionAvailable
        ? "available"
        : `unavailable (${readiness.privilegeInspectionCode || "not reported"})`
    }`
  );
  if (readiness.privilegeInspectionAvailable) {
    console.log(
      `  - listCollections on ${databaseName}: ${
        readiness.canListCollections ? "granted" : "not granted"
      }`
    );
    console.log(
      `  - createCollection on ${databaseName}/${WarehouseReturnCase.collection.collectionName}: ${
        readiness.canCreateCollection ? "granted" : "not granted"
      }`
    );
    for (const [collectionName, granted] of Object.entries(
      readiness.canCreateIndexes
    )) {
      console.log(
        `  - createIndex on ${databaseName}/${collectionName}: ${
          granted === null
            ? "not verifiable"
            : granted
              ? "granted"
              : "not granted"
        }`
      );
    }
    for (const [collectionName, granted] of Object.entries(
      readiness.canListIndexes
    )) {
      console.log(
        `  - listIndexes on ${databaseName}/${collectionName}: ${
          granted === null
            ? "not verifiable"
            : granted
              ? "granted"
              : "not granted"
        }`
      );
    }
    console.log("  - find permissions:");
    for (const [collectionName, granted] of Object.entries(
      readiness.canReadCollections
    )) {
      console.log(
        `    ${collectionName}: ${
          granted === null
            ? "not verifiable"
            : granted
              ? "granted"
              : "not granted"
        }`
      );
    }
  }

  console.log("Duplicate records relevant to missing unique indexes:");
  for (const check of duplicateChecks) {
    console.log(
      `- ${check.collectionName}.${check.indexName}: ${
        check.duplicateGroups == null
          ? "not checked (collection missing)"
          : `${check.duplicateGroups} duplicate group(s), ${check.duplicateDocuments} affected document(s)`
      }`
    );
  }

  console.log("Collections and declared return indexes:");
  for (const target of plan) {
    console.log(
      `- ${target.collectionName}: ${
        target.collectionExists ? "exists" : "missing"
      }${target.mustExist ? " (existing collection required)" : ""}`
    );
    for (const index of target.indexes) {
      console.log(
        `  - ${index.options.name || "(unnamed)"} ${JSON.stringify(
          index.keys
        )} options=${JSON.stringify(index.options)}: ${index.status}`
      );
    }
  }

  console.log("Proposed changes:");
  let proposedChanges = 0;
  for (const target of plan) {
    if (!target.collectionExists && !target.mustExist) {
      console.log(`- Create collection ${target.collectionName}`);
      proposedChanges += 1;
    }
    for (const index of target.indexes) {
      if (index.status !== "missing") continue;
      console.log(
        `- Create index on ${target.collectionName}: ${JSON.stringify(
          index.keys
        )} ${JSON.stringify(index.options)}`
      );
      proposedChanges += 1;
    }
  }
  if (proposedChanges === 0) console.log("- No changes required.");
  console.log(
    "Required permissions: listCollections, listIndexes, and find (including read-only aggregates) for inspection; " +
      `createCollection on ${WarehouseReturnCase.collection.collectionName} ` +
      "if absent; createIndex on each target collection with missing indexes. " +
      "No document write permission is required."
  );
  console.log(
    "Safety: model autoCreate/autoIndex are disabled; no seed documents, " +
      "collection drops, or index replacements are proposed."
  );
};

const provision = async (plan, database) => {
  for (const target of plan) {
    if (target.mustExist && !target.collectionExists) {
      throw new Error(
        `Required existing collection ${target.collectionName} is missing; refusing to create it.`
      );
    }
    if (!target.collectionExists) {
      await target.model.createCollection();
      console.log(`Created collection ${target.collectionName}.`);
    }
    for (const { keys, options } of target.indexes) {
      const currentIndexes = await database
        .collection(target.collectionName)
        .indexes();
      const status = classifyDeclaredIndex([keys, options], currentIndexes);
      if (status === "present") continue;
      if (status === "conflict") {
        throw new Error(
          `Index conflict detected for ${target.collectionName} ${JSON.stringify(
            keys
          )}; no existing index was changed.`
        );
      }
      await database
        .collection(target.collectionName)
        .createIndex(keys, options);
      console.log(
        `Created index ${options.name || JSON.stringify(keys)} on ${target.collectionName}.`
      );
    }
  }
};

const redactMongoUri = (message) =>
  String(message).replace(
    /mongodb(?:\+srv)?:\/\/\S+/gi,
    "[redacted MongoDB URI]"
  );

const main = async () => {
  const args = process.argv.slice(2);
  if (args.some((argument) => argument !== "--execute")) {
    throw new Error(
      "Only the optional --execute flag is supported. Without it, the script runs as a dry run."
    );
  }
  const execute = args.includes("--execute");
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is required to inspect return collections.");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    autoCreate: false,
    autoIndex: false,
  });
  const database = mongoose.connection.db;
  const databaseName = mongoose.connection.name || "";
  const readiness = await inspectDatabaseReadiness(database, databaseName);
  const plan = [];
  for (const target of TARGETS) {
    plan.push(await describeTarget(target, database));
  }
  const collectionCounts = await inspectCollectionCounts(database);
  const duplicateChecks = await inspectUniqueIndexDuplicates(plan, database);
  printPlan(plan, execute, {
    databaseName,
    targetHost: mongoose.connection.host,
    nodeEnvironment: process.env.NODE_ENV,
    readiness,
    collectionCounts,
    duplicateChecks,
  });

  const conflicts = plan.flatMap((target) => [
    ...(!target.collectionExists && target.mustExist
      ? [`required collection ${target.collectionName} is missing`]
      : []),
    ...target.indexes
      .filter((index) => index.status === "conflict")
      .map(
        (index) =>
          `${target.collectionName} ${JSON.stringify(index.keys)}`
      ),
  ]);
  for (const check of duplicateChecks) {
    if ((check.duplicateGroups || 0) > 0) {
      const target = plan.find(
        (entry) => entry.collectionName === check.collectionName
      );
      const index = target?.indexes.find(
        (entry) => entry.options.name === check.indexName
      );
      if (index?.status !== "present") {
        conflicts.push(
          `${check.collectionName} has ${check.duplicateDocuments} records that conflict with ${check.indexName}`
        );
      }
    }
  }
  if (conflicts.length > 0) {
    throw new Error(
      `Existing database conflicts require manual review: ${conflicts.join("; ")}`
    );
  }
  if (execute) {
    await provision(plan, database);
    console.log("Return collection provisioning completed.");
  } else {
    console.log("Dry run complete. No database changes were made.");
  }
};

if (require.main === module) {
  require("dotenv").config();
  main()
    .catch((error) => {
      console.error(
        "Return database provisioning failed:",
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
  inspectCollectionCounts,
  inspectUniqueIndexDuplicates,
  hasPrivilege,
  optionsMatch,
  sameIndexKeys,
};
