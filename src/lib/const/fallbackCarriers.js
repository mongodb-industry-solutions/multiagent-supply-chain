/**
 * Fallback carrier configurations for Transportation Planning
 * Uses core carrier partnerIds when agent response doesn't contain structured alternatives
 */

export const FALLBACK_CARRIERS = {
  COLDLINK: {
    id: 1,
    partnerId: "car-coldlink",
    carrier_id: "car-coldlink",
    carrier: "ColdLink Temperature Controlled",
    scac: "CLNK",
    type: "cold_chain_ground",
    cold_chain_capable: true,
    estimated_cost: 3480,
    estimated_time_hours: 18,
    reliability_score: 9.5,
    on_time_delivery_rate: 0.97,
    emissions_kg: 920,
    status: "Available",
    recommendation_type: "Primary",
    specialties: ["cold_chain_2_8c", "biologics", "validated_telemetry"],
  },

  SKYLINE_AIR: {
    id: 2,
    partnerId: "car-skyline-air",
    carrier_id: "car-skyline-air",
    carrier: "Skyline Air Freight",
    scac: "SKYA",
    type: "air",
    cold_chain_capable: true,
    estimated_cost: 6150,
    estimated_time_hours: 7,
    reliability_score: 9.3,
    on_time_delivery_rate: 0.96,
    emissions_kg: 1880,
    status: "Available",
    recommendation_type: "Secondary",
    specialties: ["expedited_air", "active_thermal_uld", "cold_chain_2_8c"],
  },
};

export const DEFAULT_ALTERNATIVES = [
  FALLBACK_CARRIERS.COLDLINK,
  FALLBACK_CARRIERS.SKYLINE_AIR,
];

/**
 * Parse agent response text for known core carrier mentions
 * @param {string} agentText - Agent response text
 * @returns {Array} - Array of matching fallback carriers
 */
export function parseFallbackCarriers(agentText = "") {
  const alternatives = [];

  if (
    agentText.includes("ColdLink") ||
    agentText.includes("car-coldlink")
  ) {
    alternatives.push(FALLBACK_CARRIERS.COLDLINK);
  }

  if (
    agentText.includes("Skyline Air") ||
    agentText.includes("car-skyline-air")
  ) {
    alternatives.push(FALLBACK_CARRIERS.SKYLINE_AIR);
  }

  return alternatives.length > 0 ? alternatives : DEFAULT_ALTERNATIVES;
}