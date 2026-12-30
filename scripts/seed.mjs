import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { EJSON } from "bson";
import getMongoClientPromise, {
  closeMongoClient,
} from "../src/integrations/mongodb/client.js";
import {
  PROTECTED_DATABASES,
  getCoreDbName,
  getDemoDbName,
  getMemoryDbName,
} from "../src/lib/db/config.js";
import { loadCoreMasterData, loadPinnedSnapshot } from "../src/lib/core/loader.js";
import { buildPharmaDataset } from "./build_demo_data.mjs";

const SEED_MARKER_COLLECTION = "_seed_meta";
const SEED_MARKER_ID = "pharma-core-seed";

const OWNED_COLLECTIONS = [
  "warehouses",
  "carriers",
  "shipments",
  "incidents",
  "shipment_qa_reports",
  "weather_events",
  "risk_patterns",
  "risk_configurations",
  "shipment_incident_reports",
];

function logStep(msg) {
  process.stdout.write(`[seed] ${msg}\n`);
}

function parseFlags(argv) {
  const args = new Set(argv.slice(2));
  return {
    check: args.has("--check"),
    force: args.has("--force"),
    pinned: args.has("--pinned"),
    writeData: args.has("--write-data"),
  };
}

function assertSafeTargetDb(dbName, coreDbName, memoryDbName) {
  if (!dbName) {
    throw new Error("DATABASE_NAME is required.");
  }
  if (PROTECTED_DATABASES.has(dbName)) {
    throw new Error(
      `Refusing to seed protected database '${dbName}'. Use a dedicated demo database such as 'logistics_disruption_dev'.`
    );
  }
  if (dbName === coreDbName) {
    throw new Error(
      `Refusing to write to shared core database '${coreDbName}'. The core is read-only.`
    );
  }
  if (dbName === memoryDbName) {
    throw new Error(
      `Refusing to seed into agent memory database '${memoryDbName}'. Keep demo data and agent memory in separate databases.`
    );
  }
}

async function createIndexes(db) {
  await Promise.all([
    db.collection("warehouses").createIndex({ siteId: 1 }, { unique: true }),
    db.collection("warehouses").createIndex({ "location.coordinates": "2dsphere" }),

    db.collection("carriers").createIndex({ partnerId: 1 }, { unique: true }),
    db.collection("carriers").createIndex({ "headquarters.coordinates": "2dsphere" }),
    db.collection("carriers").createIndex({ service_area_geometry: "2dsphere" }),

    db.collection("shipments").createIndex({ shipment_id: 1 }, { unique: true }),
    db.collection("shipments").createIndex({ status: 1 }),
    db.collection("shipments").createIndex({ carrierId: 1 }),
    db.collection("shipments").createIndex({ productId: 1 }),
    db.collection("shipments").createIndex({ "origin.siteId": 1, "destination.siteId": 1 }),

    db.collection("incidents").createIndex({ incident_id: 1 }, { unique: true }),
    db.collection("incidents").createIndex({ shipment_id: 1 }),
    db.collection("incidents").createIndex({ carrierId: 1 }),
    db.collection("incidents").createIndex({ tags: 1 }),

    db.collection("shipment_qa_reports").createIndex({ report_id: 1 }, { unique: true }),
    db.collection("shipment_qa_reports").createIndex({ shipment_id: 1 }),
    db.collection("shipment_qa_reports").createIndex({ carrierId: 1 }),
    db.collection("shipment_qa_reports").createIndex({ productId: 1 }),

    db.collection("weather_events").createIndex({ event_id: 1 }, { unique: true }),
    db.collection("weather_events").createIndex({ affected_states: 1 }),

    db.collection("risk_patterns").createIndex({ pattern_id: 1 }, { unique: true }),
    db.collection("risk_configurations").createIndex({ config_id: 1 }, { unique: true }),
  ]);
}

async function writeStaticDataFiles(dataset) {
  const dataDir = path.resolve("data");
  for (const [colName, docs] of Object.entries(dataset)) {
    const filePath = path.join(dataDir, `${colName}.json`);
    const content = EJSON.stringify(docs, { relaxed: true }, 2) + "\n";
    await fs.writeFile(filePath, content, "utf8");
    logStep(`Wrote ${docs.length} docs to data/${colName}.json`);
  }
}

async function main() {
  const flags = parseFlags(process.argv);
  const demoDbName = getDemoDbName();
  const coreDbName = getCoreDbName();
  const memoryDbName = getMemoryDbName();

  if (flags.writeData) {
    logStep("Building deterministic pharma dataset from pinned core snapshot...");
    const pinnedCore = await loadPinnedSnapshot();
    const dataset = buildPharmaDataset(pinnedCore);
    await writeStaticDataFiles(dataset);
    logStep("Updated data/*.json files from pinned core snapshot.");
    process.exit(0);
  }

  assertSafeTargetDb(demoDbName, coreDbName, memoryDbName);

  logStep(
    `Target demo DB='${demoDbName}', read-only core DB='${coreDbName}', agent memory DB='${memoryDbName}'`
  );

  let client = null;
  try {
    if (process.env.MONGODB_URI) {
      logStep("Connecting to MongoDB...");
      client = await getMongoClientPromise();
    } else if (!flags.check) {
      throw new Error("MONGODB_URI environment variable is required to seed MongoDB.");
    }

    const coreData = await loadCoreMasterData(client, {
      coreDbName,
      forcePinned: flags.pinned,
      logger: {
        log: (m) => logStep(m),
        warn: (m) => logStep(`WARN: ${m}`),
      },
    });

    const dataset = buildPharmaDataset(coreData);
    const counts = Object.fromEntries(
      Object.entries(dataset).map(([k, v]) => [k, v.length])
    );

    if (flags.check) {
      logStep(
        `DRY-RUN (--check) PASSED: core_version=${coreData.core_version}, core_source=${coreData.core_source}`
      );
      logStep(`Prepared collections: ${JSON.stringify(counts)}`);
      return;
    }

    const db = client.db(demoDbName);
    const existingMarker = await db
      .collection(SEED_MARKER_COLLECTION)
      .findOne({ _id: SEED_MARKER_ID });

    if (existingMarker && !flags.force) {
      logStep(
        `Marker '${SEED_MARKER_COLLECTION}/${SEED_MARKER_ID}' already exists in '${demoDbName}' (core_version=${existingMarker.core_version}, core_source=${existingMarker.core_source}, seeded_at=${existingMarker.seeded_at}). Skipping reseed. Pass --force to reseed.`
      );
      return;
    }

    if (flags.force) {
      logStep(`--force enabled: dropping owned collections in '${demoDbName}'...`);
    } else {
      logStep(`Seeding fresh demo database '${demoDbName}'...`);
    }

    for (const colName of [...OWNED_COLLECTIONS, SEED_MARKER_COLLECTION]) {
      await db.collection(colName).drop().catch(() => {});
    }

    for (const [colName, docs] of Object.entries(dataset)) {
      if (docs.length === 0) continue;
      await db.collection(colName).insertMany(docs);
      logStep(`Inserted ${docs.length} docs into ${demoDbName}.${colName}`);
    }

    logStep("Creating geospatial (2dsphere) and query indexes...");
    await createIndexes(db);

    await db.collection(SEED_MARKER_COLLECTION).insertOne({
      _id: SEED_MARKER_ID,
      demo: "multiagent-supply-chain",
      core_version: coreData.core_version,
      core_source: coreData.core_source,
      core_db_name: coreData.core_db_name,
      seeded_at: new Date(),
      collections: counts,
    });

    logStep(
      `Pharma logistics seed complete in '${demoDbName}' (core_version=${coreData.core_version}, core_source=${coreData.core_source}).`
    );
    logStep("Next step for QA vector search: run 'npm run embed' to embed shipment_qa_reports and create the Atlas Vector Search index.");
  } finally {
    await closeMongoClient();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    logStep(`Fatal error: ${err.message}`);
    closeMongoClient().finally(() => process.exit(1));
  });

