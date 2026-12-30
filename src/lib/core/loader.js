import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CORE_VERSION, DEMO_NEEDS } from "./needs.js";
import { getCoreDbName } from "../db/config.js";

const SNAPSHOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../data/core-snapshot"
);

function indexBy(docs, key) {
  const map = new Map();
  for (const doc of docs) {
    if (doc && doc[key]) {
      map.set(doc[key], doc);
    }
  }
  return map;
}

function hasValidPointLocation(site) {
  const coords = site?.location?.coordinates;
  return (
    site?.location?.type === "Point" &&
    Array.isArray(coords) &&
    coords.length === 2 &&
    typeof coords[0] === "number" &&
    typeof coords[1] === "number"
  );
}

export function validateCoreNeeds({ productsById, sitesById, partnersById }) {
  const missing = [];

  for (const productId of DEMO_NEEDS.products) {
    if (!productsById.has(productId)) {
      missing.push(`product:${productId}`);
    }
  }

  for (const siteId of DEMO_NEEDS.sites) {
    const site = sitesById.get(siteId);
    if (!site) {
      missing.push(`site:${siteId}`);
    } else if (!hasValidPointLocation(site)) {
      missing.push(`site:${siteId} (missing GeoJSON Point location)`);
    }
  }

  for (const partnerId of DEMO_NEEDS.partners) {
    const partner = partnersById.get(partnerId);
    if (!partner) {
      missing.push(`partner:${partnerId}`);
    } else if (!Array.isArray(partner.roles) || !partner.roles.includes("carrier")) {
      missing.push(`partner:${partnerId} (missing 'carrier' role)`);
    }
  }

  return {
    ok: missing.length === 0,
    missing,
  };
}

export async function loadPinnedSnapshot() {
  const [manifestRaw, productsRaw, sitesRaw, partnersRaw] = await Promise.all([
    fs.readFile(path.join(SNAPSHOT_DIR, "manifest.json"), "utf8"),
    fs.readFile(path.join(SNAPSHOT_DIR, "product.json"), "utf8"),
    fs.readFile(path.join(SNAPSHOT_DIR, "site.json"), "utf8"),
    fs.readFile(path.join(SNAPSHOT_DIR, "partner.json"), "utf8"),
  ]);

  const manifest = JSON.parse(manifestRaw);
  const products = JSON.parse(productsRaw);
  const sites = JSON.parse(sitesRaw);
  const partners = JSON.parse(partnersRaw);

  const productsById = indexBy(products, "productId");
  const sitesById = indexBy(sites, "siteId");
  const partnersById = indexBy(partners, "partnerId");

  const validation = validateCoreNeeds({ productsById, sitesById, partnersById });
  if (!validation.ok) {
    throw new Error(
      `Pinned core snapshot is missing required demo needs: ${validation.missing.join(", ")}`
    );
  }

  return {
    core_version: manifest.core_version || CORE_VERSION,
    core_source: "pinned",
    core_db_name: null,
    productsById,
    sitesById,
    partnersById,
  };
}

/**
 * Load shared core master data (product, site, partner only — read-only, never lot).
 * Falls back to the committed pinned snapshot if the core database is unreachable
 * or does not satisfy DEMO_NEEDS.
 */
export async function loadCoreMasterData(
  client,
  { coreDbName = getCoreDbName(), forcePinned = false, logger = console } = {}
) {
  const usePinned = forcePinned || process.env.CORE_SOURCE === "pinned";
  if (usePinned) {
    logger.log(
      `[core] Using pinned core snapshot (core_version=${CORE_VERSION}, reason=requested)`
    );
    return await loadPinnedSnapshot();
  }

  if (!client) {
    logger.warn(
      `[core] MongoDB client unavailable; falling back to pinned core snapshot (core_version=${CORE_VERSION}).`
    );
    return await loadPinnedSnapshot();
  }

  try {
    const coreDb = client.db(coreDbName);
    const [products, sites, partners] = await Promise.all([
      coreDb
        .collection("product")
        .find(
          { productId: { $in: DEMO_NEEDS.products } },
          { projection: { _id: 0 } }
        )
        .toArray(),
      coreDb
        .collection("site")
        .find(
          { siteId: { $in: DEMO_NEEDS.sites } },
          { projection: { _id: 0 } }
        )
        .toArray(),
      coreDb
        .collection("partner")
        .find(
          { partnerId: { $in: DEMO_NEEDS.partners } },
          { projection: { _id: 0 } }
        )
        .toArray(),
    ]);

    const productsById = indexBy(products, "productId");
    const sitesById = indexBy(sites, "siteId");
    const partnersById = indexBy(partners, "partnerId");

    const validation = validateCoreNeeds({ productsById, sitesById, partnersById });
    if (!validation.ok) {
      logger.warn(
        `[core] Live core database '${coreDbName}' is missing required demo needs (${validation.missing.join(", ")}); falling back to pinned core snapshot (core_version=${CORE_VERSION}).`
      );
      return await loadPinnedSnapshot();
    }

    logger.log(
      `[core] Loaded master data LIVE from '${coreDbName}' (core_version=${CORE_VERSION}, products=${productsById.size}, sites=${sitesById.size}, carriers=${partnersById.size}).`
    );

    return {
      core_version: CORE_VERSION,
      core_source: "live",
      core_db_name: coreDbName,
      productsById,
      sitesById,
      partnersById,
    };
  } catch (error) {
    logger.warn(
      `[core] Could not read live core database '${coreDbName}' (${error.message}); falling back to pinned core snapshot (core_version=${CORE_VERSION}).`
    );
    return await loadPinnedSnapshot();
  }
}
