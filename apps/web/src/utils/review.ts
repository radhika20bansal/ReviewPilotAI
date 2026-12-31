import type { PullRequestParams } from "../types/github";
import {
  AGENT_NAMES,
  MAX_REVIEW_ID,
  type AgentName,
  type ExecutionStatus,
  type StoredAgentExecution,
  type StoredReview,
  type StoredReviewSummary,
} from "../types/review";
import { parsePositiveInt } from "./github";

export const AGENT_INFO: Record<AgentName, { label: string; description: string }> = {
  bug: {
    label: "Bug detection",
    description: "Looks for likely defects and incorrect logic.",
  },
  security: {
    label: "Security analysis",
    description: "Checks for exposed secrets and unsafe input handling.",
  },
  performance: {
    label: "Performance analysis",
    description: "Spots expensive loops and repeated work.",
  },
  "code-quality": {
    label: "Code quality analysis",
    description: "Flags maintainability issues and unfinished work.",
  },
};

export const STATUS_LABELS: Record<ExecutionStatus, string> = {
  PENDING: "Pending",
  RUNNING: "Running",
  COMPLETED: "Completed",
  FAILED: "Failed",
};

export const parseReviewId = (value: string | undefined): number | null =>
  parsePositiveInt(value, MAX_REVIEW_ID);

export const isReviewActive = (status: ExecutionStatus): boolean =>
  status === "PENDING" || status === "RUNNING";

export function reviewPullRequestParams({
  repositoryFullName,
  pullRequestNumber,
}: Pick<StoredReviewSummary, "repositoryFullName" | "pullRequestNumber">): PullRequestParams {
  const [owner = "", repo = ""] = repositoryFullName.split("/");
  return { owner, repo, pullNumber: pullRequestNumber };
}

export const REVIEW_POLL_INTERVAL_MS = 2_000;

// Polls quickly at first, then backs off so a long or stuck review does not flood the API.
export function reviewPollInterval(
  review: Pick<StoredReview, "status"> | undefined,
  completedFetches: number,
): number | false {
  if (!review || !isReviewActive(review.status)) {
    return false;
  }
  if (completedFetches <= 15) {
    return REVIEW_POLL_INTERVAL_MS;
  }
  return completedFetches <= 30 ? 5_000 : 15_000;
}

export function formatDuration(durationMs: number | null | undefined): string | null {
  if (durationMs === null || durationMs === undefined || durationMs < 0) {
    return null;
  }
  if (durationMs < 1_000) {
    return `${Math.round(durationMs)} ms`;
  }
  if (durationMs < 60_000) {
    return `${(durationMs / 1_000).toFixed(1)} s`;
  }
  const totalSeconds = Math.round(durationMs / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds === 0 ? `${minutes} min` : `${minutes} min ${seconds} s`;
}

export function elapsedMs(startedAt: string | null, completedAt: string | null): number | null {
  if (!startedAt || !completedAt) {
    return null;
  }
  const elapsed = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null;
}

const preciseFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "medium",
});

// Agents often finish within the same minute, so execution timestamps include seconds.
export function formatExecutionTime(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : preciseFormatter.format(date);
}

export type AgentSlot = { agentName: AgentName; execution: StoredAgentExecution | undefined };

export const agentSlots = (executions: StoredAgentExecution[]): AgentSlot[] =>
  AGENT_NAMES.map((agentName) => ({
    agentName,
    execution: executions.find((execution) => execution.agentName === agentName),
  }));

export function countExecutions(executions: StoredAgentExecution[]) {
  const count = (status: ExecutionStatus) =>
    executions.filter((execution) => execution.status === status).length;
  const completed = count("COMPLETED");
  const failed = count("FAILED");
  return { total: executions.length, completed, failed, finished: completed + failed };
}

export function describeReviewStatus(review: StoredReview): string {
  const { total, completed, failed } = countExecutions(review.executions);

  switch (review.status) {
    case "PENDING":
      return "The review is queued and waiting to start.";
    case "RUNNING":
      return "The review is in progress.";
    case "COMPLETED":
      if (failed > 0) {
        return `The review finished with errors. ${completed} of ${total} agents completed and ${failed} failed.`;
      }
      return total > 0
        ? `The review finished. All ${total} agents completed successfully.`
        : "The review finished.";
    case "FAILED":
      return total > 0 && failed === total
        ? "The review failed because none of the agents completed."
        : "The review failed before it could finish.";
  }
}

// The API checks the latest GitHub head, which can be newer than the one shown on this page.
export function findConflictingReview(
  reviews: StoredReviewSummary[],
  headSha: string,
): StoredReviewSummary | null {
  const active = reviews.filter((review) => isReviewActive(review.status));
  return (
    active.find((review) => review.headSha === headSha) ??
    active[0] ??
    // Reviews run synchronously, so the conflicting one has often finished by now.
    reviews.find((review) => review.headSha === headSha) ??
    null
  );
}
