import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiError,
  makeExecution,
  makePullRequestDetails,
  makeReview,
  paginated,
} from "../../test/fixtures";
import { deferred, fail, mockApi, ok, type MockReply } from "../../test/mock-api";
import { renderApp } from "../../test/render";
import type { ExecutionStatus, StoredReview } from "../../types/review";
import { formatDate } from "../../utils/github";
import { REVIEW_POLL_INTERVAL_MS, STATUS_LABELS, formatExecutionTime } from "../../utils/review";

const REVIEW = "/api/reviews/7";
const FINDINGS = "/api/reviews/7/findings";
const PULL = "/api/github/repos/acme/web-app/pulls/42";
const ROUTE = "/reviews/7";
const PR_ROUTE = "/pull-requests/acme/web-app/42";

let server: ReturnType<typeof mockApi>;
const serve = (review: StoredReview) => server.on(REVIEW, ok({ data: review }));
const fetches = () => server.requestsTo(REVIEW).length;
const overall = async () => within(await screen.findByRole("region", { name: "Overall status" }));
const agent = (name: string) => within(screen.getByRole("listitem", { name }));

beforeEach(() => {
  server = mockApi();
  server.on("/api/github/repos", ok(paginated([])));
  server.on(PULL, ok({ data: makePullRequestDetails() }));
  server.on(FINDINGS, ok({ data: [] }));
  serve(makeReview());
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ReviewDetailsPage", () => {
  it("shows a loading state and then the review details", async () => {
    const pending = deferred<MockReply>();
    server.on(REVIEW, () => pending.promise);
    renderApp(ROUTE);
    expect(screen.getByRole("status", { name: "Loading review" })).toBeInTheDocument();

    pending.resolve(ok({ data: makeReview() }));
    const status = await overall();
    expect(screen.queryByRole("status", { name: "Loading review" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Review #7" })).toBeInTheDocument();
    expect(screen.getByText("Review Details")).toBeInTheDocument();
    expect(status.getByText("Review ID: 7")).toBeInTheDocument();
    expect(status.getByText("4 of 4 agents finished")).toBeInTheDocument();
    expect(status.getByText("3.0 s")).toBeInTheDocument();

    expect(await screen.findByText("Add checkout validation")).toBeInTheDocument();
    expect(screen.getByText("acme")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "web-app" })).toHaveAttribute("href", "/pull-requests/acme/web-app");
    expect(screen.getByText(formatDate("2026-12-20T10:00:00.000Z", true)!)).toBeInTheDocument();
    expect(screen.getByText("abcdef1234567890")).toBeInTheDocument();
    expect(screen.getByText("1234567890abcdef")).toBeInTheDocument();
    expect(await screen.findByText("No findings detected")).toBeInTheDocument();
  });

  it("navigates back to the pull request", async () => {
    const { user, location } = renderApp(ROUTE);
    await user.click(await screen.findByRole("button", { name: /Back to pull request/ }));
    expect(location()).toBe(PR_ROUTE);
    expect(await screen.findByRole("heading", { name: "Add checkout validation #42" })).toBeInTheDocument();
  });

  it.each<[ExecutionStatus, string]>([
    ["PENDING", "The review is queued and waiting to start."],
    ["RUNNING", "The review is in progress."],
    ["COMPLETED", "The review finished. All 4 agents completed successfully."],
    ["FAILED", "The review failed because none of the agents completed."],
  ])("renders the %s review status", async (status, description) => {
    serve(makeReview({ status }));
    renderApp(ROUTE);
    const region = await overall();
    expect(region.getByText(STATUS_LABELS[status])).toBeInTheDocument();
    expect(region.getByText(description)).toBeInTheDocument();
  });

  it("renders each agent state with its available metadata", async () => {
    serve(
      makeReview({
        status: "RUNNING",
        executions: [
          makeExecution("code-quality", { status: "FAILED", durationMs: 0 }),
          makeExecution("bug", { status: "PENDING" }),
          makeExecution("security", { status: "RUNNING" }),
          makeExecution("performance", { model: "test-model", promptTokens: 1200, completionTokens: 300 }),
        ],
      }),
    );
    renderApp(ROUTE);
    const region = await overall();
    expect(region.getByText("2 of 4 agents finished")).toBeInTheDocument();

    const list = within(screen.getByRole("region", { name: "Agent execution" }));
    expect(list.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      "Bug detection",
      "Security analysis",
      "Performance analysis",
      "Code quality analysis",
    ]);

    expect(agent("Bug detection").getByText("Pending")).toBeInTheDocument();
    expect(agent("Bug detection").getByText("Waiting to start.")).toBeInTheDocument();
    expect(agent("Security analysis").getByText("Running")).toBeInTheDocument();
    expect(agent("Security analysis").queryByText(/Duration/)).not.toBeInTheDocument();
    expect(agent("Security analysis").queryByText("Model")).not.toBeInTheDocument();

    const performance = agent("Performance analysis");
    expect(performance.getByText("Completed")).toBeInTheDocument();
    expect(performance.getByText("Duration: 1.5 s")).toBeInTheDocument();
    expect(performance.getByText(formatExecutionTime("2026-12-20T10:00:00.000Z")!)).toBeInTheDocument();
    expect(performance.getByText("test-model")).toBeInTheDocument();
    expect(performance.getByText((1200).toLocaleString())).toBeInTheDocument();
    expect(performance.getByText("300")).toBeInTheDocument();

    const quality = agent("Code quality analysis");
    expect(quality.getByText("Failed")).toBeInTheDocument();
    expect(quality.getByText("Duration: 0 ms")).toBeInTheDocument();
    expect(quality.getByText("Agent crashed while parsing the diff.")).toBeInTheDocument();
  });

  it("reports partial failures and missing executions", async () => {
    serve(
      makeReview({
        executions: [makeExecution("bug"), makeExecution("security", { status: "FAILED", errorMessage: null })],
      }),
    );
    const { user, location } = renderApp(ROUTE);
    const region = await overall();
    expect(region.getByText(/1 of 2 agents completed and 1 failed/)).toBeInTheDocument();
    expect(agent("Security analysis").getByText("No error details were recorded.")).toBeInTheDocument();
    expect(agent("Performance analysis").getByText("Not recorded")).toBeInTheDocument();

    await user.click(region.getByRole("button", { name: "Start another review" }));
    expect(location()).toBe(PR_ROUTE);
  });

  it("shows an empty state without agent executions", async () => {
    serve(makeReview({ executions: [] }));
    renderApp(ROUTE);
    expect(await screen.findByText("No agent executions")).toBeInTheDocument();
  });

  it("keeps the review usable when pull request details fail to load", async () => {
    server.on(PULL, fail(502, apiError("GITHUB_UNAVAILABLE", "GitHub request failed.")));
    const { user } = renderApp(ROUTE);
    const reload = await screen.findByRole("button", { name: "Reload pull request" });
    expect(screen.getAllByText("Unavailable")).toHaveLength(2);
    expect(agent("Bug detection").getByText("Completed")).toBeInTheDocument();

    server.on(PULL, ok({ data: makePullRequestDetails({ headSha: "newer" }) }));
    await user.click(reload);
    expect(await screen.findByText(/has changed since this review/)).toBeInTheDocument();
    expect(screen.getByText("abcdef1234567890")).toBeInTheDocument();
  });

  it("refreshes on demand", async () => {
    const { user } = renderApp(ROUTE);
    const region = await overall();
    serve(makeReview({ status: "FAILED" }));
    await user.click(screen.getByRole("button", { name: /Refresh/ }));
    expect(await region.findByText("Failed")).toBeInTheDocument();
    expect(fetches()).toBe(2);
    expect(server.requests.filter((request) => request.method === "POST")).toHaveLength(0);
  });
});

describe("review polling", () => {
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it("polls while the review is active", async () => {
    serve(makeReview({ status: "PENDING" }));
    renderApp(ROUTE);
    const region = await overall();
    expect(region.getByText(/updates automatically/)).toBeInTheDocument();

    serve(makeReview({ status: "RUNNING" }));
    await advance(REVIEW_POLL_INTERVAL_MS);
    expect(await region.findByText("Running")).toBeInTheDocument();
    expect(fetches()).toBe(2);

    await advance(REVIEW_POLL_INTERVAL_MS);
    expect(fetches()).toBe(3);
    expect(server.requestsTo(PULL)).toHaveLength(1);
  });

  it.each<ExecutionStatus>(["COMPLETED", "FAILED"])("stops polling once the review is %s", async (status) => {
    serve(makeReview({ status: "RUNNING" }));
    renderApp(ROUTE);
    const region = await overall();

    serve(makeReview({ status }));
    await advance(REVIEW_POLL_INTERVAL_MS);
    expect(await region.findByText(STATUS_LABELS[status])).toBeInTheDocument();
    expect(region.queryByText(/updates automatically/)).not.toBeInTheDocument();

    await advance(REVIEW_POLL_INTERVAL_MS * 10);
    expect(fetches()).toBe(2);
  });

  it("never polls a review that has already finished", async () => {
    renderApp(ROUTE);
    await overall();
    await advance(REVIEW_POLL_INTERVAL_MS * 5);
    expect(fetches()).toBe(1);
  });

  it("stops polling after leaving the page", async () => {
    serve(makeReview({ status: "RUNNING" }));
    const { router } = renderApp(ROUTE);
    await overall();
    await act(() => router.navigate("/settings"));
    await advance(REVIEW_POLL_INTERVAL_MS * 5);
    expect(fetches()).toBe(1);
  });

  it("pauses after a failed poll, keeps the last status and resumes on retry", async () => {
    serve(makeReview({ status: "RUNNING" }));
    const { user } = renderApp(ROUTE);
    const region = await overall();

    server.on(REVIEW, "network-error");
    await advance(REVIEW_POLL_INTERVAL_MS);
    expect(await screen.findByText("Could not refresh review")).toBeInTheDocument();
    expect(region.getByText("Running")).toBeInTheDocument();
    expect(region.getByText(/Automatic updates are paused/)).toBeInTheDocument();
    await advance(REVIEW_POLL_INTERVAL_MS * 5);
    expect(fetches()).toBe(2);

    serve(makeReview({ status: "RUNNING" }));
    await user.click(screen.getByRole("button", { name: /Retry/ }));
    expect(await region.findByText(/updates automatically/)).toBeInTheDocument();
    await advance(REVIEW_POLL_INTERVAL_MS);
    await waitFor(() => expect(fetches()).toBe(4));
  });
});

describe("review loading errors", () => {
  it.each(["abc", "0", "-3", "2147483648"])("rejects the invalid ID %s without a request", (id) => {
    renderApp(`/reviews/${id}`);
    expect(screen.getByText("Invalid review ID")).toBeInTheDocument();
    expect(server.requests.some((request) => request.url.startsWith("/api/reviews"))).toBe(false);
  });

  it("handles an ID rejected by the API", async () => {
    server.on(REVIEW, fail(400, apiError("VALIDATION_ERROR", "Invalid request parameters.")));
    renderApp(ROUTE);
    expect(await screen.findByText("Invalid review ID")).toBeInTheDocument();
  });

  it("handles a missing review", async () => {
    server.on(REVIEW, fail(404, apiError("DATABASE_NOT_FOUND", "Review not found.")));
    const { user, location } = renderApp(ROUTE);
    expect(await screen.findByText("Review not found")).toBeInTheDocument();
    expect(screen.getByText("Review #7 does not exist or has been removed.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Retry/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Go to pull requests/ }));
    expect(location()).toBe("/pull-requests");
  });

  it.each<[MockReply, string]>([
    [fail(500, apiError("INTERNAL_ERROR", "Unexpected server error.")), "Something went wrong on the server. Try again in a moment."],
    [fail(503, apiError("DATABASE_UNAVAILABLE", "Database is unavailable.")), "Database is unavailable."],
    ["network-error", "Unable to reach the ReviewPilot API. Check that the server is running."],
    ["timeout", "The server took too long to respond. Try again."],
    [ok({ data: { ...makeReview(), status: "UNKNOWN" } }), "The API returned an unexpected response."],
  ])("recovers from a load error (%#)", async (reply, message) => {
    server.on(REVIEW, reply);
    const { user } = renderApp(ROUTE);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(fetches()).toBe(1);

    serve(makeReview());
    await user.click(screen.getByRole("button", { name: /Retry/ }));
    expect((await overall()).getByText("Completed")).toBeInTheDocument();
  });
});
