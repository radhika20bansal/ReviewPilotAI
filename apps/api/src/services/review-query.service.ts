import type {
  AgentName,
  PaginatedResponse,
  StoredAgentExecution,
  StoredFinding,
  StoredReview,
  StoredReviewSummary,
} from "@reviewpilot/shared";
import { agentNameSchema } from "../agents/agent.schema.js";
import { NotFoundError } from "../errors/not-found.error.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { PullRequestParams } from "../schemas/github.schema.js";
import type { ReviewHistoryQuery } from "../schemas/review.schema.js";
import { prisma } from "./database.service.js";

const reviewDetailInclude = {
  pullRequest: { include: { repository: true } },
  agentExecutions: {
    include: { findings: { orderBy: { id: "asc" as const } } },
    orderBy: { id: "asc" as const },
  },
} satisfies Prisma.ReviewInclude;

const reviewSummaryInclude = {
  pullRequest: { include: { repository: true } },
  agentExecutions: { include: { findings: { select: { id: true } } } },
} satisfies Prisma.ReviewInclude;

type ReviewDetailRecord = Prisma.ReviewGetPayload<{ include: typeof reviewDetailInclude }>;
type ReviewSummaryRecord = Prisma.ReviewGetPayload<{ include: typeof reviewSummaryInclude }>;

const toIso = (value: Date | null): string | null => value?.toISOString() ?? null;

const durationMs = (startedAt: Date | null, completedAt: Date | null): number | null =>
  startedAt && completedAt ? Math.max(0, completedAt.getTime() - startedAt.getTime()) : null;

const toAgentName = (value: string): AgentName => agentNameSchema.parse(value);

const toStoredFinding = (
  finding: ReviewDetailRecord["agentExecutions"][number]["findings"][number],
  reviewId: number,
  agentName: AgentName,
): StoredFinding => ({
  id: finding.id,
  reviewId,
  agentExecutionId: finding.agentExecutionId,
  agentName,
  severity: finding.severity,
  category: finding.category,
  title: finding.title,
  description: finding.description,
  filePath: finding.filePath,
  startLine: finding.startLine,
  endLine: finding.endLine,
  suggestion: finding.suggestion,
  createdAt: finding.createdAt.toISOString(),
});

const toStoredExecution = (
  execution: ReviewDetailRecord["agentExecutions"][number],
): StoredAgentExecution => {
  const agentName = toAgentName(execution.agentName);

  return {
    id: execution.id,
    reviewId: execution.reviewId,
    agentName,
    status: execution.status,
    model: execution.model,
    promptTokens: execution.promptTokens,
    completionTokens: execution.completionTokens,
    errorMessage: execution.errorMessage,
    startedAt: toIso(execution.startedAt),
    completedAt: toIso(execution.completedAt),
    durationMs: durationMs(execution.startedAt, execution.completedAt),
    findings: execution.findings.map((finding) => toStoredFinding(finding, execution.reviewId, agentName)),
  };
};

const countExecutionsByStatus = (
  executions: { status: ReviewSummaryRecord["status"] }[],
  status: ReviewSummaryRecord["status"],
): number => executions.filter((execution) => execution.status === status).length;

export const toStoredReviewSummary = (review: ReviewSummaryRecord): StoredReviewSummary => ({
  id: review.id,
  pullRequestId: review.pullRequestId,
  repositoryFullName: review.pullRequest.repository.fullName,
  pullRequestNumber: review.pullRequest.number,
  headSha: review.headSha,
  status: review.status,
  summary: review.summary,
  findingCount: review.agentExecutions.reduce((total, execution) => total + execution.findings.length, 0),
  completedAgentCount: countExecutionsByStatus(review.agentExecutions, "COMPLETED"),
  failedAgentCount: countExecutionsByStatus(review.agentExecutions, "FAILED"),
  startedAt: toIso(review.startedAt),
  completedAt: toIso(review.completedAt),
  createdAt: review.createdAt.toISOString(),
});

export const toStoredReview = (review: ReviewDetailRecord): StoredReview => ({
  id: review.id,
  pullRequestId: review.pullRequestId,
  repositoryFullName: review.pullRequest.repository.fullName,
  pullRequestNumber: review.pullRequest.number,
  headSha: review.headSha,
  status: review.status,
  summary: review.summary,
  findingCount: review.agentExecutions.reduce((total, execution) => total + execution.findings.length, 0),
  completedAgentCount: countExecutionsByStatus(review.agentExecutions, "COMPLETED"),
  failedAgentCount: countExecutionsByStatus(review.agentExecutions, "FAILED"),
  startedAt: toIso(review.startedAt),
  completedAt: toIso(review.completedAt),
  createdAt: review.createdAt.toISOString(),
  executions: review.agentExecutions.map(toStoredExecution),
});

const findStoredPullRequest = (params: PullRequestParams) =>
  prisma.pullRequest.findFirst({
    where: {
      number: params.pullNumber,
      repository: { fullName: `${params.owner}/${params.repo}` },
    },
    select: { id: true },
  });

export const getReviewById = async (reviewId: number): Promise<StoredReview> => {
  const review = await prisma.review.findUnique({
    where: { id: reviewId },
    include: reviewDetailInclude,
  });

  if (!review) {
    throw new NotFoundError("Review not found.");
  }

  return toStoredReview(review);
};

export const listReviewFindings = async (reviewId: number): Promise<StoredFinding[]> => {
  const review = await getReviewById(reviewId);
  return review.executions.flatMap((execution) => execution.findings);
};

export const listPullRequestReviews = async (
  params: PullRequestParams,
  { page, perPage }: ReviewHistoryQuery,
): Promise<PaginatedResponse<StoredReviewSummary>> => {
  const pullRequest = await findStoredPullRequest(params);

  if (!pullRequest) {
    throw new NotFoundError("Pull request not found.");
  }

  const reviews = await prisma.review.findMany({
    where: { pullRequestId: pullRequest.id },
    include: reviewSummaryInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * perPage,
    take: perPage + 1,
  });

  return {
    data: reviews.slice(0, perPage).map(toStoredReviewSummary),
    pagination: { page, perPage, hasNextPage: reviews.length > perPage },
  };
};
