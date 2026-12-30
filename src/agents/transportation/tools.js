import { tool } from "@langchain/core/tools";
import { findNearestCarriers, findCarriersForLocation } from "../../lib/geospatial/carriers.js";
import getMongoClientPromise from "../../integrations/mongodb/client.js";
import { getDemoDbName } from "../../lib/db/config.js";

// Constants for cost and distance calculations
const KM_TO_MILES_CONVERSION = 0.621371;
const WEIGHT_SURCHARGE_PER_KG = 2; // $2 per kg
const EARTH_RADIUS_KM = 6371;

function haversineDistanceKm(originCoords, destCoords) {
  if (
    !Array.isArray(originCoords) ||
    !Array.isArray(destCoords) ||
    originCoords.length < 2 ||
    destCoords.length < 2
  ) {
    return null;
  }
  const [lon1, lat1] = originCoords.map(Number);
  const [lon2, lat2] = destCoords.map(Number);
  if ([lon1, lat1, lon2, lat2].some((v) => Number.isNaN(v))) return null;

  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Tool to find nearest carriers to a specific location
 * Wraps our geospatial function with intelligent AI-friendly interface
 */
export const findNearestCarriersTool = tool(
  async ({ longitude, latitude, maxDistanceKm = 1500, limit = 5, priorityType = "proximity" }) => {
    try {
      console.log(`Finding carriers near [${longitude}, ${latitude}] within ${maxDistanceKm}km`);

      const carriers = await findNearestCarriers(longitude, latitude, maxDistanceKm, limit);

      let optimizedCarriers = [...carriers];

      switch (priorityType) {
        case "cost":
          optimizedCarriers.sort(
            (a, b) =>
              a.performance_metrics.cost_per_mile -
              b.performance_metrics.cost_per_mile
          );
          break;
        case "emissions":
          optimizedCarriers.sort(
            (a, b) =>
              a.performance_metrics.emission_factor_kg_co2_per_mile -
              b.performance_metrics.emission_factor_kg_co2_per_mile
          );
          break;
        case "reliability":
          optimizedCarriers.sort(
            (a, b) =>
              b.performance_metrics.reliability_score -
              a.performance_metrics.reliability_score
          );
          break;
        case "proximity":
        default:
          break;
      }

      const response = {
        searchLocation: { longitude, latitude },
        searchRadius: maxDistanceKm,
        priorityOptimization: priorityType,
        carriersFound: optimizedCarriers.length,
        carriers: optimizedCarriers.map((carrier) => ({
          partnerId: carrier.partnerId || carrier.carrier_id,
          carrier_id: carrier.partnerId || carrier.carrier_id,
          name: carrier.name,
          scac: carrier.scac,
          type: carrier.type,
          cold_chain_capable: carrier.cold_chain_capable,
          cold_chain_tier: carrier.cold_chain_tier,
          distance_km: carrier.distance_km,
          headquarters: {
            city: carrier.headquarters.city,
            state: carrier.headquarters.state,
            country: carrier.headquarters.country,
          },
          performance: {
            cost_per_mile: carrier.performance_metrics.cost_per_mile,
            emissions_kg_per_mile:
              carrier.performance_metrics.emission_factor_kg_co2_per_mile,
            reliability_score: carrier.performance_metrics.reliability_score,
            on_time_delivery_rate:
              carrier.performance_metrics.on_time_delivery_rate,
            temperature_compliance_rate:
              carrier.performance_metrics.temperature_compliance_rate,
          },
          fleet: {
            total_vehicles: carrier.fleet.total_vehicles,
            capacity_per_vehicle_kg: carrier.fleet.capacity_per_vehicle_kg,
          },
          specialties: carrier.specialties || [],
        })),
      };

      return JSON.stringify(response, null, 2);
    } catch (error) {
      console.error("Error in findNearestCarriersTool:", error);
      return JSON.stringify({
        error: `Failed to find nearest carriers: ${error.message}`,
        searchLocation: { longitude, latitude },
      });
    }
  },
  {
    name: "find_nearest_carriers",
    description:
      "Find the nearest pharmaceutical carriers to a specific coordinate with optimization options. Returns core partnerId values and cold-chain metrics.",
    schema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Name of the tool for identification purposes",
          enum: ["find_nearest_carriers"],
        },
        longitude: {
          type: "number",
          description: "Longitude of the pickup/delivery location (-180 to 180)",
        },
        latitude: {
          type: "number",
          description: "Latitude of the pickup/delivery location (-90 to 90)",
        },
        maxDistanceKm: {
          type: "number",
          description: "Maximum search radius in kilometers (default: 1500km)",
          default: 1500,
        },
        limit: {
          type: "number",
          description: "Maximum number of carriers to return (default: 5)",
          default: 5,
        },
        priorityType: {
          type: "string",
          description:
            "Optimization priority: 'proximity', 'cost', 'emissions', or 'reliability'",
          enum: ["proximity", "cost", "emissions", "reliability"],
          default: "proximity",
        },
      },
      required: ["name", "longitude", "latitude"],
    },
  }
);

async function validateServiceCoverageHelper({
  longitude,
  latitude,
  includePerformanceAnalysis = true,
}) {
  try {
    console.log(
      `Validating service coverage for location [${longitude}, ${latitude}]`
    );

    const availableCarriers = await findCarriersForLocation(longitude, latitude);

    if (availableCarriers.length === 0) {
      return JSON.stringify({
        location: { longitude, latitude },
        serviceAvailable: false,
        carriersWithCoverage: 0,
        message:
          "No carriers serve this location within their defined service areas",
        recommendation:
          "Consider expanding search radius or using nearest carrier analysis",
      });
    }

    const carrierAnalysis = availableCarriers.map((carrier) => {
      const analysis = {
        partnerId: carrier.partnerId || carrier.carrier_id,
        carrier_id: carrier.partnerId || carrier.carrier_id,
        name: carrier.name,
        scac: carrier.scac,
        type: carrier.type,
        cold_chain_capable: carrier.cold_chain_capable,
        cold_chain_tier: carrier.cold_chain_tier,
        serviceAreas: carrier.service_areas || [],
        headquarters: {
          city: carrier.headquarters.city,
          state: carrier.headquarters.state,
          country: carrier.headquarters.country,
        },
        fleet: {
          total_vehicles: carrier.fleet.total_vehicles,
          capacity_per_vehicle_kg: carrier.fleet.capacity_per_vehicle_kg,
        },
        specialties: carrier.specialties || [],
      };

      if (includePerformanceAnalysis) {
        analysis.performance = {
          cost_per_mile: carrier.performance_metrics.cost_per_mile,
          emissions_kg_per_mile:
            carrier.performance_metrics.emission_factor_kg_co2_per_mile,
          reliability_score: carrier.performance_metrics.reliability_score,
          on_time_delivery_rate:
            carrier.performance_metrics.on_time_delivery_rate,
          temperature_compliance_rate:
            carrier.performance_metrics.temperature_compliance_rate,
          average_delivery_time_hours:
            carrier.performance_metrics.average_delivery_time_hours,
        };
      }

      return analysis;
    });

    const bestByCost = [...carrierAnalysis].sort(
      (a, b) => a.performance.cost_per_mile - b.performance.cost_per_mile
    )[0];

    const bestByEmissions = [...carrierAnalysis].sort(
      (a, b) =>
        a.performance.emissions_kg_per_mile -
        b.performance.emissions_kg_per_mile
    )[0];

    const bestByReliability = [...carrierAnalysis].sort(
      (a, b) =>
        b.performance.reliability_score - a.performance.reliability_score
    )[0];

    const response = {
      location: { longitude, latitude },
      serviceAvailable: true,
      carriersWithCoverage: availableCarriers.length,
      carriers: carrierAnalysis,
      recommendations: {
        mostCostEffective: bestByCost
          ? {
              partnerId: bestByCost.partnerId,
              name: bestByCost.name,
              cost_per_mile: bestByCost.performance.cost_per_mile,
            }
          : null,
        mostEcoFriendly: bestByEmissions
          ? {
              partnerId: bestByEmissions.partnerId,
              name: bestByEmissions.name,
              emissions_kg_per_mile:
                bestByEmissions.performance.emissions_kg_per_mile,
            }
          : null,
        mostReliable: bestByReliability
          ? {
              partnerId: bestByReliability.partnerId,
              name: bestByReliability.name,
              reliability_score: bestByReliability.performance.reliability_score,
            }
          : null,
      },
    };

    return JSON.stringify(response, null, 2);
  } catch (error) {
    console.error("Error in validateServiceCoverageHelper:", error);
    return JSON.stringify({
      error: `Failed to validate service coverage: ${error.message}`,
      location: { longitude, latitude },
    });
  }
}

export const validateServiceCoverageOriginTool = tool(
  async ({ longitude, latitude, includePerformanceAnalysis = true }) => {
    return await validateServiceCoverageHelper({
      longitude,
      latitude,
      includePerformanceAnalysis,
    });
  },
  {
    name: "validate_service_coverage_origin",
    description:
      "Validate which carriers cover the ORIGIN coordinates via MongoDB $geoIntersects. Returns core partnerId values and performance metrics.",
    schema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Name of the tool for identification purposes",
          enum: ["validate_service_coverage_origin"],
        },
        longitude: {
          type: "number",
          description: "Longitude of the ORIGIN location (-180 to 180)",
        },
        latitude: {
          type: "number",
          description: "Latitude of the ORIGIN location (-90 to 90)",
        },
        includePerformanceAnalysis: {
          type: "boolean",
          description: "Include detailed performance metrics (default: true)",
          default: true,
        },
      },
      required: ["name", "longitude", "latitude"],
    },
  }
);

export const validateServiceCoverageDestinationTool = tool(
  async ({ longitude, latitude, includePerformanceAnalysis = true }) => {
    return await validateServiceCoverageHelper({
      longitude,
      latitude,
      includePerformanceAnalysis,
    });
  },
  {
    name: "validate_service_coverage_destination",
    description:
      "Validate which carriers cover the DESTINATION coordinates via MongoDB $geoIntersects. Returns core partnerId values and performance metrics.",
    schema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Name of the tool for identification purposes",
          enum: ["validate_service_coverage_destination"],
        },
        longitude: {
          type: "number",
          description: "Longitude of the DESTINATION location (-180 to 180)",
        },
        latitude: {
          type: "number",
          description: "Latitude of the DESTINATION location (-90 to 90)",
        },
        includePerformanceAnalysis: {
          type: "boolean",
          description: "Include detailed performance metrics (default: true)",
          default: true,
        },
      },
      required: ["name", "longitude", "latitude"],
    },
  }
);

export const validateServiceCoverageTool = tool(
  async ({ longitude, latitude, includePerformanceAnalysis = true }) => {
    return await validateServiceCoverageHelper({
      longitude,
      latitude,
      includePerformanceAnalysis,
    });
  },
  {
    name: "validate_service_coverage",
    description:
      "Validate which carriers cover a specific location via MongoDB $geoIntersects.",
    schema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Name of the tool for identification purposes",
          enum: ["validate_service_coverage"],
        },
        longitude: {
          type: "number",
          description: "Longitude (-180 to 180)",
        },
        latitude: {
          type: "number",
          description: "Latitude (-90 to 90)",
        },
        includePerformanceAnalysis: {
          type: "boolean",
          default: true,
        },
      },
      required: ["name", "longitude", "latitude"],
    },
  }
);

/**
 * Tool to format and structure carrier alternatives with real data from MongoDB.
 * Looks up carriers by core partnerId (with graceful fallback to display name)
 * and calculates actual corridor distance from origin/destination site coordinates.
 */
export const formatAlternativesTool = tool(
  async ({
    carrierIds,
    carrierNames,
    shipmentDetails,
    origin,
    destination,
    originCoordinates,
    destinationCoordinates,
  }) => {
    try {
      const requested = Array.isArray(carrierIds) && carrierIds.length > 0
        ? carrierIds
        : Array.isArray(carrierNames)
          ? carrierNames
          : [];

      console.log(`Formatting alternatives for carriers: ${requested.join(", ")}`);

      const client = await getMongoClientPromise();
      const db = client.db(getDemoDbName());
      const carriersCollection = db.collection("carriers");

      // Join primarily on core partnerId (carrier_id), with name fallback for LLM tolerance
      const carriers = await carriersCollection
        .find({
          $or: [
            { partnerId: { $in: requested } },
            { carrier_id: { $in: requested } },
            { name: { $in: requested } },
          ],
        })
        .toArray();

      if (carriers.length === 0) {
        return JSON.stringify({
          error: "No matching carriers found in database",
          requested_carriers: requested,
        });
      }

      // Resolve actual shipment coordinates from MongoDB if not passed explicitly
      let origCoords = originCoordinates;
      let destCoords = destinationCoordinates;
      if ((!origCoords || !destCoords) && shipmentDetails?.shipment_id) {
        const shipmentDoc = await db
          .collection("shipments")
          .findOne({ shipment_id: shipmentDetails.shipment_id });
        if (shipmentDoc) {
          origCoords = origCoords || shipmentDoc.origin?.location?.coordinates;
          destCoords = destCoords || shipmentDoc.destination?.location?.coordinates;
        }
      }

      const greatCircleKm = haversineDistanceKm(origCoords, destCoords) || 1500;

      const alternatives = carriers.map((carrier, index) => {
        const metrics = carrier.performance_metrics;
        const fleet = carrier.fleet;
        const routingFactor = carrier.type === "air" ? 1.05 : 1.18;
        const estimatedDistanceKm = Math.round(greatCircleKm * routingFactor);
        const distanceInMiles = estimatedDistanceKm * KM_TO_MILES_CONVERSION;

        const baseCost = distanceInMiles * metrics.cost_per_mile;
        const weightSurcharge =
          (shipmentDetails?.weight_kg || 0) * WEIGHT_SURCHARGE_PER_KG;
        const estimatedCost = Math.round(baseCost + weightSurcharge);

        const estimatedTimeHours = Math.max(
          2,
          Math.round(estimatedDistanceKm / fleet.average_speed_kmh)
        );

        const emissionsKg = Math.round(
          distanceInMiles * metrics.emission_factor_kg_co2_per_mile
        );

        const coreCarrierId = carrier.partnerId || carrier.carrier_id;

        return {
          id: index + 1,
          partnerId: coreCarrierId,
          carrier_id: coreCarrierId,
          carrier: carrier.name,
          scac: carrier.scac,
          type: carrier.type,
          cold_chain_capable: carrier.cold_chain_capable,
          cold_chain_tier: carrier.cold_chain_tier,
          estimated_cost: estimatedCost,
          estimated_time_hours: estimatedTimeHours,
          distance_km: estimatedDistanceKm,
          reliability_score:
            metrics.reliability_score || metrics.on_time_delivery_rate,
          on_time_delivery_rate: metrics.on_time_delivery_rate,
          temperature_compliance_rate: metrics.temperature_compliance_rate,
          emissions_kg: emissionsKg,
          status: "Available",
          recommendation_type:
            index === 0 ? "Primary" : index === 1 ? "Secondary" : "Alternative",
          specialties: carrier.specialties || [],
          fleet_size: fleet.total_vehicles,
          capacity_per_vehicle_kg: fleet.capacity_per_vehicle_kg,
          headquarters: {
            city: carrier.headquarters.city,
            state: carrier.headquarters.state,
            country: carrier.headquarters.country,
          },
        };
      });

      // Preserve preferred ranking order: reliability/cold-chain primary first
      const response = {
        success: true,
        shipment_id: shipmentDetails?.shipment_id,
        alternatives_count: alternatives.length,
        alternatives,
        metadata: {
          great_circle_distance_km: Math.round(greatCircleKm),
          origin,
          destination,
          shipment_weight_kg: shipmentDetails?.weight_kg,
          shipment_value_usd: shipmentDetails?.value_usd,
        },
      };

      return JSON.stringify(response, null, 2);
    } catch (error) {
      console.error("Error in formatAlternativesTool:", error);
      return JSON.stringify({
        error: `Failed to format alternatives: ${error.message}`,
        requested_carriers: carrierIds || carrierNames,
      });
    }
  },
  {
    name: "format_alternatives",
    description:
      "Format recommended carriers into structured alternatives with real metrics and Haversine corridor distance from MongoDB. Pass core partnerIds in carrierIds (e.g., ['car-coldlink', 'car-skyline-air']).",
    schema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Name of the tool for identification purposes",
          enum: ["format_alternatives"],
        },
        carrierIds: {
          type: "array",
          description:
            "Array of core carrier partnerIds (e.g., ['car-coldlink', 'car-skyline-air'])",
          items: { type: "string" },
          minItems: 1,
        },
        carrierNames: {
          type: "array",
          description: "Optional carrier display names if partnerIds were not provided",
          items: { type: "string" },
        },
        shipmentDetails: {
          type: "object",
          description: "Shipment details for cost and time calculations",
          properties: {
            shipment_id: { type: "string" },
            productId: { type: "string" },
            weight_kg: { type: "number" },
            value_usd: { type: "number" },
            priority: { type: "string" },
            special_handling: {
              type: "array",
              items: { type: "string" },
            },
          },
          required: ["shipment_id"],
        },
        origin: {
          type: "string",
          description: "Origin location string (e.g., 'Memphis, TN, US')",
        },
        destination: {
          type: "string",
          description: "Destination location string (e.g., 'Denver, CO, US')",
        },
        originCoordinates: {
          type: "array",
          description: "Origin [longitude, latitude] from core site location",
          items: { type: "number" },
        },
        destinationCoordinates: {
          type: "array",
          description: "Destination [longitude, latitude] from core site location",
          items: { type: "number" },
        },
      },
      required: ["name", "carrierIds", "shipmentDetails", "origin", "destination"],
    },
  }
);