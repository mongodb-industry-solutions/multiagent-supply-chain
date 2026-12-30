export const DEFAULT_DEMO_DB_NAME = "logistics_disruption_dev";
export const DEFAULT_MEMORY_DB_NAME = "logistics_disruption_memory_dev";
export const DEFAULT_CORE_DB_NAME = "scm_core_dev";

// Protected databases that destructive demo seed operations must never target.
export const PROTECTED_DATABASES = new Set([
  "scm_core_dev",
  "multiagent-logistics",
  "admin",
  "local",
  "config",
]);

export const AGENT_MEMORY_SETTINGS = {
  "root-cause-analysis": {
    envVar: "RCA_MEMORY_DB_NAME",
    checkpointCollectionName: "rca_checkpoints",
    checkpointWritesCollectionName: "rca_checkpoint_writes",
  },
  "transportation-planning": {
    envVar: "TRANSPORTATION_MEMORY_DB_NAME",
    checkpointCollectionName: "transportation_checkpoints",
    checkpointWritesCollectionName: "transportation_checkpoint_writes",
  },
  "risk-analysis": {
    envVar: "RISK_MEMORY_DB_NAME",
    checkpointCollectionName: "risk_checkpoints",
    checkpointWritesCollectionName: "risk_checkpoint_writes",
  },
  test: {
    envVar: "TEST_MEMORY_DB_NAME",
    checkpointCollectionName: "test_checkpoints",
    checkpointWritesCollectionName: "test_checkpoint_writes",
  },
};

export function getDemoDbName() {
  return process.env.DATABASE_NAME || DEFAULT_DEMO_DB_NAME;
}

export function getCoreDbName() {
  return process.env.CORE_DB_NAME || DEFAULT_CORE_DB_NAME;
}

export function getMemoryDbName(agentId) {
  const settings = agentId ? AGENT_MEMORY_SETTINGS[agentId] : null;
  if (settings?.envVar && process.env[settings.envVar]) {
    return process.env[settings.envVar];
  }
  return process.env.MEMORY_DATABASE_NAME || DEFAULT_MEMORY_DB_NAME;
}

export function getAgentMemoryConfig(agentId) {
  const settings = AGENT_MEMORY_SETTINGS[agentId] || {};
  return {
    dbName: getMemoryDbName(agentId),
    checkpointCollectionName:
      settings.checkpointCollectionName || `${agentId || "agent"}_checkpoints`,
    checkpointWritesCollectionName:
      settings.checkpointWritesCollectionName ||
      `${agentId || "agent"}_checkpoint_writes`,
  };
}
