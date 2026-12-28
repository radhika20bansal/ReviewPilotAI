import type { AgentExecutionMetadata, AgentFinding, AgentInput, AgentName, AgentResult } from "@reviewpilot/shared";
import { agentResultSchema } from "./agent.schema.js";

// Implementations must resolve with a result that passes agentResultSchema and reject on failure.
export interface Agent {
  readonly name: AgentName;
  run(input: AgentInput): Promise<AgentResult>;
}

export type AgentUsage = Pick<AgentExecutionMetadata, "model" | "promptTokens" | "completionTokens">;

const NO_USAGE: AgentUsage = { model: null, promptTokens: null, completionTokens: null };

export const buildAgentResult = (
  agentName: AgentName,
  findings: AgentFinding[],
  startedAt: Date,
  usage: AgentUsage = NO_USAGE,
): AgentResult => {
  const completedAt = new Date();
  return agentResultSchema.parse({
    agentName,
    findings,
    metadata: {
      ...usage,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      durationMs: completedAt.getTime() - startedAt.getTime(),
    },
  });
};
