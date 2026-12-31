import type {
  DashboardOverview,
  DashboardRecentReview,
} from "../types/dashboard";
import type { ApiErrorCode, ApiErrorResponse, PaginatedResponse } from "../types/api";
import type {
  GitHubPullRequestDetails,
  GitHubPullRequestSummary,
  GitHubRepository,
  GitHubUser,
  Pagination,
} from "../types/github";
import {
  AGENT_NAMES,
  type AgentName,
  type ExecutionStatus,
  type StoredAgentExecution,
  type StoredFinding,
  type StoredReview,
  type StoredReviewSummary,
} from "../types/review";

export const makeUser = (login = "octocat"): GitHubUser => ({
  id: 1,
  login,
  type: "User",
  avatarUrl: `https://avatars.example.com/${login}`,
  htmlUrl: `https://github.com/${login}`,
});

export function makeRepository(overrides: Partial<GitHubRepository> = {}): GitHubRepository {
  const owner = overrides.owner ?? "acme";
  const name = overrides.name ?? "web-app";
  return {
    id: 100,
    name,
    owner,
    fullName: `${owner}/${name}`,
    ownerAccount: makeUser(owner),
    isPrivate: false,
    description: "Customer facing storefront",
    defaultBranch: "main",
    language: "TypeScript",
    htmlUrl: `https://github.com/${owner}/${name}`,
    updatedAt: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

export function makePullRequest(
  overrides: Partial<GitHubPullRequestSummary> = {},
): GitHubPullRequestSummary {
  const number = overrides.number ?? 42;
  return {
    id: 1000 + number,
    number,
    title: "Add checkout validation",
    state: "open",
    draft: false,
    author: makeUser("hubot"),
    headRef: "feature/checkout",
    baseRef: "develop",
    htmlUrl: `https://github.com/acme/web-app/pull/${number}`,
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-15T12:00:00Z",
    ...overrides,
  };
}

export const makePullRequestDetails = (
  overrides: Partial<GitHubPullRequestDetails> = {},
): GitHubPullRequestDetails => ({
  ...makePullRequest(),
  body: "Validates the shipping address.",
  merged: false,
  mergeable: true,
  headSha: "abcdef1234567890",
  baseSha: "1234567890abcdef",
  labels: ["enhancement"],
  commits: 3,
  additions: 120,
  deletions: 15,
  changedFiles: 7,
  ...overrides,
});

export const paginated = <T>(
  data: T[],
  pagination: Partial<Pagination> = {},
): PaginatedResponse<T> => ({
  data,
  pagination: { page: 1, perPage: 20, hasNextPage: false, ...pagination },
});

export function makeFinding(overrides: Partial<StoredFinding> = {}): StoredFinding {
  return {
    id: 21,
    reviewId: 7,
    agentExecutionId: 11,
    agentName: "security",
    severity: "HIGH",
    category: "secrets",
    title: "Hardcoded secret",
    description: "A credential is assigned in source and may be leaked.",
    filePath: "src/config.ts",
    startLine: 12,
    endLine: 14,
    suggestion: "Load the secret from configuration.",
    createdAt: "2026-12-20T10:00:01.000Z",
    ...overrides,
  };
}

export function makeExecution(
  agentName: AgentName,
  overrides: Partial<StoredAgentExecution> = {},
): StoredAgentExecution {
  const status = overrides.status ?? "COMPLETED";
  const finished = status === "COMPLETED" || status === "FAILED";
  return {
    id: 10 + AGENT_NAMES.indexOf(agentName),
    reviewId: 7,
    agentName,
    status,
    model: null,
    promptTokens: null,
    completionTokens: null,
    errorMessage: status === "FAILED" ? "Agent crashed while parsing the diff." : null,
    startedAt: status === "PENDING" ? null : "2026-12-20T10:00:00.000Z",
    completedAt: finished ? "2026-12-20T10:00:01.500Z" : null,
    durationMs: finished ? 1500 : null,
    findings: [],
    ...overrides,
  };
}

export const makeExecutions = (status: ExecutionStatus): StoredAgentExecution[] =>
  AGENT_NAMES.map((agentName) => makeExecution(agentName, { status }));

export function makeReview(overrides: Partial<StoredReview> = {}): StoredReview {
  const status = overrides.status ?? "COMPLETED";
  const finished = status === "COMPLETED" || status === "FAILED";
  const executions = overrides.executions ?? makeExecutions(status);
  return {
    id: 7,
    pullRequestId: 3,
    repositoryFullName: "acme/web-app",
    pullRequestNumber: 42,
    headSha: "abcdef1234567890",
    status,
    summary: finished ? "4 agents completed with no findings." : null,
    findingCount: 0,
    completedAgentCount: executions.filter((execution) => execution.status === "COMPLETED").length,
    failedAgentCount: executions.filter((execution) => execution.status === "FAILED").length,
    startedAt: status === "PENDING" ? null : "2026-12-20T10:00:00.000Z",
    completedAt: finished ? "2026-12-20T10:00:03.000Z" : null,
    createdAt: "2026-12-20T10:00:00.000Z",
    executions,
    ...overrides,
  };
}

export function makeReviewSummary(overrides: Partial<StoredReview> = {}): StoredReviewSummary {
  const { executions: _executions, ...summary } = makeReview(overrides);
  return summary;
}

export const apiError = (code: ApiErrorCode, message: string): ApiErrorResponse => ({
  error: { code, message },
});

export function makeDashboardOverview(overrides: Partial<DashboardOverview> = {}): DashboardOverview {
  return {
    reviews: {
      total: 12,
      completed: 8,
      failed: 2,
      pending: 1,
      running: 1,
      ...overrides.reviews,
    },
    findings: {
      total: 20,
      critical: 2,
      high: 4,
      medium: 6,
      low: 5,
      info: 3,
      ...overrides.findings,
    },
    repositories: overrides.repositories ?? 3,
    pullRequests: overrides.pullRequests ?? 7,
    agents: overrides.agents ?? [
      { agentName: "bug", completed: 8, failed: 2, running: 1, pending: 1 },
      { agentName: "security", completed: 9, failed: 1, running: 1, pending: 1 },
      { agentName: "performance", completed: 7, failed: 3, running: 1, pending: 1 },
      { agentName: "code-quality", completed: 8, failed: 2, running: 1, pending: 1 },
    ],
  };
}

export function makeEmptyDashboardOverview(): DashboardOverview {
  return makeDashboardOverview({
    reviews: { total: 0, completed: 0, failed: 0, pending: 0, running: 0 },
    findings: { total: 0, critical: 0, high: 0, medium: 0, low: 0, info: 0 },
    repositories: 0,
    pullRequests: 0,
    agents: [
      { agentName: "bug", completed: 0, failed: 0, running: 0, pending: 0 },
      { agentName: "security", completed: 0, failed: 0, running: 0, pending: 0 },
      { agentName: "performance", completed: 0, failed: 0, running: 0, pending: 0 },
      { agentName: "code-quality", completed: 0, failed: 0, running: 0, pending: 0 },
    ],
  });
}

export function makeDashboardRecentReview(
  overrides: Partial<DashboardRecentReview> = {},
): DashboardRecentReview {
  return {
    id: 7,
    status: "COMPLETED",
    repositoryOwner: "acme",
    repositoryName: "web-app",
    pullRequestNumber: 42,
    pullRequestTitle: "Add checkout validation",
    headSha: "abcdef1234567890",
    createdAt: "2026-12-20T10:00:00.000Z",
    startedAt: "2026-12-20T10:00:00.000Z",
    completedAt: "2026-12-20T10:00:03.000Z",
    totalFindings: 3,
    criticalFindings: 1,
    highFindings: 1,
    completedAgents: 4,
    failedAgents: 0,
    ...overrides,
  };
}
