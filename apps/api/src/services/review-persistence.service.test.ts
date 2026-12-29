import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type {
  GitHubPullRequestDetails,
  GitHubRepository,
  GitHubUser,
  ReviewAgentExecution,
} from "@reviewpilot/shared";
import { SPECIALISED_AGENT_NAMES } from "../agents/agent.registry.js";
import { prisma } from "./database.service.js";
import { savePullRequests } from "./persistence.service.js";
import {
  finishReviewFromExecutions,
  persistAgentExecution,
  startReview,
} from "./review-persistence.service.js";
import { runPersistedPullRequestReview } from "./review-run.service.js";
import type { ReviewOrchestrationDeps } from "./review.service.js";

const uniqueGithubId = (): number => 8_000_000_000 + Math.floor(Math.random() * 1_000_000_000);

const createdGithubIds: number[] = [];

const makeUser = (id: number): GitHubUser => ({
  id,
  login: `review-persist-${id}`,
  type: "User",
  avatarUrl: "https://example.com/avatar.png",
  htmlUrl: `https://github.com/review-persist-${id}`,
});

const makeRepository = (id: number, owner: GitHubUser): GitHubRepository => ({
  id,
  name: "widgets",
  fullName: `${owner.login}/widgets`,
  owner: owner.login,
  ownerAccount: owner,
  isPrivate: false,
  description: "Persistence fixture",
  defaultBranch: "main",
  language: "TypeScript",
  htmlUrl: `https://github.com/${owner.login}/widgets`,
  updatedAt: "2026-01-01T00:00:00.000Z",
});

const makePullRequest = (
  id: number,
  author: GitHubUser,
  headSha: string,
): GitHubPullRequestDetails => ({
  id,
  number: 7,
  title: "Persist review",
  state: "open",
  draft: false,
  author,
  headRef: "feature",
  baseRef: "main",
  htmlUrl: `https://github.com/${author.login}/widgets/pull/7`,
  createdAt: "2026-01-02T00:00:00.000Z",
  updatedAt: "2026-01-03T00:00:00.000Z",
  body: "Persistence test",
  merged: false,
  mergeable: true,
  headSha,
  baseSha: "a".repeat(40),
  labels: [],
  commits: 1,
  additions: 1,
  deletions: 0,
  changedFiles: 1,
});

const execution = (
  agentName: ReviewAgentExecution["agentName"],
  overrides: Partial<ReviewAgentExecution> = {},
): ReviewAgentExecution => ({
  agentName,
  status: "COMPLETED",
  findings: [],
  errorMessage: null,
  model: "should-not-be-saved",
  promptTokens: 12,
  completionTokens: 8,
  startedAt: "2026-01-03T00:00:01.000Z",
  completedAt: "2026-01-03T00:00:02.000Z",
  durationMs: 1000,
  ...overrides,
});

const seedPullRequest = async (headSha = "b".repeat(40)) => {
  const ownerId = uniqueGithubId();
  const repoId = uniqueGithubId();
  const pullId = uniqueGithubId();
  createdGithubIds.push(ownerId, repoId, pullId);

  const owner = makeUser(ownerId);
  const repository = makeRepository(repoId, owner);
  const pullRequest = makePullRequest(pullId, owner, headSha);
  const [saved] = await savePullRequests(repository, [pullRequest]);
  assert.ok(saved);

  return { owner, repository, pullRequest, saved };
};

after(async () => {
  if (createdGithubIds.length > 0) {
    await prisma.user.deleteMany({
      where: { githubId: { in: createdGithubIds.map((id) => BigInt(id)) } },
    });
  }
  await prisma.$disconnect();
});

describe("review persistence", () => {
  it("creates a running review and one execution per specialised agent", async () => {
    const { saved, pullRequest } = await seedPullRequest();
    const review = await startReview({
      pullRequestId: saved.id,
      headSha: pullRequest.headSha,
    });

    assert.equal(review.status, "RUNNING");
    assert.equal(review.headSha, pullRequest.headSha);
    assert.equal(review.pullRequestId, saved.id);
    assert.ok(review.startedAt);
    assert.deepEqual(
      review.agentExecutions.map((item) => item.agentName),
      [...SPECIALISED_AGENT_NAMES],
    );
    for (const item of review.agentExecutions) {
      assert.equal(item.status, "RUNNING");
      assert.equal(item.model, null);
      assert.equal(item.promptTokens, null);
      assert.equal(item.completionTokens, null);
    }
  });

  it("persists a completed agent, its findings, and null LLM usage", async () => {
    const { saved, pullRequest } = await seedPullRequest();
    const review = await startReview({ pullRequestId: saved.id, headSha: pullRequest.headSha });

    await persistAgentExecution(
      review.id,
      execution("security", {
        findings: [
          {
            severity: "HIGH",
            category: "secrets",
            title: "Hardcoded secret",
            description: "A secret was added in src/app.ts.",
            filePath: "src/app.ts",
            startLine: 4,
            endLine: 4,
            suggestion: "Move the secret to configuration.",
          },
        ],
      }),
    );

    const stored = await prisma.agentExecution.findUniqueOrThrow({
      where: { reviewId_agentName: { reviewId: review.id, agentName: "security" } },
      include: { findings: true },
    });

    assert.equal(stored.status, "COMPLETED");
    assert.equal(stored.model, null);
    assert.equal(stored.promptTokens, null);
    assert.equal(stored.completionTokens, null);
    assert.equal(stored.findings.length, 1);
    assert.equal(stored.findings[0]?.severity, "HIGH");
    assert.equal(stored.findings[0]?.category, "secrets");
    assert.equal(stored.findings[0]?.title, "Hardcoded secret");
    assert.equal(stored.findings[0]?.filePath, "src/app.ts");
    assert.equal(stored.findings[0]?.startLine, 4);
    assert.equal(stored.findings[0]?.endLine, 4);
    assert.equal(stored.findings[0]?.suggestion, "Move the secret to configuration.");
  });

  it("records a failed agent without discarding another agent's findings", async () => {
    const { saved, pullRequest } = await seedPullRequest();
    const review = await startReview({ pullRequestId: saved.id, headSha: pullRequest.headSha });

    await persistAgentExecution(
      review.id,
      execution("bug", {
        findings: [
          {
            severity: "MEDIUM",
            category: "null-safety",
            title: "Potential null dereference",
            description: "A nullable value is used immediately.",
            filePath: "src/app.ts",
            startLine: 2,
            endLine: 2,
            suggestion: "Check the value before use.",
          },
        ],
      }),
    );
    await persistAgentExecution(
      review.id,
      execution("security", {
        status: "FAILED",
        findings: [],
        errorMessage: "security scanner crashed",
      }),
    );

    const bug = await prisma.agentExecution.findUniqueOrThrow({
      where: { reviewId_agentName: { reviewId: review.id, agentName: "bug" } },
      include: { findings: true },
    });
    const security = await prisma.agentExecution.findUniqueOrThrow({
      where: { reviewId_agentName: { reviewId: review.id, agentName: "security" } },
      include: { findings: true },
    });

    assert.equal(bug.status, "COMPLETED");
    assert.equal(bug.findings.length, 1);
    assert.equal(security.status, "FAILED");
    assert.equal(security.errorMessage, "security scanner crashed");
    assert.equal(security.findings.length, 0);
  });

  it("does not create a second execution or duplicate findings for the same review and agent", async () => {
    const { saved, pullRequest } = await seedPullRequest();
    const review = await startReview({ pullRequestId: saved.id, headSha: pullRequest.headSha });
    const completed = execution("code-quality", {
      findings: [
        {
          severity: "INFO",
          category: "maintainability",
          title: "Unresolved TODO introduced",
          description: "A TODO marker was added.",
          filePath: "src/app.ts",
          startLine: 1,
          endLine: 1,
          suggestion: "Resolve the TODO.",
        },
      ],
    });

    await persistAgentExecution(review.id, completed);
    await persistAgentExecution(review.id, completed);

    const executions = await prisma.agentExecution.findMany({
      where: { reviewId: review.id, agentName: "code-quality" },
      include: { findings: true },
    });

    assert.equal(executions.length, 1);
    assert.equal(executions[0]?.findings.length, 1);

    await assert.rejects(
      () =>
        prisma.agentExecution.create({
          data: { reviewId: review.id, agentName: "code-quality", status: "RUNNING" },
        }),
      (error: unknown) => error instanceof Error && "code" in error && error.code === "P2002",
    );
  });

  it("marks the review completed on partial agent failure and failed when every agent fails", async () => {
    const first = await seedPullRequest();
    const partial = await startReview({ pullRequestId: first.saved.id, headSha: first.pullRequest.headSha });
    const partialExecutions = [
      execution("bug"),
      execution("security", { status: "FAILED", errorMessage: "security failed" }),
      execution("performance"),
      execution("code-quality"),
    ];
    for (const item of partialExecutions) {
      await persistAgentExecution(partial.id, item);
    }
    const partialFinished = await finishReviewFromExecutions(
      partial.id,
      partialExecutions,
      "3 of 4 agents completed; security failed. Review collected no findings.",
    );

    assert.equal(partialFinished.status, "COMPLETED");
    assert.ok(partialFinished.completedAt);
    assert.equal(
      partialFinished.agentExecutions.find((item) => item.agentName === "security")?.status,
      "FAILED",
    );

    const second = await seedPullRequest("c".repeat(40));
    const failed = await startReview({ pullRequestId: second.saved.id, headSha: second.pullRequest.headSha });
    const failedExecutions = SPECIALISED_AGENT_NAMES.map((agentName) =>
      execution(agentName, { status: "FAILED", errorMessage: `${agentName} failed` }),
    );
    for (const item of failedExecutions) {
      await persistAgentExecution(failed.id, item);
    }
    const failedFinished = await finishReviewFromExecutions(
      failed.id,
      failedExecutions,
      "0 of 4 agents completed; bug, security, performance, code-quality failed. Review collected no findings.",
    );

    assert.equal(failedFinished.status, "FAILED");
  });

  it("keeps earlier reviews when the same pull request is reviewed again", async () => {
    const firstSha = "d".repeat(40);
    const { saved, pullRequest, repository, owner } = await seedPullRequest(firstSha);
    const first = await startReview({ pullRequestId: saved.id, headSha: firstSha });
    await finishReviewFromExecutions(first.id, SPECIALISED_AGENT_NAMES.map((name) => execution(name)), "first");

    const laterSha = "e".repeat(40);
    createdGithubIds.push(owner.id, repository.id, pullRequest.id);
    const [updated] = await savePullRequests(repository, [{ ...pullRequest, headSha: laterSha }]);
    assert.ok(updated);
    const second = await startReview({ pullRequestId: updated.id, headSha: laterSha });

    const reviews = await prisma.review.findMany({
      where: { pullRequestId: saved.id },
      orderBy: { id: "asc" },
    });

    assert.equal(reviews.length, 2);
    assert.equal(reviews[0]?.id, first.id);
    assert.equal(reviews[0]?.headSha, firstSha);
    assert.equal(reviews[1]?.id, second.id);
    assert.equal(reviews[1]?.headSha, laterSha);
  });
});

describe("runPersistedPullRequestReview", () => {
  it("persists orchestration results for a pull request review", async () => {
    const ownerId = uniqueGithubId();
    const repoId = uniqueGithubId();
    const pullId = uniqueGithubId();
    createdGithubIds.push(ownerId, repoId, pullId);

    const owner = makeUser(ownerId);
    const repository = makeRepository(repoId, owner);
    const pullRequest = makePullRequest(pullId, owner, "f".repeat(40));
    const deps: ReviewOrchestrationDeps = {
      getRepository: async () => repository,
      getPullRequest: async () => pullRequest,
      listPullRequestFiles: async () => [
        {
          sha: "1".repeat(40),
          filename: "src/app.ts",
          previousFilename: null,
          status: "modified",
          additions: 1,
          deletions: 0,
          changes: 1,
          patch: ["@@ -1,0 +1,1 @@", "+// TODO: persist this"].join("\n"),
          blobUrl: "https://github.com/example/widgets/blob/head/src/app.ts",
        },
      ],
      agents: [
        {
          name: "bug",
          run: async () => {
            throw new Error("bug agent unavailable");
          },
        },
        {
          name: "security",
          run: async () => ({
            agentName: "security",
            findings: [],
            metadata: {
              model: null,
              promptTokens: null,
              completionTokens: null,
              startedAt: new Date().toISOString(),
              completedAt: new Date().toISOString(),
              durationMs: 1,
            },
          }),
        },
        {
          name: "performance",
          run: async () => ({
            agentName: "performance",
            findings: [],
            metadata: {
              model: null,
              promptTokens: null,
              completionTokens: null,
              startedAt: new Date().toISOString(),
              completedAt: new Date().toISOString(),
              durationMs: 1,
            },
          }),
        },
        {
          name: "code-quality",
          run: async () => ({
            agentName: "code-quality",
            findings: [
              {
                severity: "INFO",
                category: "maintainability",
                title: "Unresolved TODO introduced",
                description: "A TODO marker was added in src/app.ts.",
                filePath: "src/app.ts",
                startLine: 1,
                endLine: 1,
                suggestion: "Resolve the TODO.",
              },
            ],
            metadata: {
              model: null,
              promptTokens: null,
              completionTokens: null,
              startedAt: new Date().toISOString(),
              completedAt: new Date().toISOString(),
              durationMs: 1,
            },
          }),
        },
      ],
    };

    const persisted = await runPersistedPullRequestReview(
      { owner: owner.login, repo: "widgets", pullNumber: 7 },
      deps,
    );

    assert.equal(persisted.status, "COMPLETED");
    assert.equal(persisted.headSha, pullRequest.headSha);
    assert.ok(persisted.summary);
    assert.equal(persisted.agentExecutions.length, 4);
    assert.equal(persisted.agentExecutions.find((item) => item.agentName === "bug")?.status, "FAILED");
    assert.equal(
      persisted.agentExecutions.find((item) => item.agentName === "bug")?.errorMessage,
      "bug agent unavailable",
    );
    assert.equal(
      persisted.agentExecutions.find((item) => item.agentName === "code-quality")?.findings.length,
      1,
    );
  });
});
