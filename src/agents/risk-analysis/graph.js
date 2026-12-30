import { StateGraph } from "@langchain/langgraph";
import {
  ChatPromptTemplate,
  MessagesPlaceholder,
} from "@langchain/core/prompts";
import { HumanMessage } from "@langchain/core/messages";
import { createBedrockClient } from "../../integrations/bedrock/chat.js";
import { createAgentCheckpointer } from "../../lib/db/checkpointer.js";
import { StateAnnotation } from "./state.js";
import {
  retrieveWeatherEvents,
  retrieveColdChainIncidents,
  retrieveCarrierPerformance,
} from "./tools.js";

function extractRouteParams(content) {
  let parsed = {};
  try {
    const match = content.match(/\{[\s\S]*\}/);
    if (match) parsed = JSON.parse(match[0]);
  } catch {
    // ignore parse errors
  }

  // Message shape: { route: <riskAnalysisData>, weights: {...} }
  const data = parsed.route || {};
  const nestedRoute = data.route || {};

  const origin = nestedRoute.origin || {};
  const destination = nestedRoute.destination || {};
  const carrierId = data.carrierId || data.partnerId || data.carrier_id || "";
  const carrier = data.carrier || "";
  const productId = data.productId || data.product?.productId || "";
  const storage = data.product?.storage || data.storage || "coldChain";
  const rawDate =
    data.estimated_delivery || data.shipment_date || data.created_at;
  const date =
    typeof rawDate === "string"
      ? rawDate
      : rawDate?.$date ?? new Date().toISOString();

  const weights = parsed.weights || {};

  return {
    origin,
    destination,
    carrierId,
    carrier,
    productId,
    storage,
    date,
    weights,
  };
}

// Node 1: fetch all tool data in parallel — no LLM call
async function fetchData(state, config) {
  const lastMessage = state.messages[state.messages.length - 1];
  const content =
    typeof lastMessage.content === "string" ? lastMessage.content : "";
  const {
    origin,
    destination,
    carrierId,
    carrier,
    productId,
    storage,
    date,
    weights,
  } = extractRouteParams(content);

  const [weatherResults, coldChainResults, carrierResults] = await Promise.all([
    retrieveWeatherEvents.invoke(
      { origin, destination, date, name: "retrieve_weather_events" },
      config
    ),
    retrieveColdChainIncidents.invoke(
      {
        carrierId: carrierId || carrier,
        productId,
        storage,
        name: "retrieve_cold_chain_incidents",
      },
      config
    ),
    retrieveCarrierPerformance.invoke(
      {
        carrierId: carrierId || carrier,
        carrier,
        name: "retrieve_carrier_performance",
      },
      config
    ),
  ]);

  const currentWeights = Object.entries(weights)
    .map(([k, v]) => `  ${k}: ${v}`)
    .join("\n");

  return {
    messages: [
      new HumanMessage(
        `Route context: ${origin.city || "Origin"}, ${origin.state || ""} (${origin.siteId || ""}) -> ${destination.city || "Destination"}, ${destination.state || ""} (${destination.siteId || ""}), carrier=${carrier} (${carrierId}), product=${productId} (storage=${storage}).\n\nCurrent risk weights:\n${currentWeights}\n\nData retrieved:\nWeather Events: ${weatherResults}\nCold-Chain & Compliance Incidents: ${coldChainResults}\nCarrier Performance: ${carrierResults}`
      ),
    ],
  };
}

const analyzePrompt = ChatPromptTemplate.fromMessages([
  [
    "system",
    `You are a pharmaceutical supply chain and cold-chain risk analysis expert for Meridian Pharma Distribution. Be concise.
Based on the domestic US weather events, cold-chain thermal/cGDP compliance incidents, and carrier performance history provided, write a brief risk analysis (3-5 sentences) tailored to pharmaceutical distribution.
End with a JSON block using exactly these keys: carrierReliability, routeComplexity, weatherPatterns, coldChainExcursion.
Each value: {{"suggestedWeight": <number 0-1>, "reason": "<short string>"}}.
IMPORTANT: The current weights are shown in the message. For any factor whose current weight is already 0.8 or higher, you MUST keep suggestedWeight at or below its current value. Never suggest a higher value for those factors.`,
  ],
  new MessagesPlaceholder("messages"),
]);

// Node 2: analyze the fetched data — one LLM call
async function analyze(state) {
  const model = createBedrockClient();
  const formattedPrompt = await analyzePrompt.formatMessages({
    messages: state.messages,
  });

  try {
    const result = await model.invoke(formattedPrompt);
    return { messages: [result] };
  } catch (error) {
    console.error("Error in risk analysis:", error);
    return {
      messages: [
        { role: "ai", content: "Error analyzing risk. Please try again." },
      ],
    };
  }
}

export function createAgentGraph(client, memoryConfig) {
  const builder = new StateGraph(StateAnnotation)
    .addNode("fetchData", fetchData)
    .addNode("analyze", analyze)
    .addEdge("__start__", "fetchData")
    .addEdge("fetchData", "analyze")
    .addEdge("analyze", "__end__");

  const checkpointer = createAgentCheckpointer(client, memoryConfig);

  const graph = builder.compile({ checkpointer });
  graph.name = "Risk Analysis Agent";
  return graph;
}
