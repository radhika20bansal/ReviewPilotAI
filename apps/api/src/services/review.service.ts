import type {
  AgentFinding,
  AgentInput,
  AgentName,
  FindingSeverity,
  GitHubPullRequestDetails,
  GitHubPullRequestFile,
  GitHubRepository,
  ReviewAgentExecution,
  ReviewFindingSummary,
  ReviewOrchestrationResult,
} from "@reviewpilot/shared";
import type { Agent } from "../agents/agent.js";
import { specialisedAgents } from "../agents/agent.registry.js";
import { agentResultSchema } from "../agents/agent.schema.js";
import type { PullRequestParams, RepoParams } from "../schemas/github.schema.js";
import { StalePullRequestError } from "../errors/stale-pull-request.error.js";
import {
  getPullRequest,
  getRepository,
  listPullRequestFiles,
} from "./github.service.js";
import { resolveReviewStatus } from "./review-status.js";

export { resolveReviewStatus };

const FINDING_SEVERITIES: readonly FindingSeverity[] = ["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"];

// Deterministic local agents never call an LLM, so usage fields stay unset for persistence.
const NO_LLM_USAGE = { model: null, promptTokens: null, completionTokens: null } as const;

export type ReviewOrchestrationDeps = {
  getRepository: (params: RepoParams) => Promise<GitHubRepository>;
  getPullRequest: (params: PullRequestParams) => Promise<GitHubPullRequestDetails>;
  listPullRequestFiles: (params: PullRequestParams) => Promise<GitHubPullRequestFile[]>;
  agents: readonly Agent[];
};

export const defaultReviewOrchestrationDeps = (): ReviewOrchestrationDeps => ({
  getRepository,
  getPullRequest,
  listPullRequestFiles,
  agents: specialisedAgents,
});

export type PullRequestReviewContext = {
  repository: GitHubRepository;
  pullRequest: GitHubPullRequestDetails;
  files: GitHubPullRequestFile[];
  input: AgentInput;
};

export const loadPullRequestReviewContext = async (
  params: PullRequestParams,
  deps: ReviewOrchestrationDeps = defaultReviewOrchestrationDeps(),
): Promise<PullRequestReviewContext> => {
  const [repository, pullRequest] = await Promise.all([
    deps.getRepository(params),
    deps.getPullRequest(params),
  ]);
  const files = await deps.listPullRequestFiles(params);
  const latestPullRequest = await deps.getPullRequest(params);

  // File patches are always for the current GitHub head, so a mid-fetch push would
  // otherwise store findings against a stale headSha.
  if (
    latestPullRequest.headSha !== pullRequest.headSha ||
    latestPullRequest.baseSha !== pullRequest.baseSha
  ) {
    throw new StalePullRequestError();
  }

  return {
    repository,
    pullRequest: latestPullRequest,
    files,
    input: buildAgentInput(repository, latestPullRequest, files),
  };
};

export const buildAgentInput = (
  repository: GitHubRepository,
  pullRequest: GitHubPullRequestDetails,
  files: GitHubPullRequestFile[],
): AgentInput => ({
  repository: {
    fullName: repository.fullName,
    owner: repository.owner,
    name: repository.name,
    defaultBranch: repository.defaultBranch,
    language: repository.language,
  },
  pullRequest: {
    number: pullRequest.number,
    title: pullRequest.title,
    body: pullRequest.body,
    baseRef: pullRequest.baseRef,
    headRef: pullRequest.headRef,
    baseSha: pullRequest.baseSha,
    headSha: pullRequest.headSha,
  },
  files: files.map((file) => ({
    filename: file.filename,
    previousFilename: file.previousFilename,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    patch: file.patch,
  })),
});

const findingKey = (finding: AgentFinding): string =>
  JSON.stringify([
    finding.severity,
    finding.category,
    finding.title,
    finding.description,
    finding.filePath,
    finding.startLine,
    finding.endLine,
    finding.suggestion,
  ]);

// Drops exact duplicates from the same agent. Distinct findings, including the same
// issue reported by different agents, are left intact.
export const dedupeFindings = (findings: AgentFinding[]): AgentFinding[] => {
  const seen = new Set<string>();
  const unique: AgentFinding[] = [];

  for (const finding of findings) {
    const key = findingKey(finding);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(finding);
  }

  return unique;
};

const errorMessage = (error: unknown): string => {
  if (error instanceof Error && error.message.trim() !== "") return error.message;
  if (typeof error === "string" && error.trim() !== "") return error;
  return "Agent execution failed.";
};

const emptySeverityCounts = (): Record<FindingSeverity, number> => ({
  INFO: 0,
  LOW: 0,
  MEDIUM: 0,
  HIGH: 0,
  CRITICAL: 0,
});

const emptyAgentCounts = (executions: ReviewAgentExecution[]): Record<AgentName, number> => {
  const counts = {
    bug: 0,
    security: 0,
    performance: 0,
    "code-quality": 0,
  } satisfies Record<AgentName, number>;

  for (const execution of executions) {
    counts[execution.agentName] = execution.findings.length;
  }

  return counts;
};

export const buildReviewSummary = (executions: ReviewAgentExecution[]): {
  summary: string;
  findingSummary: ReviewFindingSummary;
} => {
  const bySeverity = emptySeverityCounts();
  const failedAgents = executions.filter((execution) => execution.status === "FAILED").map((execution) => execution.agentName);

  for (const execution of executions) {
    for (const finding of execution.findings) {
      bySeverity[finding.severity] += 1;
    }
  }

  const findingSummary: ReviewFindingSummary = {
    totalFindings: executions.reduce((total, execution) => total + execution.findings.length, 0),
    bySeverity,
    byAgent: emptyAgentCounts(executions),
    failedAgents,
  };

  const completedCount = executions.length - failedAgents.length;
  const severityParts = FINDING_SEVERITIES
    .filter((severity) => bySeverity[severity] > 0)
    .map((severity) => `${bySeverity[severity]} ${severity.toLowerCase()}`);

  const findingsText =
    findingSummary.totalFindings === 0
      ? "no findings"
      : `${findingSummary.totalFindings} finding${findingSummary.totalFindings === 1 ? "" : "s"} (${severityParts.join(", ")})`;

  const summary =
    failedAgents.length === 0
      ? `${completedCount} agent${completedCount === 1 ? "" : "s"} completed with ${findingsText}.`
      : `${completedCount} of ${executions.length} agents completed; ${failedAgents.join(", ")} failed. Review collected ${findingsText}.`;

  return { summary, findingSummary };
};

const failedExecution = (
  agentName: AgentName,
  startedAt: Date,
  error: unknown,
): ReviewAgentExecution => {
  const completedAt = new Date();

  return {
    agentName,
    status: "FAILED",
    findings: [],
    errorMessage: errorMessage(error),
    ...NO_LLM_USAGE,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    durationMs: completedAt.getTime() - startedAt.getTime(),
  };
};

const runSingleAgent = async (agent: Agent, input: AgentInput): Promise<ReviewAgentExecution> => {
  const startedAt = new Date();

  try {
    const parsed = agentResultSchema.safeParse(await agent.run(input));
    if (!parsed.success) {
      throw new Error(`Agent ${agent.name} returned an invalid result.`);
    }

    const result = parsed.data;
    if (result.agentName !== agent.name) {
      throw new Error(`Agent ${agent.name} returned a result for ${result.agentName}.`);
    }

    return {
      agentName: agent.name,
      status: "COMPLETED",
      findings: dedupeFindings(result.findings),
      errorMessage: null,
      ...NO_LLM_USAGE,
      startedAt: result.metadata.startedAt,
      completedAt: result.metadata.completedAt,
      durationMs: result.metadata.durationMs,
    };
  } catch (error) {
    return failedExecution(agent.name, startedAt, error);
  }
};

export const executeReviewAgents = async (
  input: AgentInput,
  agents: readonly Agent[] = specialisedAgents,
): Promise<ReviewAgentExecution[]> => {
  const startedAt = agents.map(() => new Date());
  const settled = await Promise.allSettled(agents.map((agent) => runSingleAgent(agent, input)));

  return settled.map((outcome, index) => {
    const agent = agents[index];
    const agentStartedAt = startedAt[index];
    if (!agent || !agentStartedAt) {
      throw new Error("Agent execution result is missing a matching agent.");
    }

    // runSingleAgent already records failures; allSettled keeps a thrown agent from aborting the rest.
    if (outcome.status === "fulfilled") return outcome.value;
    return failedExecution(agent.name, agentStartedAt, outcome.reason);
  });
};

export const runPullRequestReview = async (
  params: PullRequestParams,
  deps: ReviewOrchestrationDeps = defaultReviewOrchestrationDeps(),
): Promise<ReviewOrchestrationResult> => {
  const startedAt = new Date();
  const { repository, pullRequest, input } = await loadPullRequestReviewContext(params, deps);

  const executions = await executeReviewAgents(input, deps.agents);
  const { summary, findingSummary } = buildReviewSummary(executions);
  const completedAt = new Date();

  return {
    repository,
    pullRequest,
    status: resolveReviewStatus(executions),
    summary,
    findingSummary,
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    durationMs: completedAt.getTime() - startedAt.getTime(),
    executions,
  };
};
