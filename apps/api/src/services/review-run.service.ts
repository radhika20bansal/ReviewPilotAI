import type { PullRequestParams } from "../schemas/github.schema.js";
import { currentAccountId } from "./github-request-context.js";
import { savePullRequests } from "./persistence.service.js";
import {
  failReview,
  finishReviewFromExecutions,
  persistAgentExecution,
  startReview,
  type PersistedReview,
} from "./review-persistence.service.js";
import {
  buildReviewSummary,
  defaultReviewOrchestrationDeps,
  executeReviewAgents,
  loadPullRequestReviewContext,
  type ReviewOrchestrationDeps,
} from "./review.service.js";

const PERSISTENCE_FAILURE_SUMMARY = "Review failed before completion.";

// Coordinates GitHub/agent orchestration with persistence without mixing Prisma into agent execution.
export const runPersistedPullRequestReview = async (
  params: PullRequestParams,
  deps: ReviewOrchestrationDeps = defaultReviewOrchestrationDeps(),
): Promise<PersistedReview> => {
  const startedAt = new Date();
  const context = await loadPullRequestReviewContext(params, deps);
  const saved = await savePullRequests(context.repository, [context.pullRequest]);
  const pullRequestId = saved[0]?.id;

  if (pullRequestId === undefined) {
    throw new Error("Failed to persist pull request");
  }

  const review = await startReview({
    pullRequestId,
    headSha: context.pullRequest.headSha,
    startedAt,
    requestedByAccountId: currentAccountId(),
  });

  try {
    const executions = await executeReviewAgents(context.input, deps.agents);

    for (const execution of executions) {
      await persistAgentExecution(review.id, execution);
    }

    const { summary } = buildReviewSummary(executions);
    return await finishReviewFromExecutions(review.id, executions, summary);
  } catch (error) {
    try {
      await failReview(review.id, PERSISTENCE_FAILURE_SUMMARY);
    } catch (persistError) {
      console.error(persistError);
    }
    throw error;
  }
};
