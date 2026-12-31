import { describe, expect, it } from "vitest";
import { makeFinding, makeReview } from "../../test/fixtures";
import {
  countFindingsBySeverity,
  filterFindings,
  findingSourceUrl,
  formatFindingLocation,
  formatLineRange,
  sortFindings,
} from "../findings";

const findings = [
  makeFinding({
    id: 1,
    severity: "LOW",
    category: "maintainability",
    agentName: "code-quality",
    title: "TODO left in code",
    filePath: "src/app.ts",
  }),
  makeFinding({ id: 2, severity: "CRITICAL", category: "injection", title: "SQL injection", filePath: "src/db.ts" }),
  makeFinding({
    id: 3,
    severity: "HIGH",
    category: "secrets",
    agentName: "security",
    title: "Hardcoded secret",
    description: "Token is stored in source.",
    filePath: "src/config.ts",
  }),
  makeFinding({
    id: 4,
    severity: "INFO",
    category: "correctness",
    agentName: "bug",
    title: "Unreachable branch",
    filePath: null,
    startLine: null,
    endLine: null,
  }),
];

describe("finding helpers", () => {
  it("counts persisted findings by severity", () => {
    expect(countFindingsBySeverity(findings)).toEqual({
      CRITICAL: 1,
      HIGH: 1,
      MEDIUM: 0,
      LOW: 1,
      INFO: 1,
      total: 4,
    });
  });

  it("sorts critical and high findings first", () => {
    expect(sortFindings(findings).map((finding) => finding.severity)).toEqual([
      "CRITICAL",
      "HIGH",
      "LOW",
      "INFO",
    ]);
  });

  it("filters by severity, category, agent and search text", () => {
    expect(
      filterFindings(findings, { search: "", severity: "HIGH", category: "all", agent: "all" }).map(
        (finding) => finding.id,
      ),
    ).toEqual([3]);
    expect(
      filterFindings(findings, { search: "", severity: "all", category: "secrets", agent: "all" }).map(
        (finding) => finding.id,
      ),
    ).toEqual([3]);
    expect(
      filterFindings(findings, { search: "", severity: "all", category: "all", agent: "bug" }).map(
        (finding) => finding.id,
      ),
    ).toEqual([4]);
    expect(
      filterFindings(findings, { search: "config", severity: "all", category: "all", agent: "all" }).map(
        (finding) => finding.id,
      ),
    ).toEqual([3]);
    expect(
      filterFindings(findings, {
        search: "source",
        severity: "HIGH",
        category: "secrets",
        agent: "security",
      }).map((finding) => finding.id),
    ).toEqual([3]);
  });

  it("formats locations and handles missing paths or lines", () => {
    expect(formatFindingLocation(makeFinding())).toBe("src/config.ts:12-14");
    expect(formatFindingLocation(makeFinding({ startLine: 8, endLine: 8 }))).toBe("src/config.ts:8");
    expect(formatFindingLocation(makeFinding({ startLine: 8, endLine: null }))).toBe("src/config.ts:8");
    expect(formatFindingLocation(makeFinding({ startLine: null, endLine: null }))).toBe("src/config.ts");
    expect(formatFindingLocation(makeFinding({ filePath: null, startLine: null, endLine: null }))).toBeNull();
    expect(formatLineRange(makeFinding({ startLine: null, endLine: null }))).toBeNull();
    expect(formatLineRange(makeFinding({ startLine: 12, endLine: 14 }))).toBe("Lines 12–14");
  });

  it("builds a GitHub source URL from the review commit and finding location", () => {
    const review = makeReview();
    expect(findingSourceUrl(review, makeFinding(), "https://github.com/acme/web-app/pull/42")).toBe(
      "https://github.com/acme/web-app/blob/abcdef1234567890/src/config.ts#L12-L14",
    );
    expect(findingSourceUrl(review, makeFinding({ filePath: null, startLine: null, endLine: null }))).toBeNull();
    expect(findingSourceUrl(review, makeFinding({ startLine: null, endLine: null }))).toBe(
      "https://github.com/acme/web-app/blob/abcdef1234567890/src/config.ts",
    );
  });
});
