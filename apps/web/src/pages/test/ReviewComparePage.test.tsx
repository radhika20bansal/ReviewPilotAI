import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { apiError, makeFinding, makeReview } from "../../test/fixtures";
import { fail, mockApi, ok } from "../../test/mock-api";
import { renderApp } from "../../test/render";

const LEFT = makeReview({ id: 7, headSha: "aaa111", findingCount: 2 });
const RIGHT = makeReview({
  id: 8,
  headSha: "bbb222",
  findingCount: 2,
  createdAt: "2026-12-21T10:00:00.000Z",
  completedAt: "2026-12-21T10:00:03.000Z",
});

const leftFindings = [
  makeFinding({
    id: 1,
    reviewId: 7,
    title: "Hardcoded secret",
    category: "secrets",
    filePath: "src/config.ts",
    startLine: 12,
    endLine: 14,
    severity: "HIGH",
  }),
  makeFinding({
    id: 2,
    reviewId: 7,
    title: "SQL injection",
    category: "injection",
    filePath: "src/db.ts",
    startLine: 20,
    endLine: 22,
    severity: "CRITICAL",
  }),
];

const rightFindings = [
  makeFinding({
    id: 11,
    reviewId: 8,
    title: "Hardcoded secret",
    category: "secrets",
    filePath: "src/config.ts",
    startLine: 12,
    endLine: 14,
    severity: "HIGH",
  }),
  makeFinding({
    id: 12,
    reviewId: 8,
    title: "TODO left in code",
    category: "maintainability",
    filePath: "src/app.ts",
    startLine: 4,
    endLine: 4,
    severity: "LOW",
    agentName: "code-quality",
  }),
];

let server: ReturnType<typeof mockApi>;

beforeEach(() => {
  server = mockApi();
  server.on("/api/reviews/7", ok({ data: LEFT }));
  server.on("/api/reviews/8", ok({ data: RIGHT }));
  server.on("/api/reviews/7/findings", ok({ data: leftFindings }));
  server.on("/api/reviews/8/findings", ok({ data: rightFindings }));
});

describe("ReviewComparePage", () => {
  it("compares two reviews of the same pull request", async () => {
    renderApp("/reviews/compare/7/8");
    expect(await screen.findByText("The head commit changed between these reviews.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Review Comparison" })).toBeInTheDocument();
    expect(screen.getAllByText("aaa111").length).toBeGreaterThan(0);
    expect(screen.getAllByText("bbb222").length).toBeGreaterThan(0);
    expect(screen.getByText(/Change: No change/)).toBeInTheDocument();
    expect(screen.getByText("Newly introduced findings (1)")).toBeInTheDocument();
    expect(screen.getByText("TODO left in code")).toBeInTheDocument();
    expect(screen.getByText("Findings no longer present (1)")).toBeInTheDocument();
    expect(screen.getByText("SQL injection")).toBeInTheDocument();
    expect(screen.getByText("Severity changes (0)")).toBeInTheDocument();
    expect(screen.getByText("Unchanged findings (1)")).toBeInTheDocument();
    expect(screen.getByText("Hardcoded secret")).toBeInTheDocument();
    expect(screen.getAllByText(/Security analysis/).length).toBeGreaterThan(0);
    expect(document.querySelector(".compare-reviews")).not.toBeNull();
    expect(server.requests.filter((request) => request.method === "POST")).toHaveLength(0);
  });

  it("explains when findings cannot be compared reliably", async () => {
    server.on(
      "/api/reviews/7/findings",
      ok({
        data: [
          makeFinding({
            reviewId: 7,
            title: "Hardcoded secret",
            filePath: null,
            startLine: null,
            endLine: null,
          }),
        ],
      }),
    );
    server.on(
      "/api/reviews/8/findings",
      ok({
        data: [
          makeFinding({
            id: 11,
            reviewId: 8,
            title: "Hardcoded secret",
            filePath: null,
            startLine: null,
            endLine: null,
          }),
        ],
      }),
    );
    renderApp("/reviews/compare/7/8");
    expect(await screen.findByText("Findings cannot be compared")).toBeInTheDocument();
    expect(screen.getAllByText(/titles alone/i).length).toBeGreaterThan(0);
    expect(screen.queryByText("Unchanged findings (1)")).not.toBeInTheDocument();
  });

  it("rejects invalid review IDs without a request", () => {
    renderApp("/reviews/compare/abc/8");
    expect(screen.getByText("Invalid review ID")).toBeInTheDocument();
    expect(server.requests.some((request) => request.url.startsWith("/api/reviews"))).toBe(false);
  });

  it("shows a severity change for a matched finding", async () => {
    server.on(
      "/api/reviews/8/findings",
      ok({
        data: [
          makeFinding({
            id: 11,
            reviewId: 8,
            title: "Hardcoded secret",
            category: "secrets",
            filePath: "src/config.ts",
            startLine: 12,
            endLine: 14,
            severity: "CRITICAL",
          }),
          rightFindings[1]!,
        ],
      }),
    );
    renderApp("/reviews/compare/7/8");
    expect(await screen.findByText("Severity changes (1)")).toBeInTheDocument();
    expect(screen.getByText("Unchanged findings (0)")).toBeInTheDocument();
    expect(screen.getAllByText("High").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Critical").length).toBeGreaterThan(0);
  });

  it("handles a missing review", async () => {
    server.on("/api/reviews/8", fail(404, apiError("DATABASE_NOT_FOUND", "Review not found.")));
    renderApp("/reviews/compare/7/8");
    expect(await screen.findByText("Review not found")).toBeInTheDocument();
    expect(screen.getByText("Review #8 does not exist or has been removed.")).toBeInTheDocument();
  });
});
