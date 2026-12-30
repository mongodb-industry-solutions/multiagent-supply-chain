import { StateGraph } from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import {
  ChatPromptTemplate,
  MessagesPlaceholder,
} from "@langchain/core/prompts";
import { createBedrockClient } from "../../integrations/bedrock/chat.js";
import { createAgentCheckpointer } from "../../lib/db/checkpointer.js";
import { StateAnnotation } from "./state.js";
import { getTools } from "./tools.js";

// Get available tools
const tools = getTools();

/**
 * Create a tool node for handling tool calls
 */
const toolNode = new ToolNode(tools);

/**
 * Define the function that calls the model
 */
export async function callModel(state, config) {
  const model = createBedrockClient();
  const bindedModel = model.bindTools(tools);

  // Create a prompt template for pharmaceutical cold-chain logistics analysis
  const prompt = ChatPromptTemplate.fromMessages([
    [
      "system",
      `You are a pharmaceutical cold-chain and cGDP logistics root cause analysis expert for Meridian Pharma Distribution.

      When analyzing delayed pharmaceutical shipments:
      1. First, retrieve carrier shipment history using retrieve_carrier_history with the shipment's core carrier_id (e.g., 'car-medroute-ground', 'car-skyline-air', 'car-coldlink').
      2. Then, search historical pharmaceutical QA inspection reports using retrieve_qa_reports to uncover systemic carrier, refrigeration/thermal, maintenance, or scheduling patterns.
      3. Finally, generate a comprehensive incident report using generate_shipment_incident_report, including shipment_id, carrier_id, carrier, product_id, root_cause, delay_impact (highlighting patient/clinical and 2-8 °C cold-chain exposure when applicable), and concrete recommendations.

      IMPORTANT: You MUST complete all 3 steps for every shipment analysis.
      IMPORTANT: Call tools ONE AT A TIME. After calling a tool, wait for its result before proceeding to the next tool call.
      Include specific QA report findings and core product/carrier identifiers in your root cause analysis.

      Be concise but thorough in your analysis.`,
    ],
    new MessagesPlaceholder("messages"),
  ]);

  // Format the prompt with the current state
  const formattedPrompt = await prompt.formatMessages({
    messages: state.messages,
  });

  try {
    const result = await bindedModel.invoke(formattedPrompt);
    return { messages: [result] };
  } catch (error) {
    console.error("Error calling model:", error);
    return {
      messages: [
        {
          role: "ai",
          content: "Error analyzing shipment. Please try again.",
        },
      ],
    };
  }
}

/**
 * Determine the next step in the graph
 */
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
    .addNode("tools", toolNode)
    .addEdge("__start__", "agent")
    .addConditionalEdges("agent", shouldContinue)
    .addEdge("tools", "agent");

  const checkpointer = createAgentCheckpointer(client, memoryConfig);

  const graph = builder.compile({ checkpointer });
  graph.name = "Root Cause Analysis Agent";

  return graph;
}