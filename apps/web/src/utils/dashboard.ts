import type { AgentName, FindingSeverity } from "../types/review";
import type { DashboardAgentStats, DashboardFindingStats, DashboardRecentReview } from "../types/dashboard";
import { FINDING_SEVERITY_ORDER } from "./findings";

export const DASHBOARD_AGENT_LABELS: Record<AgentName, string> = {
  bug: "Bug Agent",
  security: "Security Agent",
  performance: "Performance Agent",
  "code-quality": "Code Quality Agent",
};

export const dashboardReviewPath = (
  review: Pick<DashboardRecentReview, "repositoryOwner" | "repositoryName" | "pullRequestNumber">,
) => ({
  owner: review.repositoryOwner,
  repo: review.repositoryName,
  pullNumber: review.pullRequestNumber,
});

export const dashboardRepositoryLabel = (
  review: Pick<DashboardRecentReview, "repositoryOwner" | "repositoryName">,
): string => `${review.repositoryOwner}/${review.repositoryName}`;

export const dashboardActivityTime = (
  review: Pick<DashboardRecentReview, "startedAt" | "createdAt">,
): string => review.startedAt ?? review.createdAt;

export const agentExecutionTotal = (agent: DashboardAgentStats): number =>
  agent.completed + agent.failed + agent.running + agent.pending;

export const findingSeverityCount = (
  findings: DashboardFindingStats,
  severity: FindingSeverity,
): number => {
  switch (severity) {
    case "CRITICAL":
      return findings.critical;
    case "HIGH":
      return findings.high;
    case "MEDIUM":
      return findings.medium;
    case "LOW":
      return findings.low;
    case "INFO":
      return findings.info;
  }
};

export const findingSeverityRows = (findings: DashboardFindingStats) =>
  FINDING_SEVERITY_ORDER.map((severity) => ({
    severity,
    count: findingSeverityCount(findings, severity),
  }));
