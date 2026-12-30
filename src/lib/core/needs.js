export const CORE_VERSION = "core-v1";

// Only master-data collections are read from the shared core. Lots are never read.
export const CORE_COLLECTIONS = ["product", "site", "partner"];

// Focal products highlighted in the pharma cold-chain & replenishment story.
export const HERO_PRODUCT_IDS = [
  "insulin-glargine-100u",
  "metformin-500mg",
];

// Core master-data IDs required by this demo. Validated before seeding.
export const DEMO_NEEDS = {
  products: [
    "insulin-glargine-100u",
    "metformin-500mg",
    "adalimumab-40mg",
    "oseltamivir-75mg",
    "amoxicillin-500mg",
    "baloxavir-40mg",
    "lisinopril-10mg",
    "atorvastatin-20mg",
  ],
  sites: [
    "plant-01",
    "plant-02",
    "dc-mem",
    "dc-atl",
    "dc-dal",
    "dc-clt",
    "dc-phx",
    "ph-nashville",
    "ph-denver",
    "hosp-riverbend",
  ],
  partners: [
    "car-medroute-ground",
    "car-coldlink",
    "car-skyline-air",
  ],
};
