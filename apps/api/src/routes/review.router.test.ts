import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type {
  ApiErrorResponse,
  ApiResponse,
  GitHubPullRequestDetails,
  GitHubRepository,
  GitHubUser,
  PaginatedResponse,
  StoredFinding,
  StoredReview,
  StoredReviewSummary,
} from "@reviewpilot/shared";
import { createApp } from "../app.js";
import { prisma } from "../services/database.service.js";
import { createTestAuth, type TestAuth } from "../test/auth-session.js";
import { savePullRequests } from "../services/persistence.service.js";
import {
  finishReviewFromExecutions,
  persistAgentExecution,
  startReview,
} from "../services/review-persistence.service.js";
import type { ReviewAgentExecution } from "@reviewpilot/shared";

const uniqueGithubId = (): number => 8_100_000_000 + Math.floor(Math.random() * 1_000_000_000);
const createdGithubIds: number[] = [];

let server: Server;
let baseUrl: string;
let auth: TestAuth;

const json = async <T>(path: string, init?: RequestInit): Promise<{ status: number; body: T }> => {
  const headers = new Headers(init?.headers);
  for (const [key, value] of Object.entries(auth.headers)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  return { status: response.status, body: (await response.json()) as T };
};

const makeUser = (id: number): GitHubUser => ({
  id,
  login: `review-api-${id}`,
  type: "User",
  avatarUrl: "https://example.com/avatar.png",
  htmlUrl: `https://github.com/review-api-${id}`,
});

const execution = (agentName: ReviewAgentExecution["agentName"]): ReviewAgentExecution => ({
  agentName,
  status: "COMPLETED",
  findings:
    agentName === "security"
      ? [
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
        ]
      : [],
  errorMessage: null,
  model: null,
  promptTokens: null,
  completionTokens: null,
  startedAt: "2026-01-03T00:00:01.000Z",
  completedAt: "2026-01-03T00:00:02.000Z",
  durationMs: 1000,
});

before(async () => {
  server = createServer(createApp());
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
  auth = await createTestAuth();
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  if (createdGithubIds.length > 0) {
    await prisma.user.deleteMany({
      where: { githubId: { in: createdGithubIds.map((id) => BigInt(id)) } },
    });
  }
  await auth.cleanup();
  await prisma.$disconnect();
});

describe("review API", () => {
  it("rejects invalid review identifiers", async () => {
    const { status, body } = await json<ApiErrorResponse>("/api/reviews/abc");

    assert.equal(status, 400);
    assert.equal(body.error.code, "VALIDATION_ERROR");
  });

  it("returns 404 for a missing review", async () => {
    const { status, body } = await json<ApiErrorResponse>("/api/reviews/999999999");

    assert.equal(status, 404);
    assert.equal(body.error.code, "DATABASE_NOT_FOUND");
    assert.equal(body.error.message, "Review not found.");
    assert.equal("stack" in body.error, false);
  });

  it("returns 404 when review history is requested for an unknown pull request", async () => {
    const { status, body } = await json<ApiErrorResponse>("/api/reviews/repos/acme/missing-repo/pulls/1");

    assert.equal(status, 404);
    assert.equal(body.error.code, "DATABASE_NOT_FOUND");
    assert.equal(body.error.message, "Pull request not found.");
  });

  it("initiates validation failures for a pull request review request", async () => {
    const { status, body } = await json<ApiErrorResponse>("/api/reviews/repos/acme/widgets/pulls/0", {
      method: "POST",
    });

    assert.equal(status, 400);
    assert.equal(body.error.code, "VALIDATION_ERROR");
  });

  it("rejects invalid owner, repository and pagination parameters", async () => {
    const invalidOwner = await json<ApiErrorResponse>("/api/reviews/repos/-acme/widgets/pulls/7");
    const invalidRepo = await json<ApiErrorResponse>("/api/reviews/repos/acme/widgets!/pulls/7");
    const invalidPage = await json<ApiErrorResponse>("/api/reviews/repos/acme/widgets/pulls/7?page=0");
    const invalidFindings = await json<ApiErrorResponse>("/api/reviews/0/findings");

    assert.equal(invalidOwner.status, 400);
    assert.equal(invalidRepo.status, 400);
    assert.equal(invalidPage.status, 400);
    assert.equal(invalidFindings.status, 400);
    assert.equal(invalidOwner.body.error.code, "VALIDATION_ERROR");

    const oversizedId = await json<ApiErrorResponse>("/api/reviews/2147483648");
    const oversizedPage = await json<ApiErrorResponse>("/api/reviews/repos/acme/widgets/pulls/7?page=10001");
    const oversizedPerPage = await json<ApiErrorResponse>("/api/reviews/repos/acme/widgets/pulls/7?perPage=101");
    const oversizedPull = await json<ApiErrorResponse>("/api/reviews/repos/acme/widgets/pulls/2147483648");

    assert.equal(oversizedId.status, 400);
    assert.equal(oversizedPage.status, 400);
    assert.equal(oversizedPerPage.status, 400);
    assert.equal(oversizedPull.status, 400);
    assert.equal(oversizedId.body.error.code, "VALIDATION_ERROR");
    assert.equal("stack" in oversizedId.body.error, false);
  });

  it("rejects an oversized JSON body with a consistent validation error", async () => {
    const { status, body } = await json<ApiErrorResponse>("/api/reviews/repos/acme/widgets/pulls/7", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ padding: "x".repeat(40_000) }),
    });

    assert.equal(status, 400);
    assert.equal(body.error.code, "VALIDATION_ERROR");
    assert.equal(body.error.message, "Request body is too large.");
    assert.equal("stack" in body.error, false);
  });

  it("returns 404 for findings on a missing review", async () => {
    const { status, body } = await json<ApiErrorResponse>("/api/reviews/999999999/findings");

    assert.equal(status, 404);
    assert.equal(body.error.code, "DATABASE_NOT_FOUND");
    assert.equal(body.error.message, "Review not found.");
    assert.equal("stack" in body.error, false);
  });

  it("returns a stored review, its findings, execution metadata and history", async () => {
    const ownerId = uniqueGithubId();
    const repoId = uniqueGithubId();
    const pullId = uniqueGithubId();
    createdGithubIds.push(ownerId);

    const owner = makeUser(ownerId);
    const repository: GitHubRepository = {
      id: repoId,
      name: "widgets",
      fullName: `${owner.login}/widgets`,
      owner: owner.login,
      ownerAccount: owner,
      isPrivate: false,
      description: "API fixture",
      defaultBranch: "main",
      language: "TypeScript",
      htmlUrl: `https://github.com/${owner.login}/widgets`,
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const pullRequest: GitHubPullRequestDetails = {
      id: pullId,
      number: 7,
      title: "API review",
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
      headSha: "b".repeat(40),
      baseSha: "a".repeat(40),
      labels: [],
      commits: 1,
      additions: 1,
      deletions: 0,
      changedFiles: 1,
    };

    const [saved] = await savePullRequests(repository, [pullRequest]);
    assert.ok(saved);
    const review = await startReview({ pullRequestId: saved.id, headSha: pullRequest.headSha });
    for (const agentName of ["bug", "security", "performance", "code-quality"] as const) {
      await persistAgentExecution(review.id, execution(agentName));
    }
    await finishReviewFromExecutions(
      review.id,
      (["bug", "security", "performance", "code-quality"] as const).map(execution),
      "4 agents completed with 1 finding (1 high).",
    );

    const detail = await json<ApiResponse<StoredReview>>(`/api/reviews/${review.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.id, review.id);
    assert.equal(detail.body.data.status, "COMPLETED");
    assert.equal(detail.body.data.repositoryFullName, repository.fullName);
    assert.equal(detail.body.data.executions.length, 4);
    assert.equal(detail.body.data.executions.find((item) => item.agentName === "security")?.status, "COMPLETED");
    assert.equal(detail.body.data.executions.find((item) => item.agentName === "security")?.model, null);
    assert.equal(detail.body.data.executions.find((item) => item.agentName === "security")?.durationMs, 1000);
    assert.equal(detail.body.data.findingCount, 1);

    const findings = await json<ApiResponse<StoredFinding[]>>(`/api/reviews/${review.id}/findings`);
    assert.equal(findings.status, 200);
    assert.equal(findings.body.data.length, 1);
    assert.equal(findings.body.data[0]?.title, "Hardcoded secret");
    assert.equal(findings.body.data[0]?.agentName, "security");

    const history = await json<PaginatedResponse<StoredReviewSummary>>(
      `/api/reviews/repos/${owner.login}/${repository.name}/pulls/7`,
    );
    assert.equal(history.status, 200);
    assert.equal(history.body.data.length, 1);
    assert.equal(history.body.data[0]?.id, review.id);
    assert.equal(history.body.data[0]?.completedAgentCount, 4);
    assert.equal(history.body.data[0]?.failedAgentCount, 0);
    assert.equal(history.body.pagination.hasNextPage, false);

    const later = await startReview({ pullRequestId: saved.id, headSha: "c".repeat(40) });
    for (const agentName of ["bug", "security", "performance", "code-quality"] as const) {
      await persistAgentExecution(later.id, execution(agentName));
    }
    await finishReviewFromExecutions(
      later.id,
      (["bug", "security", "performance", "code-quality"] as const).map(execution),
      "4 agents completed with 1 finding (1 high).",
    );

    const updatedHistory = await json<PaginatedResponse<StoredReviewSummary>>(
      `/api/reviews/repos/${owner.login}/${repository.name}/pulls/7?page=1&perPage=1`,
    );
    assert.equal(updatedHistory.status, 200);
    assert.equal(updatedHistory.body.data.length, 1);
    assert.equal(updatedHistory.body.data[0]?.id, later.id);
    assert.equal(updatedHistory.body.data[0]?.headSha, "c".repeat(40));
    assert.equal(updatedHistory.body.pagination.hasNextPage, true);
  });
});
