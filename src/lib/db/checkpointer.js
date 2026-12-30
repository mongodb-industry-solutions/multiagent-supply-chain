import { MongoDBSaver } from "@langchain/langgraph-checkpoint-mongodb";

/**
 * Create a MongoDBSaver checkpointer configured for a specific agent's memory database
 * and checkpoint collections. Accepts either a config object or legacy string dbName.
 */
export function createAgentCheckpointer(client, memoryConfig) {
  if (!client || !memoryConfig) return null;

  if (typeof memoryConfig === "string") {
    return new MongoDBSaver({ client, dbName: memoryConfig });
  }

  const {
    dbName,
    checkpointCollectionName,
    checkpointWritesCollectionName,
  } = memoryConfig;

  if (!dbName) return null;

  return new MongoDBSaver({
    client,
    dbName,
    ...(checkpointCollectionName ? { checkpointCollectionName } : {}),
    ...(checkpointWritesCollectionName ? { checkpointWritesCollectionName } : {}),
  });
}
