import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type {
  AgentFinding,
  AgentName,
  AgentResult,
  GitHubPullRequestDetails,
  GitHubPullRequestFile,
  GitHubRepository,
  GitHubUser,
} from "@reviewpilot/shared";
import { specialisedAgents } from "../agents/agent.registry.js";
import { buildAgentResult, type Agent } from "../agents/agent.js";
import { ConflictError } from "../errors/conflict.error.js";
import { NotFoundError } from "../errors/not-found.error.js";
import { ReviewLimitError } from "../errors/review-limit.error.js";
import { StalePullRequestError } from "../errors/stale-pull-request.error.js";
import { prisma } from "./database.service.js";
import { savePullRequests } from "./persistence.service.js";
import {
  failReview,
  persistAgentExecution,
  startReview,
} from "./review-persistence.service.js";
import {
  getReviewById,
  listPullRequestReviews,
  listReviewFindings,
} from "./review-query.service.js";
import { runPersistedPullRequestReview } from "./review-run.service.js";
import { loadPullRequestReviewContext, type ReviewOrchestrationDeps } from "./review.service.js";

const uniqueGithubId = (): number => 8_200_000_000 + Math.floor(Math.random() * 1_000_000_000);
const createdGithubIds: number[] = [];

const finding = (agent: AgentName, title: string, startLine: number): AgentFinding => ({
  severity: agent === "security" ? "HIGH" : "LOW",
  category: agent,
  title,
  description: `${title} in src/app.ts.`,
  filePath: "src/app.ts",
  startLine,
  endLine: startLine,
  suggestion: "Fix the reported issue.",
});

const succeedingAgent = (name: AgentName, findings: AgentFinding[] = []): Agent => ({
  name,
  run: async () => buildAgentResult(name, findings, new Date()),
});

const failingAgent = (name: AgentName, message: string): Agent => ({
  name,
  run: async () => {
    throw new Error(message);
  },
});

const allSucceedingAgents = (findingsByAgent: Partial<Record<AgentName, AgentFinding[]>> = {}): Agent[] => [
  succeedingAgent("bug", findingsByAgent.bug ?? []),
  succeedingAgent("security", findingsByAgent.security ?? []),
  succeedingAgent("performance", findingsByAgent.performance ?? []),
  succeedingAgent("code-quality", findingsByAgent["code-quality"] ?? []),
];

const makeFixture = (headSha = "b".repeat(40)) => {
  const ownerId = uniqueGithubId();
  const repoId = uniqueGithubId();
  const pullId = uniqueGithubId();
  createdGithubIds.push(ownerId);

  const owner: GitHubUser = {
    id: ownerId,
    login: `review-pipeline-${ownerId}`,
    type: "User",
    avatarUrl: "https://example.com/avatar.png",
    htmlUrl: `https://github.com/review-pipeline-${ownerId}`,
  };
  const repository: GitHubRepository = {
    id: repoId,
    name: "widgets",
    fullName: `${owner.login}/widgets`,
    owner: owner.login,
    ownerAccount: owner,
    isPrivate: false,
    description: "Pipeline fixture",
    defaultBranch: "main",
    language: "TypeScript",
    htmlUrl: `https://github.com/${owner.login}/widgets`,
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const pullRequest: GitHubPullRequestDetails = {
    id: pullId,
    number: 7,
    title: "Pipeline review",
    state: "open",
    draft: false,
    author: owner,
    headRef: "feature",
    baseRef: "main",
    htmlUrl: `https://github.com/${owner.login}/widgets/pull/7`,
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-03T00:00:00.000Z",
    body: null,
    merged: false,
    mergeable: true,
    headSha,
    baseSha: "a".repeat(40),
    labels: [],
    commits: 1,
    additions: 1,
    deletions: 0,
    changedFiles: 1,
  };
  const file: GitHubPullRequestFile = {
    sha: "c".repeat(40),
    filename: "src/app.ts",
    previousFilename: null,
    status: "modified",
    additions: 1,
    deletions: 0,
    changes: 1,
    patch: ["@@ -1,0 +1,1 @@", "+const ready = true;"].join("\n"),
    blobUrl: `https://github.com/${owner.login}/widgets/blob/head/src/app.ts`,
  };

  return { owner, repository, pullRequest, file };
};

const depsFor = (
  fixture: ReturnType<typeof makeFixture>,
  agents: readonly Agent[],
  overrides: Partial<ReviewOrchestrationDeps> = {},
): ReviewOrchestrationDeps => ({
  getRepository: async () => fixture.repository,
  getPullRequest: async () => fixture.pullRequest,
  listPullRequestFiles: async () => [fixture.file],
  agents,
  ...overrides,
});

after(async () => {
  if (createdGithubIds.length > 0) {
    await prisma.user.deleteMany({
      where: { githubId: { in: createdGithubIds.map((id) => BigInt(id)) } },
    });
  }
});

describe("PR review pipeline", () => {
  it("runs all four agents successfully and persists the review", async () => {
    const fixture = makeFixture();
    const persisted = await runPersistedPullRequestReview(
      { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
      depsFor(fixture, specialisedAgents, {
        listPullRequestFiles: async () => [
          {
            ...fixture.file,
            patch: ["@@ -1,0 +1,2 @@", "+const apiKey = \"Zx81kLm29QpR\";", "+// TODO: rotate this"].join("\n"),
          },
        ],
      }),
    );

    assert.equal(persisted.status, "COMPLETED");
    assert.equal(persisted.headSha, fixture.pullRequest.headSha);
    assert.ok(persisted.startedAt);
    assert.ok(persisted.completedAt);
    assert.deepEqual(
      persisted.agentExecutions.map((execution) => execution.agentName),
      ["bug", "security", "performance", "code-quality"],
    );
    for (const execution of persisted.agentExecutions) {
      assert.equal(execution.status, "COMPLETED");
      assert.equal(execution.errorMessage, null);
    }
  });

  it("keeps successful agent results when one agent fails", async () => {
    const fixture = makeFixture();
    const persisted = await runPersistedPullRequestReview(
      { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
      depsFor(fixture, [
        succeedingAgent("bug", [finding("bug", "Bug finding", 1)]),
        failingAgent("security", "security scanner crashed"),
        succeedingAgent("performance"),
        succeedingAgent("code-quality", [finding("code-quality", "Quality finding", 1)]),
      ]),
    );

    const stored = await getReviewById(persisted.id);
    assert.equal(stored.status, "COMPLETED");
    assert.equal(stored.executions.find((execution) => execution.agentName === "security")?.status, "FAILED");
    assert.equal(
      stored.executions.find((execution) => execution.agentName === "security")?.errorMessage,
      "security scanner crashed",
    );
    assert.equal(stored.executions.find((execution) => execution.agentName === "bug")?.findings[0]?.title, "Bug finding");
    assert.equal(
      stored.executions.find((execution) => execution.agentName === "code-quality")?.findings[0]?.title,
      "Quality finding",
    );
  });

  it("marks the review failed when every agent fails", async () => {
    const fixture = makeFixture();
    const persisted = await runPersistedPullRequestReview(
      { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
      depsFor(fixture, [
        failingAgent("bug", "bug failed"),
        failingAgent("security", "security failed"),
        failingAgent("performance", "performance failed"),
        failingAgent("code-quality", "quality failed"),
      ]),
    );

    assert.equal(persisted.status, "FAILED");
    assert.equal(persisted.agentExecutions.every((execution) => execution.status === "FAILED"), true);
    assert.equal(persisted.agentExecutions.every((execution) => execution.findings.length === 0), true);
  });

  it("persists a completed review when successful agents return no findings", async () => {
    const fixture = makeFixture();
    const persisted = await runPersistedPullRequestReview(
      { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
      depsFor(fixture, allSucceedingAgents()),
    );

    const stored = await getReviewById(persisted.id);
    assert.equal(stored.status, "COMPLETED");
    assert.equal(stored.findingCount, 0);
    assert.equal(stored.summary, "4 agents completed with no findings.");
    assert.deepEqual(await listReviewFindings(persisted.id), []);
    for (const execution of stored.executions) {
      assert.equal(execution.status, "COMPLETED");
      assert.deepEqual(execution.findings, []);
    }
  });

  it("persists review records, agent metadata and findings with the correct agent association", async () => {
    const fixture = makeFixture();
    const persisted = await runPersistedPullRequestReview(
      { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
      depsFor(
        fixture,
        allSucceedingAgents({
          bug: [finding("bug", "Bug finding", 1)],
          security: [finding("security", "Security finding", 2)],
        }),
      ),
    );

    const review = await prisma.review.findUniqueOrThrow({
      where: { id: persisted.id },
      include: { pullRequest: true, agentExecutions: { include: { findings: true } } },
    });

    assert.equal(review.pullRequest.number, 7);
    assert.equal(review.headSha, fixture.pullRequest.headSha);
    assert.equal(review.status, "COMPLETED");
    assert.ok(review.summary);
    assert.ok(review.startedAt);
    assert.ok(review.completedAt);

    for (const execution of review.agentExecutions) {
      assert.equal(execution.model, null);
      assert.equal(execution.promptTokens, null);
      assert.equal(execution.completionTokens, null);
      assert.ok(execution.startedAt);
      assert.ok(execution.completedAt);
      assert.ok((execution.completedAt?.getTime() ?? 0) >= (execution.startedAt?.getTime() ?? 0));
    }

    const storedFindings = await listReviewFindings(persisted.id);
    assert.equal(storedFindings.length, 2);
    assert.deepEqual(
      storedFindings.map((item) => [item.agentName, item.title]).sort(),
      [
        ["bug", "Bug finding"],
        ["security", "Security finding"],
      ],
    );

    const bugExecution = review.agentExecutions.find((execution) => execution.agentName === "bug");
    const securityExecution = review.agentExecutions.find((execution) => execution.agentName === "security");
    assert.equal(bugExecution?.findings[0]?.agentExecutionId, bugExecution?.id);
    assert.equal(securityExecution?.findings[0]?.agentExecutionId, securityExecution?.id);
    assert.notEqual(bugExecution?.id, securityExecution?.id);
  });

  it("returns review history newest first and keeps earlier reviews after a headSha change", async () => {
    const fixture = makeFixture("d".repeat(40));
    const params = { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 };
    let currentSha = fixture.pullRequest.headSha;

    const deps = depsFor(fixture, allSucceedingAgents(), {
      getPullRequest: async () => ({ ...fixture.pullRequest, headSha: currentSha }),
    });

    const first = await runPersistedPullRequestReview(params, deps);
    currentSha = "e".repeat(40);
    const second = await runPersistedPullRequestReview(params, deps);

    const history = await listPullRequestReviews(params, { page: 1, perPage: 30 });
    assert.equal(history.data.length, 2);
    assert.equal(history.data[0]?.id, second.id);
    assert.equal(history.data[0]?.headSha, "e".repeat(40));
    assert.equal(history.data[1]?.id, first.id);
    assert.equal(history.data[1]?.headSha, "d".repeat(40));

    const paged = await listPullRequestReviews(params, { page: 1, perPage: 1 });
    assert.equal(paged.data.length, 1);
    assert.equal(paged.data[0]?.id, second.id);
    assert.equal(paged.pagination.hasNextPage, true);

    const original = await getReviewById(first.id);
    assert.equal(original.headSha, "d".repeat(40));
  });

  it("re-runs a completed review for the same SHA without changing the earlier review", async () => {
    const fixture = makeFixture("9".repeat(40));
    const params = { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 };
    const firstFindings = {
      bug: [finding("bug", "First bug finding", 1)],
      security: [finding("security", "First security finding", 2)],
    };
    const first = await runPersistedPullRequestReview(params, depsFor(fixture, allSucceedingAgents(firstFindings)));
    const firstStored = await getReviewById(first.id);
    const firstFindingRows = await listReviewFindings(first.id);

    const second = await runPersistedPullRequestReview(
      params,
      depsFor(
        fixture,
        allSucceedingAgents({
          performance: [finding("performance", "Second performance finding", 3)],
        }),
      ),
    );

    assert.notEqual(second.id, first.id);
    assert.equal(second.headSha, fixture.pullRequest.headSha);

    const unchanged = await getReviewById(first.id);
    assert.equal(unchanged.status, firstStored.status);
    assert.equal(unchanged.summary, firstStored.summary);
    assert.equal(unchanged.headSha, firstStored.headSha);
    assert.deepEqual(
      (await listReviewFindings(first.id)).map((item) => [item.id, item.agentName, item.title]),
      firstFindingRows.map((item) => [item.id, item.agentName, item.title]),
    );

    const laterFindings = await listReviewFindings(second.id);
    assert.equal(laterFindings.length, 1);
    assert.equal(laterFindings[0]?.title, "Second performance finding");
    assert.equal(laterFindings[0]?.agentName, "performance");

    const history = await listPullRequestReviews(params, { page: 1, perPage: 30 });
    assert.equal(history.data.length, 2);
    assert.equal(history.data[0]?.id, second.id);
    assert.equal(history.data[1]?.id, first.id);
  });

  it("does not create a review when the pull request cannot be loaded", async () => {
    const fixture = makeFixture();
    const missing = Object.assign(new Error("Not Found"), { name: "HttpError", status: 404 });

    await assert.rejects(
      () =>
        loadPullRequestReviewContext(
          { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
          depsFor(fixture, allSucceedingAgents(), {
            getPullRequest: async () => {
              throw missing;
            },
          }),
        ),
      (error: unknown) => error === missing,
    );

    const stored = await prisma.pullRequest.findUnique({
      where: { githubId: BigInt(fixture.pullRequest.id) },
    });
    assert.equal(stored, null);
  });

  it("surfaces missing reviews and pull requests from the query layer", async () => {
    await assert.rejects(() => getReviewById(999_999_999), NotFoundError);
    await assert.rejects(() => listReviewFindings(999_999_999), NotFoundError);
    await assert.rejects(
      () => listPullRequestReviews({ owner: "acme", repo: "missing-repo", pullNumber: 1 }, { page: 1, perPage: 30 }),
      NotFoundError,
    );
  });

  it("handles database failures without leaving a review running", async () => {
    await assert.rejects(
      () => startReview({ pullRequestId: 999_999_999, headSha: "f".repeat(40) }),
      (error: unknown) => error instanceof Error && "code" in error && error.code === "P2003",
    );

    const fixture = makeFixture();
    const persisted = await runPersistedPullRequestReview(
      { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
      depsFor(fixture, allSucceedingAgents()),
    );
    const completedSummary = persisted.summary;
    const completedFindings = await listReviewFindings(persisted.id);

    await failReview(persisted.id, "Review failed before completion.");
    const stillCompleted = await prisma.review.findUniqueOrThrow({ where: { id: persisted.id } });
    assert.equal(stillCompleted.status, "COMPLETED");
    assert.equal(stillCompleted.summary, completedSummary);
    assert.deepEqual(await listReviewFindings(persisted.id), completedFindings);

    await assert.rejects(
      () =>
        persistAgentExecution(999_999_999, {
          agentName: "bug",
          status: "COMPLETED",
          findings: [],
          errorMessage: null,
          model: null,
          promptTokens: null,
          completionTokens: null,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          durationMs: 1,
        }),
      (error: unknown) => error instanceof Error && /was not created/.test(error.message),
    );

    await prisma.review.update({
      where: { id: persisted.id },
      data: { status: "RUNNING", completedAt: null },
    });
    await prisma.agentExecution.updateMany({
      where: { reviewId: persisted.id },
      data: { status: "RUNNING", completedAt: null },
    });

    await failReview(persisted.id, "Review failed before completion.");

    const failed = await prisma.review.findUniqueOrThrow({
      where: { id: persisted.id },
      include: { agentExecutions: true },
    });
    assert.equal(failed.status, "FAILED");
    assert.equal(failed.summary, "Review failed before completion.");
    assert.ok(failed.completedAt);
    assert.equal(failed.agentExecutions.every((execution) => execution.status === "FAILED"), true);
  });

  it("rejects a review when the pull request head changes while files are loading", async () => {
    const fixture = makeFixture("1".repeat(40));
    let pullReads = 0;

    await assert.rejects(
      () =>
        runPersistedPullRequestReview(
          { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
          depsFor(fixture, allSucceedingAgents(), {
            getPullRequest: async () => {
              pullReads += 1;
              return {
                ...fixture.pullRequest,
                headSha: pullReads === 1 ? "1".repeat(40) : "2".repeat(40),
              };
            },
          }),
        ),
      StalePullRequestError,
    );

    const stored = await prisma.pullRequest.findUnique({
      where: { githubId: BigInt(fixture.pullRequest.id) },
      include: { reviews: true },
    });
    assert.equal(stored, null);
  });

  it("does not create a review when the pull request diff is too large", async () => {
    const fixture = makeFixture();

    await assert.rejects(
      () =>
        runPersistedPullRequestReview(
          { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
          depsFor(fixture, allSucceedingAgents(), {
            listPullRequestFiles: async () => [
              {
                ...fixture.file,
                patch: `@@ -1,0 +1,1 @@\n+${"b".repeat(400_001)}`,
              },
            ],
          }),
        ),
      ReviewLimitError,
    );

    const stored = await prisma.pullRequest.findUnique({
      where: { githubId: BigInt(fixture.pullRequest.id) },
      include: { reviews: true },
    });
    assert.equal(stored, null);
  });

  it("rejects a review when the pull request base SHA changes while files are loading", async () => {
    const fixture = makeFixture();
    let pullReads = 0;

    await assert.rejects(
      () =>
        runPersistedPullRequestReview(
          { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
          depsFor(fixture, allSucceedingAgents(), {
            getPullRequest: async () => {
              pullReads += 1;
              return {
                ...fixture.pullRequest,
                baseSha: pullReads === 1 ? "a".repeat(40) : "f".repeat(40),
              };
            },
          }),
        ),
      StalePullRequestError,
    );

    const stored = await prisma.pullRequest.findUnique({
      where: { githubId: BigInt(fixture.pullRequest.id) },
      include: { reviews: true },
    });
    assert.equal(stored, null);
  });

  it("stores the verified head and base SHAs used for the review snapshot", async () => {
    const fixture = makeFixture("3".repeat(40));
    const seenInputs: { headSha: string; baseSha: string }[] = [];
    const agents = allSucceedingAgents().map((agent) => ({
      name: agent.name,
      run: async (input: Parameters<Agent["run"]>[0]) => {
        seenInputs.push({
          headSha: input.pullRequest.headSha,
          baseSha: input.pullRequest.baseSha,
        });
        return agent.run(input);
      },
    }));

    const persisted = await runPersistedPullRequestReview(
      { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
      depsFor(fixture, agents),
    );

    assert.equal(persisted.headSha, "3".repeat(40));
    assert.equal(seenInputs.length, 4);
    for (const input of seenInputs) {
      assert.equal(input.headSha, "3".repeat(40));
      assert.equal(input.baseSha, fixture.pullRequest.baseSha);
    }
  });

  it("rejects a second request while a review for the same SHA is already running", async () => {
    const fixture = makeFixture();
    const [saved] = await savePullRequests(fixture.repository, [fixture.pullRequest]);
    assert.ok(saved);
    const running = await startReview({ pullRequestId: saved.id, headSha: fixture.pullRequest.headSha });

    await assert.rejects(
      () =>
        runPersistedPullRequestReview(
          { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 },
          depsFor(fixture, allSucceedingAgents()),
        ),
      (error: unknown) => error instanceof ConflictError,
    );

    const stored = await prisma.review.findMany({ where: { pullRequestId: saved.id } });
    assert.equal(stored.length, 1);
    assert.equal(stored[0]?.id, running.id);
    assert.equal(stored[0]?.status, "RUNNING");
  });

  it("rejects a concurrent review of the same pull request head", async () => {
    const fixture = makeFixture();
    const delayedAgents = allSucceedingAgents().map((agent) => ({
      name: agent.name,
      run: async (input: Parameters<Agent["run"]>[0]) => {
        await new Promise((resolve) => setTimeout(resolve, 80));
        return agent.run(input);
      },
    }));
    const params = { owner: fixture.owner.login, repo: "widgets" as const, pullNumber: 7 };
    const deps = depsFor(fixture, delayedAgents);

    const results = await Promise.allSettled([
      runPersistedPullRequestReview(params, deps),
      runPersistedPullRequestReview(params, deps),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0]?.status, "rejected");
    if (rejected[0]?.status === "rejected") {
      assert.equal(rejected[0].reason instanceof ConflictError, true);
    }

    const history = await listPullRequestReviews(params, { page: 1, perPage: 30 });
    assert.equal(history.data.length, 1);
  });

  it("returns later history pages after the first page", async () => {
    const fixture = makeFixture("a".repeat(40));
    const params = { owner: fixture.owner.login, repo: "widgets", pullNumber: 7 };
    let currentSha = fixture.pullRequest.headSha;
    const deps = depsFor(fixture, allSucceedingAgents(), {
      getPullRequest: async () => ({ ...fixture.pullRequest, headSha: currentSha }),
    });

    const first = await runPersistedPullRequestReview(params, deps);
    currentSha = "b".repeat(40);
    await runPersistedPullRequestReview(params, deps);

    const pageTwo = await listPullRequestReviews(params, { page: 2, perPage: 1 });
    assert.equal(pageTwo.data.length, 1);
    assert.equal(pageTwo.data[0]?.id, first.id);
    assert.equal(pageTwo.pagination.hasNextPage, false);
  });
});
