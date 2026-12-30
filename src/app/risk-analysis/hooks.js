import { useState, useCallback } from "react";
import { callRiskAnalysisAgent } from "@/lib/api/agent";

const WEATHER_PRONE_STATES = new Set([
  "CO",
  "TN",
  "IN",
  "TX",
  "AZ",
  "GA",
  "NC",
]);

const EXTREME_THERMAL_STATES = new Set(["AZ", "TX", "TN", "CO", "GA"]);

const FACTOR_KEYS = [
  "carrierReliability",
  "routeComplexity",
  "weatherPatterns",
  "coldChainExcursion",
];

const clamp01 = (value) => Math.max(0, Math.min(1, Number(value) || 0));

const safeParseJson = (value) => {
  try {
    return JSON.parse(value);
  } catch (error) {
    return null;
  }
};

const deriveCarrierReliability = (routeData) => {
  const rawScore = routeData?.reliability_score;
  const normalized =
    typeof rawScore === "number"
      ? rawScore > 10
        ? clamp01(rawScore / 100)
        : rawScore > 1
          ? clamp01(rawScore / 10)
          : clamp01(rawScore)
      : 0.7;
  return {
    score: clamp01(1 - normalized),
    detail: rawScore
      ? `Carrier reliability ${(normalized * 100).toFixed(0)}% → risk ${((1 - normalized) * 100).toFixed(0)}%`
      : "No carrier reliability score provided; assuming moderate risk",
  };
};

const deriveRouteComplexity = (routeData) => {
  const transitHours = routeData?.time_hours ?? 24;
  const durationRisk = clamp01(transitHours / 48);
  const isAir = routeData?.carrierType === "air";
  const score = clamp01(durationRisk * 0.7 + (isAir ? 0.15 : 0.1));
  return {
    score,
    detail: `Domestic corridor transit ${transitHours}h (${isAir ? "air cargo transfer + tarmac ULD" : "direct highway lane"})`,
  };
};

const deriveWeatherRisk = (routeData) => {
  const originState = routeData?.route?.origin?.state;
  const destinationState = routeData?.route?.destination?.state;
  const riskRegion =
    (originState && WEATHER_PRONE_STATES.has(originState)) ||
    (destinationState && WEATHER_PRONE_STATES.has(destinationState));
  const score = clamp01(riskRegion ? 0.58 : 0.3);
  return {
    score,
    detail: riskRegion
      ? `Corridor intersects active seasonal weather states (${[originState, destinationState].filter(Boolean).join(" → ")})`
      : "Moderate seasonal weather exposure",
  };
};

const deriveColdChainRisk = (routeData) => {
  const isColdChain = routeData?.product?.storage === "coldChain";
  const originState = routeData?.route?.origin?.state;
  const destinationState = routeData?.route?.destination?.state;
  const extremeThermal =
    (originState && EXTREME_THERMAL_STATES.has(originState)) ||
    (destinationState && EXTREME_THERMAL_STATES.has(destinationState));
  const tempCompliance = routeData?.temperature_compliance_rate;
  const baseRisk = isColdChain ? 0.48 : 0.18;
  const thermalAdjustment = extremeThermal ? 0.15 : 0;
  const carrierCredit = typeof tempCompliance === "number" && tempCompliance >= 0.99 ? -0.18 : 0;
  const score = clamp01(baseRisk + thermalAdjustment + carrierCredit);
  return {
    score,
    detail: isColdChain
      ? `2–8 °C cold-chain cargo${extremeThermal ? " through extreme ambient-temp corridor" : ""}${typeof tempCompliance === "number" ? ` (carrier ${(tempCompliance * 100).toFixed(1)}% thermal compliance)` : ""}`
      : "15–25 °C ambient pharmaceutical lane (lower thermal excursion risk)",
  };
};

const deriveFactorDefaults = (routeData) => ({
  carrierReliability: deriveCarrierReliability(routeData),
  routeComplexity: deriveRouteComplexity(routeData),
  weatherPatterns: deriveWeatherRisk(routeData),
  coldChainExcursion: deriveColdChainRisk(routeData),
});

const mergeFactorData = (parsedFactors, derivedFactors) =>
  FACTOR_KEYS.reduce((acc, key) => {
    const parsed = parsedFactors?.[key];
    if (parsed && typeof parsed.score === "number") {
      acc[key] = {
        score: clamp01(parsed.score),
        detail: parsed.detail || derivedFactors[key].detail,
      };
    } else {
      acc[key] = derivedFactors[key];
    }
    return acc;
  }, {});

const calculateRiskMetrics = (factors, weights, routeData) => {
  const totalWeight = FACTOR_KEYS.reduce(
    (sum, key) => sum + (Number(weights?.[key]) || 0),
    0
  );
  const normalizedWeight = totalWeight || 1;
  const weightedRisk =
    FACTOR_KEYS.reduce(
      (sum, key) =>
        sum + (Number(weights?.[key]) || 0) * (factors[key]?.score ?? 0),
      0
    ) / normalizedWeight;
  
  const routeCost = Number(routeData?.cost) || 0;
  
  // VaR formula: Base cost + risk-based penalties
  // Base: 50% of route cost (minimum operational exposure)
  // Risk premium: Route cost × weighted risk (potential additional costs from delays, penalties, etc.)
  const baseCost = routeCost * 0.5;
  const riskPremium = routeCost * weightedRisk;
  const valueAtRisk = baseCost + riskPremium;
  
  return {
    weightedRisk: clamp01(weightedRisk),
    valueAtRisk,
  };
};

export function useRiskAnalysis() {
  const [availableRoutes, setAvailableRoutes] = useState([]);
  const [selectedRouteId, setSelectedRouteId] = useState(null);
  const [agentActive, setAgentActive] = useState(false);
  const [riskReports, setRiskReports] = useState([]);
  const [agentLogs, setAgentLogs] = useState([]);
  const [riskAnalysis, setRiskAnalysis] = useState(null);
  const [currentThreadId, setCurrentThreadId] = useState(null); // Track persistent thread ID

  // Load available routes (replace with real API if needed)
  const loadAvailableRoutes = useCallback(async () => {
    // Example: Load from sessionStorage
    const routeData = sessionStorage.getItem("selected_route_for_risk");
    if (routeData) {
      const parsed = JSON.parse(routeData);
      setAvailableRoutes([parsed]);
      setSelectedRouteId(parsed.id || null);
      
      const routeSignature = `${parsed.carrier}-${parsed.route.origin.city}-${parsed.route.destination.city}`;
      const threadId = `risk-${routeSignature.replace(/\s+/g, '-').toLowerCase()}-${Date.now()}`;
      setCurrentThreadId(threadId);
    }
  }, []);

  // Analyze selected route
  const handleAnalyzeSelectedRoute = useCallback(
    async (routeData, weights) => {
      if (!routeData) return;
      setAgentActive(true);
      setAgentLogs([]);
      setRiskReports([]);
      setRiskAnalysis(null);

      console.log("Analyzing route:", routeData, "with weights:", weights);

      try {
        setAgentLogs((prev) => [
          ...prev,
          {
            type: "user",
            values: {
              content: `Starting risk analysis for selected route ${
                routeData.route.origin.city || "N/A"
              } → ${
                routeData.route.destination.city || "N/A"
              }`,
            },
          },
        ]);

        const agentResponse = await callRiskAnalysisAgent(routeData, {
          weights,
          threadId: currentThreadId, // Pass persistent thread ID
          onEvent: (evt) => {
            // Simplified event handling - match root cause analysis pattern exactly
            if (evt.type === "update" || evt.type === "tool_start" || evt.type === "tool_end") {
              setAgentLogs((prev) => [...prev, evt]);
            } else if (evt.type === "final") {
              setAgentLogs((prev) => [...prev, evt]);
            } else if (evt.type === "error") {
              setAgentLogs((prev) => [...prev, evt]);
            }
          },
        });


        function extractWeightBlock(text) {
          const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
          const candidate = fenceMatch ? fenceMatch[1] : text;

          const start = candidate.indexOf('{');
          if (start === -1) return null;
          let depth = 0;
          for (let i = start; i < candidate.length; i++) {
            if (candidate[i] === '{') depth++;
            else if (candidate[i] === '}') {
              depth--;
              if (depth === 0) {
                try {
                  const parsed = JSON.parse(candidate.slice(start, i + 1));
                  const keys = ['carrierReliability', 'routeComplexity', 'weatherPatterns', 'coldChainExcursion'];
                  const valid = keys.some(k => parsed[k] && typeof parsed[k].suggestedWeight === 'number');
                  return valid ? parsed : null;
                } catch {
                  return null;
                }
              }
            }
          }
          return null;
        }

        const parsed = safeParseJson(agentResponse);
        const derivedFactors = deriveFactorDefaults(routeData);
        const mergedFactors = mergeFactorData(parsed?.factors, derivedFactors);
        const metrics = calculateRiskMetrics(mergedFactors, weights, routeData);

        // Si el agente no devuelve parsed.summary, usa el texto completo
        const summaryText = parsed?.summary || agentResponse || "Risk analysis completed successfully.";

        // Busca el bloque JSON en el texto completo si no está en parsed
        const weightBlock = parsed?.weightRecommendations || extractWeightBlock(agentResponse);

        console.log("Risk analysis summary:", summaryText);
        console.log("Suggested weights block:", weightBlock);

        setRiskAnalysis({
          ...metrics,
          summary: summaryText,
          recommendations: parsed?.recommendations || [],
          weightRecommendations: weightBlock || null,
          factors: mergedFactors,
          weightsUsed: weights,
          rawResponse: parsed || agentResponse,
          route: routeData,
        });

        setRiskReports([
          {
            _id: Date.now(),
            route: routeData,
            summary: summaryText,
            weightedRisk: metrics.weightedRisk,
            valueAtRisk: metrics.valueAtRisk,
          },
        ]);
      } catch (error) {
        console.error("Error analyzing selected route:", error);
        setAgentLogs((prev) => [
          ...prev,
          {
            type: "error",
            values: {
              content: `Error: ${error.message}`,
            },
          },
        ]);
      } finally {
        setAgentActive(false);
      }
    },
    [currentThreadId]
  );

  return {
    availableRoutes,
    selectedRouteId,
    setSelectedRouteId,
    agentActive,
    riskReports,
    agentLogs,
    riskAnalysis,
    loadAvailableRoutes,
    handleAnalyzeSelectedRoute,
  };
}
