import { describe, expect, it } from "vitest";
import { makeFinding, makeReview } from "../../test/fixtures";
import { compareReviews, findingIdentity, formatCountDelta } from "../review-comparison";

const baseline = makeReview({ id: 7, headSha: "aaa111" });
const candidate = makeReview({ id: 8, headSha: "bbb222" });

const secret = (overrides: Parameters<typeof makeFinding>[0] = {}) =>
  makeFinding({
    id: 1,
    reviewId: 7,
    category: "secrets",
    title: "Hardcoded secret",
    filePath: "src/config.ts",
    startLine: 12,
    endLine: 14,
    ...overrides,
  });

describe("findingIdentity", () => {
  it("requires category, title, file path and a start line", () => {
    expect(findingIdentity(secret()).kind).toBe("matchable");
    expect(findingIdentity(secret({ filePath: null, startLine: null })).kind).toBe("insufficient");
    expect(findingIdentity(secret({ title: "   " })).kind).toBe("insufficient");
  });

  it("does not treat the same title as a match when locations differ", () => {
    const left = findingIdentity(secret({ startLine: 12 }));
    const right = findingIdentity(secret({ startLine: 40 }));
    expect(left.kind).toBe("matchable");
    expect(right.kind).toBe("matchable");
    if (left.kind === "matchable" && right.kind === "matchable") {
      expect(left.key).not.toBe(right.key);
    }
  });
});

describe("compareReviews", () => {
  it("reports SHA, count and severity changes with introduced, removed and unchanged findings", () => {
    const kept = secret();
    const removed = makeFinding({
      id: 2,
      reviewId: 7,
      title: "SQL injection",
      category: "injection",
      filePath: "src/db.ts",
      startLine: 20,
      endLine: 22,
      severity: "CRITICAL",
    });
    const introduced = makeFinding({
      id: 9,
      reviewId: 8,
      title: "TODO left in code",
      category: "maintainability",
      filePath: "src/app.ts",
      startLine: 4,
      endLine: 4,
      severity: "LOW",
      agentName: "code-quality",
    });

    const result = compareReviews(baseline, candidate, [kept, removed], [
      secret({ id: 11, reviewId: 8 }),
      introduced,
    ]);

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") {
      return;
    }
    expect(result.sameHeadSha).toBe(false);
    expect(result.findingCountDelta).toBe(0);
    expect(result.severityDeltas.CRITICAL).toBe(-1);
    expect(result.severityDeltas.LOW).toBe(1);
    expect(result.unchanged).toHaveLength(1);
    expect(result.severityChanged).toHaveLength(0);
    expect(result.removed.map((finding) => finding.title)).toEqual(["SQL injection"]);
    expect(result.introduced.map((finding) => finding.title)).toEqual(["TODO left in code"]);
  });

  it("treats a description-only change as the same finding", () => {
    const result = compareReviews(
      baseline,
      candidate,
      [secret()],
      [secret({ id: 11, reviewId: 8, description: "The credential is still present with extra context." })],
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") {
      return;
    }
    expect(result.unchanged).toHaveLength(1);
    expect(result.introduced).toHaveLength(0);
    expect(result.removed).toHaveLength(0);
    expect(result.severityChanged).toHaveLength(0);
  });

  it("reports severity changes for matched findings", () => {
    const result = compareReviews(
      baseline,
      candidate,
      [secret({ severity: "HIGH" })],
      [secret({ id: 11, reviewId: 8, severity: "CRITICAL" })],
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") {
      return;
    }
    expect(result.unchanged).toHaveLength(0);
    expect(result.severityChanged).toHaveLength(1);
    expect(result.severityChanged[0]?.baseline?.severity).toBe("HIGH");
    expect(result.severityChanged[0]?.candidate?.severity).toBe("CRITICAL");
    expect(result.severityDeltas.HIGH).toBe(-1);
    expect(result.severityDeltas.CRITICAL).toBe(1);
  });

  it("does not match findings from different agents even when other fields agree", () => {
    const result = compareReviews(
      baseline,
      candidate,
      [secret({ agentName: "security" })],
      [secret({ id: 11, reviewId: 8, agentName: "bug" })],
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") {
      return;
    }
    expect(result.unchanged).toHaveLength(0);
    expect(result.removed).toHaveLength(1);
    expect(result.introduced).toHaveLength(1);
  });

  it("lists duplicate identities separately instead of pairing them by array position", () => {
    const result = compareReviews(
      baseline,
      candidate,
      [secret({ id: 1 }), secret({ id: 2 })],
      [secret({ id: 11, reviewId: 8 }), secret({ id: 12, reviewId: 8 })],
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") {
      return;
    }
    expect(result.unchanged).toHaveLength(0);
    expect(result.introduced).toHaveLength(0);
    expect(result.removed).toHaveLength(0);
    expect(result.unmatched).toHaveLength(4);
  });

  it("does not mark findings as unchanged from titles alone", () => {
    const result = compareReviews(
      baseline,
      candidate,
      [secret({ filePath: null, startLine: null, endLine: null })],
      [secret({ id: 11, reviewId: 8, filePath: null, startLine: null, endLine: null })],
    );

    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") {
      return;
    }
    expect(result.unchanged).toHaveLength(0);
    expect(result.introduced).toHaveLength(0);
    expect(result.removed).toHaveLength(0);
    expect(result.unmatched).toHaveLength(2);
    expect(result.findingsComparable).toBe(false);
    expect(result.findingsMessage).toMatch(/titles alone/i);
  });

  it("refuses to compare reviews of different pull requests", () => {
    const result = compareReviews(
      baseline,
      makeReview({ id: 9, pullRequestNumber: 99 }),
      [],
      [],
    );
    expect(result).toEqual({
      kind: "incompatible",
      message: "Only reviews of the same pull request can be compared.",
    });
  });

  it("formats count deltas", () => {
    expect(formatCountDelta(0)).toBe("No change");
    expect(formatCountDelta(2)).toBe("+2");
    expect(formatCountDelta(-3)).toBe("-3");
  });
});
