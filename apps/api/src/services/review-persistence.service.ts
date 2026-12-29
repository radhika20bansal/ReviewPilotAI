import type { ReviewAgentExecution } from "@reviewpilot/shared";
import { SPECIALISED_AGENT_NAMES } from "../agents/agent.registry.js";
import type { AgentExecution, Finding, Review } from "../generated/prisma/client.js";
import { ConflictError } from "../errors/conflict.error.js";
import { prisma, type DbClient } from "./database.service.js";
import { resolveReviewStatus } from "./review-status.js";

const TRANSACTION_OPTIONS = { timeout: 15_000 };

const NO_LLM_USAGE = { model: null, promptTokens: null, completionTokens: null } as const;

export type PersistedReview = Review & {
  agentExecutions: (AgentExecution & { findings: Finding[] })[];
};

export type StartReviewInput = {
  pullRequestId: number;
  headSha: string;
  startedAt?: Date;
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

const isTerminalStatus = (status: AgentExecution["status"]): boolean =>
  status === "COMPLETED" || status === "FAILED";

const meaningfulErrorMessage = (message: string | null): string =>
  message && message.trim() !== "" ? message : "Agent execution failed.";

export const startReview = (input: StartReviewInput): Promise<PersistedReview> => {
  const startedAt = input.startedAt ?? new Date();

  return prisma.$transaction(async (tx) => {
    // Serializes concurrent review starts for the same pull request without a schema change.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${input.pullRequestId})`;

    const inFlight = await tx.review.findFirst({
      where: {
        pullRequestId: input.pullRequestId,
        headSha: input.headSha,
        status: { in: ["PENDING", "RUNNING"] },
      },
      select: { id: true },
    });

    if (inFlight) {
      throw new ConflictError("A review is already running for this pull request.");
    }

    return tx.review.create({
      data: {
        pullRequestId: input.pullRequestId,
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
  });

  if (!record) {
    throw new Error(`Agent execution ${execution.agentName} was not created for review ${reviewId}.`);
  }

  // A second write for the same review/agent must not insert another execution or duplicate findings.
  if (isTerminalStatus(record.status)) return;

  const updated = await tx.agentExecution.updateMany({
    where: { id: record.id, status: { in: ["PENDING", "RUNNING"] } },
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

  await tx.finding.createMany({
    data: execution.findings.map((finding) => ({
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

  return prisma.$transaction(
    (tx) =>
      tx.review.update({
        where: { id: reviewId },
        data: {
          status: input.status,
          summary: input.summary,
          completedAt,
        },
        include: persistedReviewInclude,
      }),
    TRANSACTION_OPTIONS,
  );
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
    await tx.agentExecution.updateMany({
      where: { reviewId, status: { in: ["PENDING", "RUNNING"] } },
      data: {
        status: "FAILED",
        errorMessage: summary,
        completedAt,
        ...NO_LLM_USAGE,
      },
    });

    await tx.review.update({
      where: { id: reviewId },
      data: {
        status: "FAILED",
        summary,
        completedAt,
      },
    });
  }, TRANSACTION_OPTIONS);
};
