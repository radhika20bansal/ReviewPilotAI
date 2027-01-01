import type { ReviewAgentExecution } from "@reviewpilot/shared";
import { SPECIALISED_AGENT_NAMES } from "../agents/agent.registry.js";
import { agentFindingSchema } from "../agents/agent.schema.js";
import type { AgentExecution, Finding, Review } from "../generated/prisma/client.js";
import { MAX_AGENT_ERROR_MESSAGE_CHARS, MAX_AGENT_FINDINGS } from "../config/limits.js";
import { ConflictError } from "../errors/conflict.error.js";
import { prisma, type DbClient } from "./database.service.js";
import { resolveReviewStatus } from "./review-status.js";

const TRANSACTION_OPTIONS = { timeout: 15_000 };

const NO_LLM_USAGE = { model: null, promptTokens: null, completionTokens: null } as const;

const IN_FLIGHT_STATUSES = ["PENDING", "RUNNING"] as const;

export type PersistedReview = Review & {
  agentExecutions: (AgentExecution & { findings: Finding[] })[];
};

export type StartReviewInput = {
  pullRequestId: number;
  headSha: string;
  startedAt?: Date;
  requestedByAccountId?: number;
};

export type FinishReviewInput = {
  status: "COMPLETED" | "FAILED";
  summary: string;
  completedAt?: Date;
};

const persistedReviewInclude = {
  agentExecutions: {
    include: { findings: true },
    orderBy: { id: "asc" as const },
  },
};

const isTerminalStatus = (
  status: AgentExecution["status"],
): status is "COMPLETED" | "FAILED" => status === "COMPLETED" || status === "FAILED";

const isInFlightStatus = (status: AgentExecution["status"]): boolean =>
  status === "PENDING" || status === "RUNNING";

const meaningfulErrorMessage = (message: string | null): string => {
  const value = message && message.trim() !== "" ? message.trim() : "Agent execution failed.";
  return value.length > MAX_AGENT_ERROR_MESSAGE_CHARS
    ? value.slice(0, MAX_AGENT_ERROR_MESSAGE_CHARS)
    : value;
};

const persistableFindings = (execution: ReviewAgentExecution) =>
  execution.findings.slice(0, MAX_AGENT_FINDINGS).map((finding) => {
    const parsed = agentFindingSchema.safeParse(finding);
    if (!parsed.success) {
      throw new Error(`Agent ${execution.agentName} produced an invalid finding.`);
    }
    return parsed.data;
  });

const reviewNotRunningError = (): ConflictError =>
  new ConflictError("Review is no longer running.");

export const startReview = (input: StartReviewInput): Promise<PersistedReview> => {
  const startedAt = input.startedAt ?? new Date();

  return prisma.$transaction(async (tx) => {
    // Serializes concurrent review starts for the same pull request without a schema change.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${input.pullRequestId}::bigint)`;

    const inFlight = await tx.review.findFirst({
      where: {
        pullRequestId: input.pullRequestId,
        headSha: input.headSha,
        status: { in: [...IN_FLIGHT_STATUSES] },
      },
      select: { id: true },
    });

    if (inFlight) {
      throw new ConflictError("A review is already running for this pull request.", [
        { path: "reviewId", message: String(inFlight.id) },
      ]);
    }

    return tx.review.create({
      data: {
        pullRequestId: input.pullRequestId,
        requestedByAccountId: input.requestedByAccountId,
        headSha: input.headSha,
        status: "RUNNING",
        startedAt,
        agentExecutions: {
          create: SPECIALISED_AGENT_NAMES.map((agentName) => ({
            agentName,
            status: "RUNNING",
            startedAt,
            ...NO_LLM_USAGE,
          })),
        },
      },
      include: persistedReviewInclude,
    });
  }, TRANSACTION_OPTIONS);
};

const persistAgentExecutionInTx = async (
  tx: DbClient,
  reviewId: number,
  execution: ReviewAgentExecution,
): Promise<void> => {
  const record = await tx.agentExecution.findUnique({
    where: { reviewId_agentName: { reviewId, agentName: execution.agentName } },
    include: { review: { select: { status: true } } },
  });

  if (!record) {
    throw new Error(`Agent execution ${execution.agentName} was not created for review ${reviewId}.`);
  }

  // A second write for the same review/agent must not insert another execution or duplicate findings.
  if (isTerminalStatus(record.status)) return;

  if (!isInFlightStatus(record.review.status)) {
    throw reviewNotRunningError();
  }

  const updated = await tx.agentExecution.updateMany({
    where: { id: record.id, status: { in: [...IN_FLIGHT_STATUSES] } },
    data: {
      status: execution.status,
      errorMessage: execution.status === "FAILED" ? meaningfulErrorMessage(execution.errorMessage) : null,
      startedAt: new Date(execution.startedAt),
      completedAt: new Date(execution.completedAt),
      ...NO_LLM_USAGE,
    },
  });

  if (updated.count === 0) return;

  if (execution.status !== "COMPLETED" || execution.findings.length === 0) return;

  const findings = persistableFindings(execution);
  if (findings.length === 0) return;

  await tx.finding.createMany({
    data: findings.map((finding) => ({
      agentExecutionId: record.id,
      severity: finding.severity,
      category: finding.category,
      title: finding.title,
      description: finding.description,
      filePath: finding.filePath,
      startLine: finding.startLine,
      endLine: finding.endLine,
      suggestion: finding.suggestion,
    })),
  });
};

export const persistAgentExecution = (
  reviewId: number,
  execution: ReviewAgentExecution,
): Promise<void> =>
  prisma.$transaction((tx) => persistAgentExecutionInTx(tx, reviewId, execution), TRANSACTION_OPTIONS);

export const finishReview = (
  reviewId: number,
  input: FinishReviewInput,
): Promise<PersistedReview> => {
  const completedAt = input.completedAt ?? new Date();

  return prisma.$transaction(async (tx) => {
    const review = await tx.review.findUnique({
      where: { id: reviewId },
      include: { agentExecutions: { select: { status: true } } },
    });

    if (!review) {
      await tx.review.findUniqueOrThrow({ where: { id: reviewId } });
      throw reviewNotRunningError();
    }

    if (!isInFlightStatus(review.status)) {
      throw reviewNotRunningError();
    }

    if (review.agentExecutions.some((execution) => isInFlightStatus(execution.status))) {
      throw new ConflictError("Review cannot finish while agent executions are still running.");
    }

    const status = resolveReviewStatus(
      review.agentExecutions.flatMap((execution) =>
        isTerminalStatus(execution.status) ? [{ status: execution.status }] : [],
      ),
    );
    const updated = await tx.review.updateMany({
      where: { id: reviewId, status: { in: [...IN_FLIGHT_STATUSES] } },
      data: {
        status,
        summary: input.summary,
        completedAt,
      },
    });

    if (updated.count === 0) {
      throw reviewNotRunningError();
    }

    return tx.review.findUniqueOrThrow({
      where: { id: reviewId },
      include: persistedReviewInclude,
    });
  }, TRANSACTION_OPTIONS);
};

export const finishReviewFromExecutions = (
  reviewId: number,
  executions: ReviewAgentExecution[],
  summary: string,
  completedAt: Date = new Date(),
): Promise<PersistedReview> =>
  finishReview(reviewId, {
    status: resolveReviewStatus(executions),
    summary,
    completedAt,
  });

// Best-effort cleanup so a database failure does not leave the review stuck in RUNNING.
export const failReview = async (
  reviewId: number,
  summary = "Review failed before completion.",
): Promise<void> => {
  const completedAt = new Date();

  await prisma.$transaction(async (tx) => {
    const updated = await tx.review.updateMany({
      where: { id: reviewId, status: { in: [...IN_FLIGHT_STATUSES] } },
      data: {
        status: "FAILED",
        summary,
        completedAt,
      },
    });

    // A completed or already-failed review must keep its historical status and findings.
    if (updated.count === 0) return;

    await tx.agentExecution.updateMany({
      where: { reviewId, status: { in: [...IN_FLIGHT_STATUSES] } },
      data: {
        status: "FAILED",
        errorMessage: summary,
        completedAt,
        ...NO_LLM_USAGE,
      },
    });
  }, TRANSACTION_OPTIONS);
};
