import { tool } from "@langchain/core/tools";
import getMongoClientPromise from "@/integrations/mongodb/client";
import { vectorSearch } from "@/integrations/mongodb/vectorSearch";
import { getDemoDbName } from "@/lib/db/config";

export const retrieveCarrierHistory = tool(
  async ({ carrier_id, carrier_name, n = 5 }) => {
    const client = await getMongoClientPromise();
    const db = client.db(getDemoDbName());

    const lookupValue = carrier_id || carrier_name;
    const query = lookupValue
      ? { $or: [{ carrierId: lookupValue }, { carrier: lookupValue }] }
      : {};

    // Find recent shipments for this carrier (joined on core partnerId / carrierId)
    const shipments = await db
      .collection("shipments")
      .find(query)
      .sort({ created_at: -1 })
      .limit(n)
      .toArray();

    return JSON.stringify(shipments);
  },
  {
    name: "retrieve_carrier_history",
    description:
      "Retrieve recent pharmaceutical shipment history for a carrier by core carrier_id (partnerId, e.g. 'car-medroute-ground', 'car-coldlink', 'car-skyline-air').",
    schema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Name of the tool for identification purposes",
          enum: ["retrieve_carrier_history"],
        },
        carrier_id: {
          type: "string",
          description:
            "Core partnerId of the carrier (e.g., 'car-medroute-ground', 'car-coldlink', 'car-skyline-air')",
        },
        carrier_name: {
          type: "string",
          description: "Optional display name of the carrier if carrier_id is not available",
        },
        n: {
          type: "number",
          description: "Number of shipments to return (default 5)",
          default: 5,
        },
      },
      required: ["name", "carrier_id"],
    },
  }
);

export const retrieveQAReports = tool(
  async ({ query, n = 5 }) => {
    const dbConfig = {
      collection: "shipment_qa_reports",
      indexName: "default",
      textKey: [
        "report_id",
        "shipment_id",
        "carrierId",
        "carrier",
        "productId",
        "productName",
        "warehouse",
        "text",
      ],
      embeddingKey: "embedding",
      includeScore: true,
    };
    const result = await vectorSearch(query, dbConfig, n);
    return JSON.stringify(result);
  },
  {
    name: "retrieve_qa_reports",
    description:
      "Retrieve relevant pharmaceutical QA inspection reports from historical shipments using Atlas Vector Search. Useful for finding patterns in cold-chain temperature excursions, reefer maintenance, cGDP compliance, air ULD bottlenecks, and carrier reliability.",
    schema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Name of the tool for identification purposes",
          enum: ["retrieve_qa_reports"],
        },
        query: {
          type: "string",
          description:
            "Search query to find similar QA reports (e.g., 'MedRoute Ground refrigeration compressor maintenance insulin', 'ColdLink 2-8C biologics reliability', 'Skyline Air thermal ULD delay')",
        },
        n: {
          type: "number",
          description: "Number of QA reports to return (default 5)",
          default: 5,
        },
      },
      required: ["name", "query"],
    },
  }
);

export const generateShipmentIncidentReport = tool(
  async (params) => {
    const { name, ...rest } = params;
    const doc = { ...rest, ts: new Date() };

    const client = await getMongoClientPromise();
    const db = client.db(getDemoDbName());
    const result = await db
      .collection("shipment_incident_reports")
      .insertOne(doc);

    return JSON.stringify(result);
  },
  {
    name: "generate_shipment_incident_report",
    description:
      "Generate and persist a detailed pharmaceutical logistics incident report for a delayed shipment",
    schema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Name of the tool for identification purposes",
          enum: ["generate_shipment_incident_report"],
        },
        shipment_id: {
          type: "string",
          description: "ID of the delayed shipment",
        },
        carrier_id: {
          type: "string",
          description: "Core partnerId of the carrier involved (e.g. 'car-medroute-ground')",
        },
        carrier: {
          type: "string",
          description: "Display name of the carrier involved in the incident",
        },
        product_id: {
          type: "string",
          description: "Core productId of the pharmaceutical product involved (e.g. 'insulin-glargine-100u')",
        },
        root_cause: {
          type: "string",
          description: "Root cause analysis of the delay and any cold-chain or cGDP exposure",
        },
        delay_impact: {
          type: "string",
          description: "Clinical, cold-chain, and service-level impact assessment of the delay",
        },
        recommendations: {
          type: "array",
          description: "List of actionable recommendations to resolve and prevent future delays",
          items: {
            type: "string",
          },
        },
      },
      required: [
        "name",
        "shipment_id",
        "carrier_id",
        "carrier",
        "root_cause",
        "delay_impact",
        "recommendations",
      ],
    },
  }
);

export function getTools() {
  return [
    retrieveCarrierHistory,
    retrieveQAReports,
    generateShipmentIncidentReport,
  ];
}