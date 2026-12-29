import type { ReviewAgentExecution, ReviewOrchestrationResult } from "@reviewpilot/shared";

export const resolveReviewStatus = (
  executions: Pick<ReviewAgentExecution, "status">[],
): ReviewOrchestrationResult["status"] => {
  if (executions.length === 0) return "FAILED";

  const failedCount = executions.filter((execution) => execution.status === "FAILED").length;
  // Partial success still completes the review; failed agents keep their own FAILED status.
  return failedCount === executions.length ? "FAILED" : "COMPLETED";
};
