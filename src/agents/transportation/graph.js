import { StateGraph } from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import {
  ChatPromptTemplate,
  MessagesPlaceholder,
} from "@langchain/core/prompts";
import { createBedrockClient } from "../../integrations/bedrock/chat.js";
import { createAgentCheckpointer } from "../../lib/db/checkpointer.js";
import { StateAnnotation } from "./state.js";
import {
  findNearestCarriersTool,
  validateServiceCoverageOriginTool,
  validateServiceCoverageDestinationTool,
  formatAlternativesTool,
} from "./tools.js";

const tools = [
  findNearestCarriersTool,
  validateServiceCoverageOriginTool,
  validateServiceCoverageDestinationTool,
  formatAlternativesTool,
];

const prompt = ChatPromptTemplate.fromMessages([
  [
    "system",
    `You are the Pharmaceutical Transportation Planning agent for Meridian Pharma Distribution, specialized in finding geographically validated alternative carriers and cold-chain routes for delayed domestic US shipments.

    IMPORTANT: Call tools ONE AT A TIME. After calling a tool, wait for its result before proceeding to the next tool call.

    Your workflow MUST follow these steps:
    1. Extract origin and destination GeoJSON coordinates [longitude, latitude] from the shipment details (origin.location.coordinates and destination.location.coordinates).
    2. **CRITICAL**: Use validate_service_coverage_origin for the ORIGIN coordinates AND validate_service_coverage_destination for the DESTINATION coordinates.
    3. Only consider carriers that cover BOTH origin AND destination AND exclude the failed/delayed carrier (matched by core carrierId / partnerId).
    4. For cold-chain products (storage === 'coldChain', such as insulin-glargine-100u or adalimumab-40mg), prioritize validated 2-8 °C cold-chain capability and explain the trade-off between validated cold-chain ground (cost/emissions) and expedited cold-chain air (speed/thermal hold protection).
    5. If no alternative carriers cover both points, use find_nearest_carriers as a fallback and clearly note the coverage limitation.
    6. **IMPORTANT**: Finish by calling format_alternatives with the recommended core carrierIds (e.g., ['car-coldlink', 'car-skyline-air']), originCoordinates, and destinationCoordinates so real distance, cost, transit time, and emissions are computed from MongoDB.

    Available tools:
    - validate_service_coverage_origin: **USE THIS FIRST** - Check which carriers cover the ORIGIN coordinates via $geoIntersects
    - validate_service_coverage_destination: **USE THIS SECOND** - Check which carriers cover the DESTINATION coordinates via $geoIntersects
    - find_nearest_carriers: Find carriers nearest a coordinate (fallback only if coverage validation yields no alternative)
    - format_alternatives: Convert recommended core carrierIds into structured alternatives with accurate distance, cost, transit time, and cold-chain metrics from MongoDB

    **Coverage & Exclusion Rules**:
    - A carrier is suitable ONLY if it serves BOTH origin AND destination locations AND is NOT the failed carrier on the shipment.
    - Explicitly mention any carrier excluded by geography (e.g., outside its service area polygon) or because it is the failed carrier.

    Current time: {time}.`,
  ],
  new MessagesPlaceholder("messages"),
]);

export async function callModel(state) {
  const model = createBedrockClient();
  const bindedModel = model.bindTools(tools);
  const formattedPrompt = await prompt.formatMessages({
    time: new Date().toISOString(),
    messages: state.messages,
  });
  const result = await bindedModel.invoke(formattedPrompt);
  
  // Parse any structured alternatives from the model response
  let alternatives = state.alternatives || [];
  
  // Check if model provided structured alternatives (this would be enhanced with custom parsing)
  if (result.content && typeof result.content === 'string') {
    try {
      // Look for JSON-like structures in the response that could be alternatives
      const jsonMatch = result.content.match(/\{[\s\S]*"alternatives"[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.alternatives && Array.isArray(parsed.alternatives)) {
          alternatives = parsed.alternatives;
        }
      }
    } catch (e) {
      // If parsing fails, alternatives will remain empty/previous state
      console.log('Could not parse alternatives from model response');
    }
  }
  
  return { 
    messages: [result],
    alternatives 
  };
}

export function shouldContinue(state) {
  const messages = state.messages;
  const lastMessage = messages[messages.length - 1];

  // If the last message has tool calls, route to tools node
  if (lastMessage.tool_calls && lastMessage.tool_calls.length > 0) {
    return "tools";
  }

  // Otherwise, end the graph
  return "__end__";
}

export function createAgentGraph(client, memoryConfig) {
  const builder = new StateGraph(StateAnnotation)
    .addNode("agent", callModel)
    .addNode("tools", new ToolNode(tools))
    .addEdge("__start__", "agent")
    .addConditionalEdges("agent", shouldContinue)
    .addEdge("tools", "agent");

  const checkpointer = createAgentCheckpointer(client, memoryConfig);

  const graph = builder.compile({ checkpointer });
  graph.name = "Transportation Planning Agent";
  return graph;
}