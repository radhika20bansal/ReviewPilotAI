import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  makeExecution,
  makeFinding,
  makePullRequest,
  makePullRequestDetails,
  makeRepository,
  makeReview,
  makeReviewSummary,
  paginated,
} from "../../test/fixtures";
import { mockApi, ok } from "../../test/mock-api";
import { renderApp } from "../../test/render";
import type { StoredFinding, StoredReview } from "../../types/review";

const REPOS = "/api/github/repos";
const PULLS = `${REPOS}/acme/web-app/pulls`;
const PULL = `${PULLS}/42`;
const START = `POST ${PULL.replace("/api/github", "/api/reviews")}`;
const HISTORY = "/api/reviews/repos/acme/web-app/pulls/42";

const findings: StoredFinding[] = [
  makeFinding({ id: 21, reviewId: 7, title: "Hardcoded secret", agentName: "security" }),
];

const completed = (id: number, extras: Partial<StoredReview> = {}): StoredReview =>
  makeReview({
    id,
    findingCount: extras.findingCount ?? 1,
    executions: [
      makeExecution("bug", { reviewId: id }),
      makeExecution("security", { reviewId: id }),
      makeExecution("performance", { reviewId: id }),
      makeExecution("code-quality", { reviewId: id }),
    ],
    ...extras,
  });

let server: ReturnType<typeof mockApi>;

beforeEach(() => {
  server = mockApi();
  server.on(REPOS, ok(paginated([makeRepository()])));
  server.on(PULLS, ok(paginated([makePullRequest()])));
  server.on(PULL, ok({ data: makePullRequestDetails() }));
  server.on(START, { status: 201, body: { data: completed(7) } });
  server.on("/api/reviews/7", ok({ data: completed(7) }));
  server.on("/api/reviews/7/findings", ok({ data: findings }));
  server.on("/api/reviews/8", ok({ data: completed(8, { createdAt: "2026-12-21T10:00:00.000Z" }) }));
  server.on(
    "/api/reviews/8/findings",
    ok({
      data: [
        makeFinding({
          id: 31,
          reviewId: 8,
          title: "TODO left in code",
          category: "maintainability",
          agentName: "code-quality",
          filePath: "src/app.ts",
          startLine: 4,
          endLine: 4,
          severity: "LOW",
        }),
      ],
    }),
  );
  server.on(
    HISTORY,
    ok(
      paginated([
        makeReviewSummary({ id: 8, findingCount: 1, createdAt: "2026-12-21T10:00:00.000Z" }),
        makeReviewSummary({ id: 7, findingCount: 1 }),
      ]),
    ),
  );
});

describe("review lifecycle", () => {
  it("starts a review, shows all four agents, then keeps persisted results across history and comparison", async () => {
    const { user, location } = renderApp("/repositories");
    await user.click(await screen.findByRole("button", { name: "View pull requests for acme/web-app" }));
    await user.click(await screen.findByRole("button", { name: "View details for pull request #42" }));
    await user.click(await screen.findByRole("button", { name: /Start review/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Start a review?" }));
    await user.click(dialog.getByRole("button", { name: "Confirm and start" }));

    expect(await screen.findByRole("heading", { name: "Review #7" })).toBeInTheDocument();
    expect(location()).toBe("/reviews/7");
    const status = within(screen.getByRole("region", { name: "Overall status" }));
    expect(status.getByText("The review finished. All 4 agents completed successfully.")).toBeInTheDocument();
    expect(status.getByText("4 of 4 agents finished")).toBeInTheDocument();
    expect(await screen.findByText("Hardcoded secret")).toBeInTheDocument();
    expect(server.requestsTo("/api/reviews/repos/acme/web-app/pulls/42", "POST")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: /Refresh/ }));
    expect(await screen.findByRole("heading", { name: "Review #7" })).toBeInTheDocument();
    expect(server.requestsTo("/api/reviews/repos/acme/web-app/pulls/42", "POST")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Review history" }));
    expect(await screen.findByRole("list", { name: "Review history" })).toBeInTheDocument();
    expect(screen.getByText("Review #8")).toBeInTheDocument();
    expect(screen.getByText("Review #7")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open review #8" }));
    expect(await screen.findByRole("heading", { name: "Review #8" })).toBeInTheDocument();
    expect(await screen.findByText("TODO left in code")).toBeInTheDocument();
    expect(server.requests.filter((request) => request.method === "POST")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Review history" }));
    await screen.findByRole("list", { name: "Review history" });
    await user.click(screen.getByRole("checkbox", { name: "Select review #8 for comparison" }));
    await user.click(screen.getByRole("checkbox", { name: "Select review #7 for comparison" }));
    await user.click(screen.getByRole("button", { name: "Compare selected reviews" }));
    expect(await screen.findByRole("heading", { name: "Review Comparison" })).toBeInTheDocument();
    expect(screen.getByText("Newly introduced findings (1)")).toBeInTheDocument();
    expect(screen.getByText("Findings no longer present (1)")).toBeInTheDocument();
    expect(server.requests.filter((request) => request.method === "POST")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: /Refresh/ }));
    await waitFor(() => expect(screen.getByText("Review #8 vs #7")).toBeInTheDocument());
    expect(server.requests.filter((request) => request.method === "POST")).toHaveLength(1);
  }, 30_000);

  it("does not restart a completed review after navigating away and back", async () => {
    const { user, router } = renderApp("/reviews/7");
    expect(await screen.findByRole("heading", { name: "Review #7" })).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: /Settings/ }));
    await router.navigate("/reviews/7");
    expect(await screen.findByText("Hardcoded secret")).toBeInTheDocument();
    expect(server.requests.filter((request) => request.method === "POST")).toHaveLength(0);
  });

  it("identifies a failed review and a partial agent failure from stored status", async () => {
    server.on(
      "/api/reviews/7",
      ok({
        data: makeReview({
          status: "FAILED",
          executions: [
            makeExecution("bug", { status: "FAILED" }),
            makeExecution("security", { status: "FAILED" }),
            makeExecution("performance", { status: "FAILED" }),
            makeExecution("code-quality", { status: "FAILED" }),
          ],
        }),
      }),
    );
    server.on("/api/reviews/7/findings", ok({ data: [] }));
    const { router } = renderApp("/reviews/7");
    expect(await screen.findByText("The review failed because none of the agents completed.")).toBeInTheDocument();
    expect(await screen.findByText("No findings were collected")).toBeInTheDocument();

    server.on(
      "/api/reviews/8",
      ok({
        data: makeReview({
          id: 8,
          status: "COMPLETED",
          findingCount: 1,
          executions: [
            makeExecution("bug", { reviewId: 8 }),
            makeExecution("security", { reviewId: 8, status: "FAILED" }),
            makeExecution("performance", { reviewId: 8 }),
            makeExecution("code-quality", { reviewId: 8 }),
          ],
        }),
      }),
    );
    server.on("/api/reviews/8/findings", ok({ data: [makeFinding({ reviewId: 8 })] }));
    await router.navigate("/reviews/8");
    expect(await screen.findByText(/3 of 4 agents completed and 1 failed/)).toBeInTheDocument();
    expect(screen.getByText("Agent failed")).toBeInTheDocument();
    expect(screen.queryByText("The review finished. All 4 agents completed successfully.")).not.toBeInTheDocument();
  });
});
