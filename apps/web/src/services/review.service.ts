import { z } from "zod";
import type { PaginationParams, PullRequestParams } from "../types/github";
import {
  AGENT_NAMES,
  EXECUTION_STATUSES,
  FINDING_SEVERITIES,
  type StoredAgentExecution,
  type StoredFinding,
  type StoredReview,
  type StoredReviewSummary,
} from "../types/review";
import type { PaginatedResponse } from "../types/api";
import { apiGetData, apiGetPaginated, apiPostData } from "./api";
import { parseResponse } from "./api-error";

// The API answers only after every agent has finished, and each GitHub call it makes may take 15s.
export const START_REVIEW_TIMEOUT_MS = 120_000;
export const GET_REVIEW_TIMEOUT_MS = 20_000;
const CONFLICT_LOOKUP_SIZE = 10;

const idSchema = z.number().int().positive();
const countSchema = z.number().int().nonnegative();
const timestampSchema = z.iso.datetime({ offset: true });
const agentNameSchema = z.enum(AGENT_NAMES);
const statusSchema = z.enum(EXECUTION_STATUSES);

const findingSchema: z.ZodType<StoredFinding> = z.object({
  id: idSchema,
  reviewId: idSchema,
  agentExecutionId: idSchema,
  agentName: agentNameSchema,
  severity: z.enum(FINDING_SEVERITIES),
  category: z.string(),
  title: z.string(),
  description: z.string(),
  filePath: z.string().nullable(),
  startLine: z.number().int().nullable(),
  endLine: z.number().int().nullable(),
  suggestion: z.string().nullable(),
  createdAt: timestampSchema,
});

const executionSchema: z.ZodType<StoredAgentExecution> = z.object({
  id: idSchema,
  reviewId: idSchema,
  agentName: agentNameSchema,
  status: statusSchema,
  model: z.string().nullable(),
  promptTokens: countSchema.nullable(),
  completionTokens: countSchema.nullable(),
  errorMessage: z.string().nullable(),
  startedAt: timestampSchema.nullable(),
  completedAt: timestampSchema.nullable(),
  durationMs: z.number().nonnegative().nullable(),
  findings: z.array(findingSchema),
});

const reviewSummaryShape = {
  id: idSchema,
  pullRequestId: idSchema,
  repositoryFullName: z.string().regex(/^[^/]+\/[^/]+$/),
  pullRequestNumber: idSchema,
  headSha: z.string().min(1),
  status: statusSchema,
  summary: z.string().nullable(),
  findingCount: countSchema,
  completedAgentCount: countSchema,
  failedAgentCount: countSchema,
  startedAt: timestampSchema.nullable(),
  completedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
};

const reviewSummarySchema: z.ZodType<StoredReviewSummary> = z.object(reviewSummaryShape);

const reviewSchema: z.ZodType<StoredReview> = z.object({
  ...reviewSummaryShape,
  executions: z.array(executionSchema),
});

const REVIEWS_PATH = "/api/reviews";

const pullRequestReviewsPath = ({ owner, repo, pullNumber }: PullRequestParams): string =>
  `${REVIEWS_PATH}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${pullNumber}`;

export async function startReview(params: PullRequestParams): Promise<StoredReview> {
  const data = await apiPostData<unknown>(pullRequestReviewsPath(params), undefined, {
    timeout: START_REVIEW_TIMEOUT_MS,
  });
  return parseResponse(reviewSchema, data);
}

export async function getReview(reviewId: number, signal?: AbortSignal): Promise<StoredReview> {
  const data = await apiGetData<unknown>(`${REVIEWS_PATH}/${reviewId}`, {
    signal,
    timeout: GET_REVIEW_TIMEOUT_MS,
  });
  return parseResponse(reviewSchema, data);
}

export async function getReviewFindings(
  reviewId: number,
  signal?: AbortSignal,
): Promise<StoredFinding[]> {
  const data = await apiGetData<unknown>(`${REVIEWS_PATH}/${reviewId}/findings`, {
    signal,
    timeout: GET_REVIEW_TIMEOUT_MS,
  });
  return parseResponse(z.array(findingSchema), data);
}

export async function listReviewHistory(
  params: PullRequestParams,
  pagination: PaginationParams,
  signal?: AbortSignal,
): Promise<PaginatedResponse<StoredReviewSummary>> {
  const { data, pagination: meta } = await apiGetPaginated<unknown>(pullRequestReviewsPath(params), {
    params: pagination,
    signal,
    timeout: GET_REVIEW_TIMEOUT_MS,
  });
  return { data: parseResponse(z.array(reviewSummarySchema), data), pagination: meta };
}

// Conflict responses carry no review ID, so the newest reviews of the pull request are searched for it.
export async function listRecentReviews(
  params: PullRequestParams,
  signal?: AbortSignal,
): Promise<StoredReviewSummary[]> {
  const { data } = await listReviewHistory(
    params,
    { page: 1, perPage: CONFLICT_LOOKUP_SIZE },
    signal,
  );
  return data;
}
