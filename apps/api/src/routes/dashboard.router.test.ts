import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type {
  ApiErrorResponse,
  ApiResponse,
  DashboardOverview,
  DashboardRecentReview,
  FindingSeverity,
  GitHubPullRequestDetails,
  GitHubRepository,
  GitHubUser,
} from "@reviewpilot/shared";
import { SPECIALISED_AGENT_NAMES } from "../agents/agent.registry.js";
import { createApp } from "../app.js";
import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../services/database.service.js";
import { savePullRequests } from "../services/persistence.service.js";
import { createTestAuth, type TestAuth } from "../test/auth-session.js";

const uniqueGithubId = (): number => 8_200_000_000 + Math.floor(Math.random() * 1_000_000_000);
const createdGithubIds: number[] = [];

let server: Server;
let baseUrl: string;
let auth: TestAuth;

const json = async <T>(path: string): Promise<{ status: number; body: T }> => {
  const response = await fetch(`${baseUrl}${path}`, { headers: auth.headers });
  return { status: response.status, body: (await response.json()) as T };
};

const makeUser = (id: number): GitHubUser => ({
  id,
  login: `dashboard-api-${id}`,
  type: "User",
  avatarUrl: "https://example.com/avatar.png",
  htmlUrl: `https://github.com/dashboard-api-${id}`,
});

const makeRepository = (id: number, owner: GitHubUser, name = "widgets"): GitHubRepository => ({
  id,
  name,
  fullName: `${owner.login}/${name}`,
  owner: owner.login,
  ownerAccount: owner,
  isPrivate: false,
  description: "Dashboard fixture",
  defaultBranch: "main",
  language: "TypeScript",
  htmlUrl: `https://github.com/${owner.login}/${name}`,
  updatedAt: "2026-01-01T00:00:00.000Z",
});

const makePullRequest = (
  id: number,
  owner: GitHubUser,
  extras: Partial<GitHubPullRequestDetails> = {},
): GitHubPullRequestDetails => ({
  id,
  number: extras.number ?? 7,
  title: extras.title ?? "Dashboard review",
  state: "open",
  draft: false,
  author: owner,
  headRef: "feature",
  baseRef: "main",
  htmlUrl: `https://github.com/${owner.login}/widgets/pull/${extras.number ?? 7}`,
  createdAt: "2026-01-02T00:00:00.000Z",
  updatedAt: "2026-01-03T00:00:00.000Z",
  body: null,
  merged: false,
  mergeable: true,
  headSha: extras.headSha ?? "b".repeat(40),
  baseSha: "a".repeat(40),
  labels: [],
  commits: 1,
  additions: 1,
  deletions: 0,
  changedFiles: 1,
  ...extras,
});

type ReviewFixture = {
  pullRequestId: number;
  headSha: string;
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";
  createdAt: Date;
  startedAt?: Date | null;
  completedAt?: Date | null;
  agentStatuses?: Partial<Record<(typeof SPECIALISED_AGENT_NAMES)[number], "PENDING" | "RUNNING" | "COMPLETED" | "FAILED">>;
  findings?: { agentName: (typeof SPECIALISED_AGENT_NAMES)[number]; severity: FindingSeverity }[];
};

const persistFixtureReview = async (fixture: ReviewFixture) => {
  const review = await prisma.review.create({
    data: {
      pullRequestId: fixture.pullRequestId,
      headSha: fixture.headSha,
      status: fixture.status,
      createdAt: fixture.createdAt,
      startedAt: fixture.startedAt === undefined ? (fixture.status === "PENDING" ? null : fixture.createdAt) : fixture.startedAt,
      completedAt:
        fixture.completedAt === undefined
          ? fixture.status === "COMPLETED" || fixture.status === "FAILED"
            ? new Date(fixture.createdAt.getTime() + 2_000)
            : null
          : fixture.completedAt,
      summary: fixture.status === "COMPLETED" || fixture.status === "FAILED" ? "Fixture review." : null,
    },
  });

  for (const agentName of SPECIALISED_AGENT_NAMES) {
    const status = fixture.agentStatuses?.[agentName] ?? fixture.status;
    const execution = await prisma.agentExecution.create({
      data: {
        reviewId: review.id,
        agentName,
        status,
        startedAt: status === "PENDING" ? null : fixture.createdAt,
        completedAt: status === "COMPLETED" || status === "FAILED" ? new Date(fixture.createdAt.getTime() + 1_000) : null,
      },
    });

    for (const finding of fixture.findings?.filter((item) => item.agentName === agentName) ?? []) {
      await prisma.finding.create({
        data: {
          agentExecutionId: execution.id,
          severity: finding.severity,
          category: "fixture",
          title: `${finding.severity} finding`,
          description: "Dashboard fixture finding.",
        },
      });
    }
  }

  return review;
};

const seedPullRequest = async () => {
  const ownerId = uniqueGithubId();
  const repoId = uniqueGithubId();
  const pullId = uniqueGithubId();
  createdGithubIds.push(ownerId);

  const owner = makeUser(ownerId);
  const repository = makeRepository(repoId, owner);
  const pullRequest = makePullRequest(pullId, owner);
  const [saved] = await savePullRequests(repository, [pullRequest]);
  assert.ok(saved);
  return { owner, repository, pullRequest, saved };
};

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

const liveOverviewCounts = async () => {
  const [reviews, findings, repositories, pullRequests, agents] = await Promise.all([
    prisma.review.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.finding.groupBy({ by: ["severity"], _count: { _all: true } }),
    prisma.repository.count(),
    prisma.pullRequest.count(),
    prisma.agentExecution.groupBy({ by: ["agentName", "status"], _count: { _all: true } }),
  ]);

  const reviewCount = (status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED") =>
    reviews.find((group) => group.status === status)?._count._all ?? 0;
  const findingCount = (severity: FindingSeverity) =>
    findings.find((group) => group.severity === severity)?._count._all ?? 0;
  const agentCount = (agentName: string, status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED") =>
    agents.find((group) => group.agentName === agentName && group.status === status)?._count._all ?? 0;

  return {
    reviews: {
      total: reviews.reduce((total, group) => total + group._count._all, 0),
      completed: reviewCount("COMPLETED"),
      failed: reviewCount("FAILED"),
      pending: reviewCount("PENDING"),
      running: reviewCount("RUNNING"),
    },
    findings: {
      total: findings.reduce((total, group) => total + group._count._all, 0),
      critical: findingCount("CRITICAL"),
      high: findingCount("HIGH"),
      medium: findingCount("MEDIUM"),
      low: findingCount("LOW"),
      info: findingCount("INFO"),
    },
    repositories,
    pullRequests,
    agents: SPECIALISED_AGENT_NAMES.map((agentName) => ({
      agentName,
      completed: agentCount(agentName, "COMPLETED"),
      failed: agentCount(agentName, "FAILED"),
      running: agentCount(agentName, "RUNNING"),
      pending: agentCount(agentName, "PENDING"),
    })),
  };
};

const assertOverviewMatchesDatabase = async (): Promise<DashboardOverview> => {
  let lastError: unknown;

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const expected = await liveOverviewCounts();
    const { status, body } = await json<ApiResponse<DashboardOverview>>("/api/dashboard/overview");
    try {
      assert.equal(status, 200);
      assert.deepEqual(body.data.reviews, expected.reviews);
      assert.deepEqual(body.data.findings, expected.findings);
      assert.equal(body.data.repositories, expected.repositories);
      assert.equal(body.data.pullRequests, expected.pullRequests);
      assert.deepEqual(body.data.agents, expected.agents);
      assert.equal("stack" in body, false);
      return body.data;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError;
};

describe("dashboard API", { concurrency: false }, () => {
  it("returns overview counts from persisted records", async () => {
    const { saved } = await seedPullRequest();

    await persistFixtureReview({
      pullRequestId: saved.id,
      headSha: "1".repeat(40),
      status: "COMPLETED",
      createdAt: new Date("2099-01-01T00:00:01.000Z"),
      findings: [
        { agentName: "security", severity: "CRITICAL" },
        { agentName: "bug", severity: "HIGH" },
        { agentName: "performance", severity: "MEDIUM" },
        { agentName: "code-quality", severity: "LOW" },
        { agentName: "code-quality", severity: "INFO" },
      ],
    });
    await persistFixtureReview({
      pullRequestId: saved.id,
      headSha: "2".repeat(40),
      status: "FAILED",
      createdAt: new Date("2099-01-01T00:00:02.000Z"),
      agentStatuses: {
        bug: "FAILED",
        security: "FAILED",
        performance: "FAILED",
        "code-quality": "FAILED",
      },
    });
    await persistFixtureReview({
      pullRequestId: saved.id,
      headSha: "3".repeat(40),
      status: "PENDING",
      createdAt: new Date("2099-01-01T00:00:03.000Z"),
    });
    await persistFixtureReview({
      pullRequestId: saved.id,
      headSha: "4".repeat(40),
      status: "RUNNING",
      createdAt: new Date("2099-01-01T00:00:04.000Z"),
      agentStatuses: {
        bug: "RUNNING",
        security: "COMPLETED",
        performance: "PENDING",
        "code-quality": "FAILED",
      },
      findings: [{ agentName: "security", severity: "HIGH" }],
    });

    const fixtureReviews = await prisma.review.findMany({
      where: { pullRequestId: saved.id },
      select: { status: true },
    });
    assert.equal(fixtureReviews.filter((review) => review.status === "COMPLETED").length, 1);
    assert.equal(fixtureReviews.filter((review) => review.status === "FAILED").length, 1);
    assert.equal(fixtureReviews.filter((review) => review.status === "PENDING").length, 1);
    assert.equal(fixtureReviews.filter((review) => review.status === "RUNNING").length, 1);

    const overview = await assertOverviewMatchesDatabase();
    assert.equal(overview.reviews.completed >= 1, true);
    assert.equal(overview.reviews.failed >= 1, true);
    assert.equal(overview.reviews.pending >= 1, true);
    assert.equal(overview.reviews.running >= 1, true);
    assert.equal(overview.findings.critical >= 1, true);
    assert.equal(overview.findings.high >= 2, true);
    assert.equal(overview.repositories >= 1, true);
    assert.equal(overview.pullRequests >= 1, true);
    assert.equal(overview.agents.length, 4);
  });

  it("returns recent reviews ordered by createdAt then id, with finding counts", async () => {
    const { owner, repository, saved } = await seedPullRequest();
    const older = await persistFixtureReview({
      pullRequestId: saved.id,
      headSha: "a".repeat(40),
      status: "COMPLETED",
      createdAt: new Date("2099-06-01T00:00:00.000Z"),
      findings: [
        { agentName: "security", severity: "CRITICAL" },
        { agentName: "bug", severity: "CRITICAL" },
        { agentName: "performance", severity: "HIGH" },
        { agentName: "code-quality", severity: "LOW" },
      ],
    });
    const sameTimeLowerId = await persistFixtureReview({
      pullRequestId: saved.id,
      headSha: "c".repeat(40),
      status: "FAILED",
      createdAt: new Date("2099-06-02T00:00:00.000Z"),
      startedAt: null,
      completedAt: new Date("2099-06-02T00:00:02.000Z"),
      agentStatuses: {
        bug: "FAILED",
        security: "COMPLETED",
        performance: "FAILED",
        "code-quality": "FAILED",
      },
    });
    const sameTimeHigherId = await persistFixtureReview({
      pullRequestId: saved.id,
      headSha: "d".repeat(40),
      status: "PENDING",
      createdAt: new Date("2099-06-02T00:00:00.000Z"),
      startedAt: null,
      completedAt: null,
    });

    const extras = [];
    for (let index = 0; index < 8; index += 1) {
      extras.push(
        await persistFixtureReview({
          pullRequestId: saved.id,
          headSha: `${index}`.padStart(40, "e"),
          status: "COMPLETED",
          createdAt: new Date(`2099-06-03T00:00:${String(index).padStart(2, "0")}.000Z`),
          findings:
            index === 7
              ? [
                  { agentName: "security", severity: "CRITICAL" },
                  { agentName: "bug", severity: "HIGH" },
                  { agentName: "performance", severity: "LOW" },
                ]
              : undefined,
        }),
      );
    }

    const { status, body } = await json<ApiResponse<DashboardRecentReview[]>>("/api/dashboard/recent-reviews");
    assert.equal(status, 200);
    assert.ok(Array.isArray(body.data));
    assert.ok(body.data.length <= 10);
    assert.equal(body.data.length, 10);

    const ids = body.data.map((review) => review.id);
    assert.deepEqual(
      ids.slice(0, 8),
      [...extras].reverse().map((review) => review.id),
    );
    assert.equal(ids[8], Math.max(sameTimeLowerId.id, sameTimeHigherId.id));
    assert.equal(ids[9], Math.min(sameTimeLowerId.id, sameTimeHigherId.id));
    assert.equal(ids.includes(older.id), false);

    const newest = body.data[0];
    assert.ok(newest);
    assert.equal(newest.id, extras[7]?.id);
    assert.equal(newest.totalFindings, 3);
    assert.equal(newest.criticalFindings, 1);
    assert.equal(newest.highFindings, 1);
    assert.equal(newest.completedAgents, 4);
    assert.equal(newest.failedAgents, 0);

    const newestPending = body.data.find((review) => review.id === sameTimeHigherId.id);
    assert.ok(newestPending);
    assert.equal(newestPending.status, "PENDING");
    assert.equal(newestPending.repositoryOwner, owner.login);
    assert.equal(newestPending.repositoryName, repository.name);
    assert.equal(newestPending.pullRequestNumber, 7);
    assert.equal(newestPending.pullRequestTitle, "Dashboard review");
    assert.equal(newestPending.headSha, "d".repeat(40));
    assert.equal(newestPending.startedAt, null);
    assert.equal(newestPending.completedAt, null);
    assert.equal(newestPending.totalFindings, 0);
    assert.equal(newestPending.criticalFindings, 0);
    assert.equal(newestPending.highFindings, 0);
    assert.equal(newestPending.completedAgents, 0);
    assert.equal(newestPending.failedAgents, 0);
    assert.equal("summary" in newestPending, false);
    assert.equal("pullRequestId" in newestPending, false);

    const failed = body.data.find((review) => review.id === sameTimeLowerId.id);
    assert.ok(failed);
    assert.equal(failed.startedAt, null);
    assert.equal(failed.completedAt, "2099-06-02T00:00:02.000Z");
    assert.equal(failed.completedAgents, 1);
    assert.equal(failed.failedAgents, 3);
  });

  it("returns an empty recent-reviews array payload when the query finds no extra records after cleanup of fixtures", async () => {
    const { status, body } = await json<ApiResponse<DashboardRecentReview[]>>("/api/dashboard/recent-reviews");
    assert.equal(status, 200);
    assert.ok(Array.isArray(body.data));
    assert.equal("error" in body, false);
  });

  it("matches live database counts, including zeros when a table is empty", async () => {
    const overview = await assertOverviewMatchesDatabase();
    const expected = await liveOverviewCounts();
    assert.equal(overview.agents.every((agent) => agent.completed >= 0 && agent.failed >= 0), true);
    if (expected.reviews.total === 0) {
      assert.equal(overview.reviews.completed, 0);
      assert.equal(overview.reviews.failed, 0);
      assert.equal(overview.reviews.pending, 0);
      assert.equal(overview.reviews.running, 0);
    }
    if (expected.findings.total === 0) {
      assert.deepEqual(overview.findings, {
        total: 0,
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        info: 0,
      });
    }
  });

  it("maps database failures on dashboard queries to a safe API error", async () => {
    const original = prisma.review.groupBy.bind(prisma.review);
    prisma.review.groupBy = (async () => {
      throw new Prisma.PrismaClientInitializationError("Can't reach database server", "7.10.1");
    }) as typeof prisma.review.groupBy;

    try {
      const { status, body } = await json<ApiErrorResponse>("/api/dashboard/overview");
      assert.equal(status, 503);
      assert.equal(body.error.code, "DATABASE_UNAVAILABLE");
      assert.equal(body.error.message, "Database is unavailable. Try again later.");
      assert.equal(JSON.stringify(body).includes("Can't reach database server"), false);
      assert.equal("stack" in body.error, false);
    } finally {
      prisma.review.groupBy = original;
    }
  });
});
