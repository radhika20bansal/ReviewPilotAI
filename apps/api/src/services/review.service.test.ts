import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  AgentFinding,
  AgentInput,
  AgentName,
  AgentResult,
  GitHubPullRequestDetails,
  GitHubPullRequestFile,
  GitHubRepository,
  GitHubUser,
} from "@reviewpilot/shared";
import { specialisedAgents, SPECIALISED_AGENT_NAMES } from "../agents/agent.registry.js";
import { buildAgentResult, type Agent } from "../agents/agent.js";
import type { PullRequestParams } from "../schemas/github.schema.js";
import { ReviewLimitError } from "../errors/review-limit.error.js";
import {
  buildAgentInput,
  buildReviewSummary,
  dedupeFindings,
  executeReviewAgents,
  loadPullRequestReviewContext,
  runPullRequestReview,
  type ReviewOrchestrationDeps,
} from "./review.service.js";

const user: GitHubUser = {
  id: 1,
  login: "acme",
  type: "Organization",
  avatarUrl: "https://example.com/acme.png",
  htmlUrl: "https://github.com/acme",
};

const repository: GitHubRepository = {
  id: 10,
  name: "widgets",
  fullName: "acme/widgets",
  owner: "acme",
  ownerAccount: user,
  isPrivate: false,
  description: "Widgets",
  defaultBranch: "main",
  language: "TypeScript",
  htmlUrl: "https://github.com/acme/widgets",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const pullRequest: GitHubPullRequestDetails = {
  id: 20,
  number: 7,
  title: "Update widgets",
  state: "open",
  draft: false,
  author: user,
  headRef: "feature",
  baseRef: "main",
  htmlUrl: "https://github.com/acme/widgets/pull/7",
  createdAt: "2026-01-02T00:00:00.000Z",
  updatedAt: "2026-01-03T00:00:00.000Z",
  body: "Adds a cache.",
  merged: false,
  mergeable: true,
  headSha: "b".repeat(40),
  baseSha: "a".repeat(40),
  labels: [],
  commits: 1,
  additions: 2,
  deletions: 0,
  changedFiles: 1,
};

const file: GitHubPullRequestFile = {
  sha: "c".repeat(40),
  filename: "src/cache.ts",
  previousFilename: null,
  status: "modified",
  additions: 2,
  deletions: 0,
  changes: 2,
  patch: ["@@ -1,1 +1,2 @@", " const ready = true;", "+const TODO = 1;"].join("\n"),
  blobUrl: "https://github.com/acme/widgets/blob/head/src/cache.ts",
};

const params: PullRequestParams = { owner: "acme", repo: "widgets", pullNumber: 7 };

const finding = (overrides: Partial<AgentFinding> = {}): AgentFinding => ({
  severity: "LOW",
  category: "maintainability",
  title: "Unresolved TODO introduced",
  description: "A TODO marker was added in src/cache.ts.",
  filePath: "src/cache.ts",
  startLine: 2,
  endLine: 2,
  suggestion: "Resolve the TODO before merging.",
  ...overrides,
});

const stubAgent = (
  name: AgentName,
  run: (input: AgentInput) => Promise<AgentResult> | AgentResult,
): Agent => ({
  name,
  run: async (input) => run(input),
});

const succeedingAgent = (name: AgentName, findings: AgentFinding[] = []): Agent =>
  stubAgent(name, () => buildAgentResult(name, findings, new Date()));

const failingAgent = (name: AgentName, message: string): Agent =>
  stubAgent(name, async () => {
    throw new Error(message);
  });

const delayedAgent = (name: AgentName, delayMs: number, findings: AgentFinding[] = []): Agent =>
  stubAgent(name, async () => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return buildAgentResult(name, findings, new Date());
  });

const stubDeps = (agents: readonly Agent[]): ReviewOrchestrationDeps => ({
  getRepository: async () => repository,
  getPullRequest: async () => pullRequest,
  listPullRequestFiles: async () => [file],
  agents,
});

describe("specialised agent registry", () => {
  it("exposes the four deterministic specialised agents", () => {
    assert.deepEqual(
      specialisedAgents.map((agent) => agent.name),
      [...SPECIALISED_AGENT_NAMES],
    );
  });
});

describe("buildAgentInput", () => {
  it("maps repository, pull request and file patches into the shared AgentInput", () => {
    const input = buildAgentInput(repository, pullRequest, [file]);

    assert.deepEqual(input, {
      repository: {
        fullName: "acme/widgets",
        owner: "acme",
        name: "widgets",
        defaultBranch: "main",
        language: "TypeScript",
      },
      pullRequest: {
        number: 7,
        title: "Update widgets",
        body: "Adds a cache.",
        baseRef: "main",
        headRef: "feature",
        baseSha: "a".repeat(40),
        headSha: "b".repeat(40),
      },
      files: [
        {
          filename: "src/cache.ts",
          previousFilename: null,
          status: "modified",
          additions: 2,
          deletions: 0,
          patch: file.patch,
        },
      ],
    });
  });
});

describe("dedupeFindings", () => {
  it("removes exact duplicates and keeps findings that differ", () => {
    const original = finding();
    const duplicate = finding();
    const differentLine = finding({ startLine: 3, endLine: 3 });

    assert.deepEqual(dedupeFindings([original, duplicate, differentLine]), [original, differentLine]);
  });
});

describe("executeReviewAgents", () => {
  it("runs independent agents concurrently and keeps findings grouped by agent", async () => {
    const startedAt = Date.now();
    const executions = await executeReviewAgents(buildAgentInput(repository, pullRequest, [file]), [
      delayedAgent("bug", 40, [finding({ title: "Bug finding", category: "null-safety" })]),
      delayedAgent("security", 40, [finding({ title: "Security finding", category: "secrets", severity: "HIGH" })]),
      delayedAgent("performance", 40),
      delayedAgent("code-quality", 40, [finding()]),
    ]);
    const elapsedMs = Date.now() - startedAt;

    assert.ok(elapsedMs < 140, `expected concurrent execution, took ${elapsedMs}ms`);
    assert.deepEqual(
      executions.map((execution) => execution.agentName),
      ["bug", "security", "performance", "code-quality"],
    );
    assert.equal(executions[0]?.findings[0]?.title, "Bug finding");
    assert.equal(executions[1]?.findings[0]?.title, "Security finding");
    assert.equal(executions[3]?.findings[0]?.title, "Unresolved TODO introduced");
    for (const execution of executions) {
      assert.equal(execution.status, "COMPLETED");
      assert.equal(execution.errorMessage, null);
      assert.equal(execution.model, null);
      assert.equal(execution.promptTokens, null);
      assert.equal(execution.completionTokens, null);
      assert.ok(execution.durationMs >= 0);
      assert.ok(execution.startedAt);
      assert.ok(execution.completedAt);
    }
  });

  it("lets remaining agents complete when one agent fails and records the error", async () => {
    const executions = await executeReviewAgents(buildAgentInput(repository, pullRequest, [file]), [
      succeedingAgent("bug", [finding({ title: "Bug finding" })]),
      failingAgent("security", "security scanner crashed"),
      succeedingAgent("performance"),
      succeedingAgent("code-quality", [finding()]),
    ]);

    assert.equal(executions[0]?.status, "COMPLETED");
    assert.equal(executions[1]?.status, "FAILED");
    assert.equal(executions[1]?.errorMessage, "security scanner crashed");
    assert.deepEqual(executions[1]?.findings, []);
    assert.equal(executions[2]?.status, "COMPLETED");
    assert.equal(executions[3]?.status, "COMPLETED");
    assert.equal(executions[3]?.findings.length, 1);
  });

  it("treats an invalid agent result as a failure instead of dropping the error", async () => {
    const executions = await executeReviewAgents(buildAgentInput(repository, pullRequest, [file]), [
      stubAgent("bug", async () => ({ agentName: "bug", findings: [], metadata: {} }) as unknown as AgentResult),
      succeedingAgent("security"),
    ]);

    assert.equal(executions[0]?.status, "FAILED");
    assert.match(executions[0]?.errorMessage ?? "", /invalid result/);
    assert.equal(executions[1]?.status, "COMPLETED");
  });

  it("deduplicates identical findings from the same agent", async () => {
    const duplicate = finding();
    const executions = await executeReviewAgents(buildAgentInput(repository, pullRequest, [file]), [
      succeedingAgent("code-quality", [duplicate, finding(), finding({ startLine: 4, endLine: 4 })]),
    ]);

    assert.equal(executions[0]?.findings.length, 2);
  });

  it("records unexpected agent exceptions as a failed execution without failing the others", async () => {
    const executions = await executeReviewAgents(buildAgentInput(repository, pullRequest, [file]), [
      stubAgent("bug", async () => {
        throw "scanner exploded";
      }),
      succeedingAgent("security", [finding({ title: "Security finding", category: "secrets" })]),
    ]);

    assert.equal(executions[0]?.status, "FAILED");
    assert.equal(executions[0]?.errorMessage, "scanner exploded");
    assert.deepEqual(executions[0]?.findings, []);
    assert.equal(executions[1]?.status, "COMPLETED");
    assert.equal(executions[1]?.findings[0]?.title, "Security finding");
  });

  it("caps findings from a single agent", async () => {
    const findings = Array.from({ length: 120 }, (_, index) =>
      finding({ title: `Finding ${index + 1}`, startLine: index + 1, endLine: index + 1 }),
    );
    const executions = await executeReviewAgents(buildAgentInput(repository, pullRequest, [file]), [
      succeedingAgent("code-quality", findings),
    ]);

    assert.equal(executions[0]?.status, "COMPLETED");
    assert.equal(executions[0]?.findings.length, 100);
    assert.equal(executions[0]?.findings[0]?.title, "Finding 1");
    assert.equal(executions[0]?.findings[99]?.title, "Finding 100");
  });
});

describe("buildReviewSummary", () => {
  it("summarises finding counts by severity and agent", async () => {
    const executions = await executeReviewAgents(buildAgentInput(repository, pullRequest, [file]), [
      succeedingAgent("bug", [finding({ severity: "MEDIUM", title: "Null dereference" })]),
      succeedingAgent("security", [finding({ severity: "HIGH", title: "Hardcoded secret" })]),
      succeedingAgent("performance"),
      succeedingAgent("code-quality", [finding()]),
    ]);

    const { summary, findingSummary } = buildReviewSummary(executions);

    assert.equal(findingSummary.totalFindings, 3);
    assert.equal(findingSummary.bySeverity.HIGH, 1);
    assert.equal(findingSummary.bySeverity.MEDIUM, 1);
    assert.equal(findingSummary.bySeverity.LOW, 1);
    assert.equal(findingSummary.byAgent.bug, 1);
    assert.equal(findingSummary.byAgent.security, 1);
    assert.equal(findingSummary.byAgent.performance, 0);
    assert.deepEqual(findingSummary.failedAgents, []);
    assert.equal(summary, "4 agents completed with 3 findings (1 low, 1 medium, 1 high).");
  });

  it("includes failed agent names in the summary", async () => {
    const executions = await executeReviewAgents(buildAgentInput(repository, pullRequest, [file]), [
      succeedingAgent("bug"),
      failingAgent("security", "boom"),
      succeedingAgent("performance"),
      succeedingAgent("code-quality"),
    ]);

    const { summary, findingSummary } = buildReviewSummary(executions);

    assert.deepEqual(findingSummary.failedAgents, ["security"]);
    assert.equal(summary, "3 of 4 agents completed; security failed. Review collected no findings.");
  });
});

describe("runPullRequestReview", () => {
  it("fetches GitHub data, runs agents, and returns a persistable review result", async () => {
    const result = await runPullRequestReview(
      params,
      stubDeps([
        succeedingAgent("bug"),
        succeedingAgent("security", [finding({ severity: "CRITICAL", title: "Private key committed" })]),
        succeedingAgent("performance"),
        succeedingAgent("code-quality"),
      ]),
    );

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.repository.fullName, "acme/widgets");
    assert.equal(result.pullRequest.headSha, pullRequest.headSha);
    assert.equal(result.executions.length, 4);
    assert.equal(result.findingSummary.totalFindings, 1);
    assert.match(result.summary, /1 finding \(1 critical\)/);
    assert.ok(result.durationMs >= 0);
    assert.equal(result.executions[1]?.model, null);
  });

  it("keeps successful findings when one agent fails", async () => {
    const result = await runPullRequestReview(
      params,
      stubDeps([
        succeedingAgent("bug", [finding({ title: "Bug finding" })]),
        failingAgent("security", "security scanner crashed"),
        succeedingAgent("performance"),
        succeedingAgent("code-quality"),
      ]),
    );

    assert.equal(result.status, "COMPLETED");
    assert.equal(result.executions[0]?.findings[0]?.title, "Bug finding");
    assert.equal(result.executions[1]?.status, "FAILED");
    assert.equal(result.executions[1]?.errorMessage, "security scanner crashed");
    assert.deepEqual(result.findingSummary.failedAgents, ["security"]);
  });

  it("marks the review failed when every agent fails", async () => {
    const result = await runPullRequestReview(
      params,
      stubDeps([
        failingAgent("bug", "bug failed"),
        failingAgent("security", "security failed"),
        failingAgent("performance", "performance failed"),
        failingAgent("code-quality", "quality failed"),
      ]),
    );

    assert.equal(result.status, "FAILED");
    assert.deepEqual(result.findingSummary.failedAgents, ["bug", "security", "performance", "code-quality"]);
  });

  it("runs the real specialised agents against the constructed AgentInput", async () => {
    const result = await runPullRequestReview(params, {
      ...stubDeps(specialisedAgents),
      listPullRequestFiles: async () => [
        {
          ...file,
          patch: ["@@ -1,0 +1,2 @@", "+const apiKey = \"Zx81kLm29QpR\";", "+// TODO: rotate this"].join("\n"),
        },
      ],
    });

    assert.equal(result.status, "COMPLETED");
    assert.deepEqual(
      result.executions.map((execution) => execution.agentName),
      ["bug", "security", "performance", "code-quality"],
    );
    assert.ok(result.executions.some((execution) => execution.agentName === "security" && execution.findings.length > 0));
    assert.ok(result.executions.some((execution) => execution.agentName === "code-quality" && execution.findings.length > 0));
    for (const execution of result.executions) {
      assert.equal(execution.model, null);
      assert.equal(execution.promptTokens, null);
      assert.equal(execution.completionTokens, null);
    }
  });

  it("rejects a pull request whose diff exceeds the review size limit", async () => {
    await assert.rejects(
      () =>
        loadPullRequestReviewContext(params, {
          ...stubDeps([]),
          listPullRequestFiles: async () => [
            {
              ...file,
              patch: `@@ -1,0 +1,1 @@\n+${"a".repeat(400_001)}`,
            },
          ],
        }),
      ReviewLimitError,
    );
  });
});
