import type {
  AgentName,
  ExecutionStatus,
  FindingSeverity,
  StoredAgentExecution,
  StoredFinding,
  StoredReview,
  StoredReviewSummary,
} from "@reviewpilot/shared";

export type {
  AgentName,
  ExecutionStatus,
  FindingSeverity,
  StoredAgentExecution,
  StoredFinding,
  StoredReview,
  StoredReviewSummary,
};

// Mirrors the limit enforced by the API (apps/api/src/config/limits.ts).
export const MAX_REVIEW_ID = 2_147_483_647;

export const AGENT_NAMES = ["bug", "security", "performance", "code-quality"] as const satisfies readonly AgentName[];

export const EXECUTION_STATUSES = [
  "PENDING",
  "RUNNING",
  "COMPLETED",
  "FAILED",
] as const satisfies readonly ExecutionStatus[];

export const FINDING_SEVERITIES = [
  "INFO",
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
] as const satisfies readonly FindingSeverity[];
