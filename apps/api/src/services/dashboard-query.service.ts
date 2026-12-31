import type {
  AgentName,
  DashboardAgentStats,
  DashboardFindingStats,
  DashboardOverview,
  DashboardRecentReview,
  DashboardReviewStats,
  ExecutionStatus,
  FindingSeverity,
} from "@reviewpilot/shared";
import { SPECIALISED_AGENT_NAMES } from "../agents/agent.registry.js";
import type { Prisma } from "../generated/prisma/client.js";
import { prisma } from "./database.service.js";

export const RECENT_REVIEW_LIMIT = 10;

const EXECUTION_STATUSES = ["PENDING", "RUNNING", "COMPLETED", "FAILED"] as const satisfies readonly ExecutionStatus[];

type StatusGroup = { status: ExecutionStatus; _count: { _all: number } };
type SeverityGroup = { severity: FindingSeverity; _count: { _all: number } };
type AgentGroup = { agentName: string; status: ExecutionStatus; _count: { _all: number } };

const recentReviewInclude = {
  pullRequest: {
    select: {
      number: true,
      title: true,
      repository: {
        select: {
          name: true,
          fullName: true,
          owner: { select: { login: true } },
        },
      },
    },
  },
  agentExecutions: {
    select: {
      status: true,
      findings: { select: { severity: true } },
    },
  },
} satisfies Prisma.ReviewInclude;

type RecentReviewRecord = Prisma.ReviewGetPayload<{ include: typeof recentReviewInclude }>;

const toIso = (value: Date | null): string | null => value?.toISOString() ?? null;

const countOf = (value: number | undefined): number => value ?? 0;

const emptyReviewStats = (): DashboardReviewStats => ({
  total: 0,
  completed: 0,
  failed: 0,
  pending: 0,
  running: 0,
});

const emptyFindingStats = (): DashboardFindingStats => ({
  total: 0,
  critical: 0,
  high: 0,
  medium: 0,
  low: 0,
  info: 0,
});

const emptyAgentStats = (agentName: AgentName): DashboardAgentStats => ({
  agentName,
  completed: 0,
  failed: 0,
  running: 0,
  pending: 0,
});

const isExecutionStatus = (value: string): value is ExecutionStatus =>
  (EXECUTION_STATUSES as readonly string[]).includes(value);

const isSpecialisedAgent = (value: string): value is AgentName =>
  (SPECIALISED_AGENT_NAMES as readonly string[]).includes(value);

export const toReviewStats = (groups: StatusGroup[]): DashboardReviewStats => {
  const stats = emptyReviewStats();

  for (const group of groups) {
    const count = countOf(group._count._all);
    stats.total += count;
    switch (group.status) {
      case "COMPLETED":
        stats.completed += count;
        break;
      case "FAILED":
        stats.failed += count;
        break;
      case "PENDING":
        stats.pending += count;
        break;
      case "RUNNING":
        stats.running += count;
        break;
    }
  }

  return stats;
};

export const toFindingStats = (groups: SeverityGroup[]): DashboardFindingStats => {
  const stats = emptyFindingStats();

  for (const group of groups) {
    const count = countOf(group._count._all);
    stats.total += count;
    switch (group.severity) {
      case "CRITICAL":
        stats.critical += count;
        break;
      case "HIGH":
        stats.high += count;
        break;
      case "MEDIUM":
        stats.medium += count;
        break;
      case "LOW":
        stats.low += count;
        break;
      case "INFO":
        stats.info += count;
        break;
    }
  }

  return stats;
};

export const toAgentStats = (groups: AgentGroup[]): DashboardAgentStats[] => {
  const byAgent = new Map<AgentName, DashboardAgentStats>(
    SPECIALISED_AGENT_NAMES.map((agentName) => [agentName, emptyAgentStats(agentName)]),
  );

  for (const group of groups) {
    if (!isSpecialisedAgent(group.agentName) || !isExecutionStatus(group.status)) {
      continue;
    }

    const stats = byAgent.get(group.agentName);
    if (!stats) {
      continue;
    }

    const count = countOf(group._count._all);
    switch (group.status) {
      case "COMPLETED":
        stats.completed += count;
        break;
      case "FAILED":
        stats.failed += count;
        break;
      case "RUNNING":
        stats.running += count;
        break;
      case "PENDING":
        stats.pending += count;
        break;
    }
  }

  return SPECIALISED_AGENT_NAMES.map((agentName) => byAgent.get(agentName) ?? emptyAgentStats(agentName));
};

const repositoryOwnerName = (review: RecentReviewRecord): { owner: string; name: string } => {
  const repository = review.pullRequest.repository;
  const owner = repository.owner.login.trim();
  const name = repository.name.trim();

  if (owner && name) {
    return { owner, name };
  }

  const [fullOwner = "", fullName = ""] = repository.fullName.split("/");
  return { owner: owner || fullOwner, name: name || fullName };
};

const countFindingsBySeverity = (
  findings: { severity: FindingSeverity }[],
  severity: FindingSeverity,
): number => findings.filter((finding) => finding.severity === severity).length;

export const toDashboardRecentReview = (review: RecentReviewRecord): DashboardRecentReview => {
  const findings = review.agentExecutions.flatMap((execution) => execution.findings);
  const { owner, name } = repositoryOwnerName(review);

  return {
    id: review.id,
    status: review.status,
    repositoryOwner: owner,
    repositoryName: name,
    pullRequestNumber: review.pullRequest.number,
    pullRequestTitle: review.pullRequest.title,
    headSha: review.headSha,
    createdAt: review.createdAt.toISOString(),
    startedAt: toIso(review.startedAt),
    completedAt: toIso(review.completedAt),
    totalFindings: findings.length,
    criticalFindings: countFindingsBySeverity(findings, "CRITICAL"),
    highFindings: countFindingsBySeverity(findings, "HIGH"),
    completedAgents: review.agentExecutions.filter((execution) => execution.status === "COMPLETED").length,
    failedAgents: review.agentExecutions.filter((execution) => execution.status === "FAILED").length,
  };
};

export const getDashboardOverview = async (): Promise<DashboardOverview> => {
  const [reviewGroups, findingGroups, repositories, pullRequests, agentGroups] = await Promise.all([
    prisma.review.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    prisma.finding.groupBy({
      by: ["severity"],
      _count: { _all: true },
    }),
    prisma.repository.count(),
    prisma.pullRequest.count(),
    prisma.agentExecution.groupBy({
      by: ["agentName", "status"],
      _count: { _all: true },
    }),
  ]);

  return {
    reviews: toReviewStats(reviewGroups),
    findings: toFindingStats(findingGroups),
    repositories,
    pullRequests,
    agents: toAgentStats(agentGroups),
  };
};

export const listRecentDashboardReviews = async (): Promise<DashboardRecentReview[]> => {
  const reviews = await prisma.review.findMany({
    take: RECENT_REVIEW_LIMIT,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: recentReviewInclude,
  });

  return reviews.map(toDashboardRecentReview);
};
