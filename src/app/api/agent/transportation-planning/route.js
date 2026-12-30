import getMongoClientPromise from "@/integrations/mongodb/client";
import { getAgentMemoryConfig, getDemoDbName } from "@/lib/db/config";

export async function POST(request) {
  try {
    const { shipmentData } = await request.json();

    if (!shipmentData || !shipmentData.shipment_id) {
      return Response.json(
        { error: "Shipment data with shipment_id is required" },
        { status: 400 }
      );
    }

    console.log("Received RCA data:", JSON.stringify(shipmentData, null, 2));

    // Fetch complete shipment details from MongoDB
    const client = await getMongoClientPromise();
    const db = client.db(getDemoDbName());
    const shipmentsCollection = db.collection("shipments");

    const fullShipment = await shipmentsCollection.findOne({
      shipment_id: shipmentData.shipment_id,
    });

    if (!fullShipment) {
      return Response.json(
        {
          error: `Shipment ${shipmentData.shipment_id} not found in database`,
        },
        { status: 404 }
      );
    }

    console.log("Found full shipment:", JSON.stringify(fullShipment, null, 2));

    const originCoords = fullShipment.origin?.location?.coordinates;
    const destCoords = fullShipment.destination?.location?.coordinates;

    // Create detailed message for the Transportation Planning Agent
    const message = `Find alternative routes for delayed pharmaceutical shipment:

Shipment ID: ${fullShipment.shipment_id}
Priority: ${fullShipment.priority}
Origin: ${fullShipment.origin?.name} (${fullShipment.origin?.siteId}) - ${fullShipment.origin?.city}, ${fullShipment.origin?.state}, ${fullShipment.origin?.country} | coordinates: ${JSON.stringify(originCoords)}
Destination: ${fullShipment.destination?.name} (${fullShipment.destination?.siteId}) - ${fullShipment.destination?.city}, ${fullShipment.destination?.state}, ${fullShipment.destination?.country} | coordinates: ${JSON.stringify(destCoords)}
Failed Carrier: ${fullShipment.carrier} (${fullShipment.carrierId})
Delay Reason: ${shipmentData.root_cause || fullShipment.delay_reason || "Unknown"}
Product: ${fullShipment.product?.name} (${fullShipment.productId})
Storage Requirement: ${fullShipment.product?.storage} (${fullShipment.product?.temperature_range || "standard"})
Weight: ${fullShipment.product?.weight_kg} kg
Value: $${fullShipment.product?.value_usd}
Special Handling: ${fullShipment.special_handling ? fullShipment.special_handling.join(", ") : "None"}

Root Cause Analysis: ${shipmentData.root_cause}
Delay Impact: ${shipmentData.delay_impact}

Please validate origin and destination service coverage via geospatial queries, exclude the failed carrier (${fullShipment.carrierId}), and call format_alternatives with the recommended core carrierIds and origin/destination coordinates.`;

    // Call Transportation Planning Agent with its dedicated memory database config
    const threadId = `transportation-${shipmentData.shipment_id}-${Date.now()}`;

    const { createAgentGraph } = await import(
      "@/agents/transportation/graph.js"
    );
    const { HumanMessage } = await import("@langchain/core/messages");

    const memoryConfig = getAgentMemoryConfig("transportation-planning");
    const agentGraph = createAgentGraph(client, memoryConfig);
    
    // Invoke the agent and get full state
    const finalState = await agentGraph.invoke({
      messages: [new HumanMessage(message)],
    }, {
      recursionLimit: 25,
      configurable: { thread_id: threadId }
    });
    
    // Extract the agent's response
    const messages = finalState.messages;
    const lastMessage = messages[messages.length - 1];
    
    // DEBUG: Log all messages to understand what the agent is doing
    console.log('🔍 ALL AGENT MESSAGES:');
    messages.forEach((msg, i) => {
      const contentPreview = typeof msg.content === 'string' 
        ? msg.content.substring(0, 100) + '...'
        : Array.isArray(msg.content)
        ? `[Array with ${msg.content.length} items]`
        : `[${typeof msg.content}]`;
        
      console.log(`${i}: ${msg.constructor.name}`, {
        content: contentPreview,
        tool_calls: msg.tool_calls?.map(tc => tc.name),
        name: msg.name
      });
    });
    
    // Look for format_alternatives tool results in the messages
    let structuredAlternatives = null;
    let foundFormatAlternatives = false;
    
    for (const message of messages) {
      if (message.tool_calls) {
        console.log('🔧 Found tool calls:', message.tool_calls.map(tc => tc.name));
        for (const toolCall of message.tool_calls) {
          if (toolCall.name === 'format_alternatives') {
            foundFormatAlternatives = true;
            console.log('✅ Found format_alternatives tool call!', { toolCallId: toolCall.id });
            
            // Find the corresponding tool result
            const toolResult = messages.find(m => 
              m.name === 'format_alternatives' && m.content
            );
            
            console.log('🔍 Looking for tool result with name format_alternatives');
            console.log('🔍 Available tool messages:', messages.filter(m => m.name).map(m => ({ name: m.name, hasContent: !!m.content })));
            
            if (toolResult) {
              try {
                structuredAlternatives = JSON.parse(toolResult.content);
                console.log('✅ Parsed structured alternatives:', structuredAlternatives);
              } catch (e) {
                console.error('❌ Failed to parse tool result:', e);
                console.log('Raw tool result content:', toolResult.content);
              }
            } else {
              console.log('⚠️ No tool result found for format_alternatives call');
            }
          }
        }
      }
    }
    
    if (!foundFormatAlternatives) {
      console.log('❌ Agent did NOT call format_alternatives tool');
      console.log('🔍 Available tools in agent response:', messages.filter(m => m.tool_calls).map(m => m.tool_calls.map(tc => tc.name)));
    }

    return Response.json({
      success: true,
      agent_response: lastMessage.content,
      threadId: threadId,
      alternatives: structuredAlternatives?.alternatives || null,
      metadata: structuredAlternatives?.metadata || null
    });
    
  } catch (error) {
    console.error("Transportation planning agent error:", error);
    return Response.json(
      { error: "Failed to process transportation planning request" },
      { status: 500 }
    );
  }
}