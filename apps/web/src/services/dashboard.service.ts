import { z } from "zod";
import { AGENT_NAMES, EXECUTION_STATUSES } from "../types/review";
import type { DashboardOverview, DashboardRecentReview } from "../types/dashboard";
import { apiGetData } from "./api";
import { parseResponse } from "./api-error";

const GET_DASHBOARD_TIMEOUT_MS = 20_000;

const idSchema = z.number().int().positive();
const countSchema = z.number().int().nonnegative();
const timestampSchema = z.iso.datetime({ offset: true });
const agentNameSchema = z.enum(AGENT_NAMES);
const statusSchema = z.enum(EXECUTION_STATUSES);

const reviewStatsSchema = z.object({
  total: countSchema,
  completed: countSchema,
  failed: countSchema,
  pending: countSchema,
  running: countSchema,
});

const findingStatsSchema = z.object({
  total: countSchema,
  critical: countSchema,
  high: countSchema,
  medium: countSchema,
  low: countSchema,
  info: countSchema,
});

const agentStatsSchema = z.object({
  agentName: agentNameSchema,
  completed: countSchema,
  failed: countSchema,
  running: countSchema,
  pending: countSchema,
});

const overviewSchema: z.ZodType<DashboardOverview> = z.object({
  reviews: reviewStatsSchema,
  findings: findingStatsSchema,
  repositories: countSchema,
  pullRequests: countSchema,
  agents: z.array(agentStatsSchema).length(4),
});

const recentReviewSchema: z.ZodType<DashboardRecentReview> = z.object({
  id: idSchema,
  status: statusSchema,
  repositoryOwner: z.string().min(1),
  repositoryName: z.string().min(1),
  pullRequestNumber: idSchema,
  pullRequestTitle: z.string(),
  headSha: z.string().min(1),
  createdAt: timestampSchema,
  startedAt: timestampSchema.nullable(),
  completedAt: timestampSchema.nullable(),
  totalFindings: countSchema,
  criticalFindings: countSchema,
  highFindings: countSchema,
  completedAgents: countSchema,
  failedAgents: countSchema,
});

const recentReviewsSchema = z.array(recentReviewSchema).max(10);

const DASHBOARD_PATH = "/api/dashboard";

export async function getDashboardOverview(signal?: AbortSignal): Promise<DashboardOverview> {
  const data = await apiGetData<unknown>(`${DASHBOARD_PATH}/overview`, {
    signal,
    timeout: GET_DASHBOARD_TIMEOUT_MS,
  });
  return parseResponse(overviewSchema, data);
}

export async function getDashboardRecentReviews(
  signal?: AbortSignal,
): Promise<DashboardRecentReview[]> {
  const data = await apiGetData<unknown>(`${DASHBOARD_PATH}/recent-reviews`, {
    signal,
    timeout: GET_DASHBOARD_TIMEOUT_MS,
  });
  return parseResponse(recentReviewsSchema, data);
}
