import type { AgentName } from "@reviewpilot/shared";
import type { Agent } from "./agent.js";
import { BugDetectionAgent } from "./bug-detection.agent.js";
import { CodeQualityAgent } from "./code-quality.agent.js";
import { PerformanceAgent } from "./performance.agent.js";
import { SecurityAgent } from "./security.agent.js";

export const SPECIALISED_AGENT_NAMES = [
  "bug",
  "security",
  "performance",
  "code-quality",
] as const satisfies readonly AgentName[];

// Instantiated once so each review reuses the same deterministic agent implementations.
export const specialisedAgents: readonly Agent[] = [
  new BugDetectionAgent(),
  new SecurityAgent(),
  new PerformanceAgent(),
  new CodeQualityAgent(),
];
