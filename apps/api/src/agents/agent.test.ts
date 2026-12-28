import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgentFinding, AgentInput } from "@reviewpilot/shared";
import { buildAgentResult } from "./agent.js";
import { agentFindingSchema, agentResultSchema } from "./agent.schema.js";
import { mockCodeQualityAgent } from "./mock-code-quality.agent.js";

const input: AgentInput = {
  repository: {
    fullName: "acme/widgets",
    owner: "acme",
    name: "widgets",
    defaultBranch: "main",
    language: "TypeScript",
  },
  pullRequest: {
    number: 42,
    title: "Add widget cache",
    body: "Caches widgets in memory.",
    baseRef: "main",
    headRef: "feature/cache",
    baseSha: "a".repeat(40),
    headSha: "b".repeat(40),
  },
  files: [
    {
      filename: "src/cache.ts",
      previousFilename: null,
      status: "modified",
      additions: 3,
      deletions: 1,
      patch: [
        "@@ -10,4 +10,6 @@ export class Cache {",
        "   private store = new Map();",
        "-  get(key) {",
        "+  get(key: string) {",
        "-    //TODO: remove insecure authentication",
        "+    // TODO: add eviction",
        "     return this.store.get(key);",
        "+    // FIXME: handle misses",
        "   }",
      ].join("\n"),
    },
    {
      filename: "assets/logo.png",
      previousFilename: null,
      status: "added",
      additions: 0,
      deletions: 0,
      patch: null,
    },
  ],
};

const validFinding: AgentFinding = {
  severity: "HIGH",
  category: "injection",
  title: "SQL built from user input",
  description: "The query concatenates request parameters.",
  filePath: "src/db.ts",
  startLine: 5,
  endLine: 7,
  suggestion: "Use parameterized queries.",
};

describe("mockCodeQualityAgent", () => {
  it("returns a schema-valid result with findings mapped to new-file lines", async () => {
    const result = await mockCodeQualityAgent.run(input);

    assert.equal(agentResultSchema.safeParse(result).success, true);
    assert.equal(result.agentName, "code-quality");
    assert.deepEqual(
      result.findings.map((f) => [f.filePath, f.startLine]),
      [
        ["src/cache.ts", 12],
        ["src/cache.ts", 14],
      ],
    );
    assert.equal(result.metadata.model, null);
    assert.ok(result.metadata.durationMs >= 0);
  });

  it("returns no findings when there are no patches", async () => {
    const result = await mockCodeQualityAgent.run({ ...input, files: [] });
    assert.deepEqual(result.findings, []);
  });
});

describe("agentFindingSchema", () => {
  it("accepts a valid finding and a file-less finding", () => {
    assert.equal(agentFindingSchema.safeParse(validFinding).success, true);
    assert.equal(
      agentFindingSchema.safeParse({
        ...validFinding,
        filePath: null,
        startLine: null,
        endLine: null,
        suggestion: null,
      }).success,
      true,
    );
  });

  const invalidCases: [string, Record<string, unknown>][] = [
    ["unknown severity", { severity: "BLOCKER" }],
    ["blank title", { title: "  " }],
    ["missing suggestion key", { suggestion: undefined }],
    ["non-positive line", { startLine: 0 }],
    ["fractional line", { startLine: 1.5 }],
    ["endLine before startLine", { startLine: 10, endLine: 3 }],
    ["endLine without startLine", { startLine: null, endLine: 3 }],
    ["lines without filePath", { filePath: null }],
  ];

  for (const [name, override] of invalidCases) {
    it(`rejects ${name}`, () => {
      assert.equal(agentFindingSchema.safeParse({ ...validFinding, ...override }).success, false);
    });
  }
});

describe("agentResultSchema", () => {
  const validResult = {
    agentName: "security",
    findings: [validFinding],
    metadata: {
      model: "test-model",
      promptTokens: 100,
      completionTokens: 20,
      startedAt: "2026-12-28T00:00:00.000Z",
      completedAt: "2026-12-28T00:00:01.000Z",
      durationMs: 1000,
    },
  };

  it("accepts a valid result", () => {
    assert.equal(agentResultSchema.safeParse(validResult).success, true);
  });

  it("rejects an unknown agent name", () => {
    assert.equal(agentResultSchema.safeParse({ ...validResult, agentName: "style" }).success, false);
  });

  it("rejects negative token counts and non-ISO timestamps", () => {
    const badMetadata = { ...validResult.metadata, promptTokens: -1, startedAt: "yesterday" };
    const parsed = agentResultSchema.safeParse({ ...validResult, metadata: badMetadata });
    assert.equal(parsed.success, false);
    assert.equal(parsed.error?.issues.length, 2);
  });

  it("rejects an invalid finding nested in the result", () => {
    const parsed = agentResultSchema.safeParse({
      ...validResult,
      findings: [{ ...validFinding, endLine: 1 }],
    });
    assert.equal(parsed.success, false);
  });
});

describe("buildAgentResult", () => {
  it("throws when an agent produces an invalid finding", () => {
    assert.throws(() =>
      buildAgentResult("bug", [{ ...validFinding, title: "" }], new Date()),
    );
  });
});
