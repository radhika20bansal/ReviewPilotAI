import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  apiError,
  makeDashboardOverview,
  makeDashboardRecentReview,
  makeEmptyDashboardOverview,
  makeFinding,
  makePullRequestDetails,
  makeReview,
} from "../../test/fixtures";
import { deferred, fail, mockApi, ok, type MockReply } from "../../test/mock-api";
import { renderApp } from "../../test/render";
import { formatDate } from "../../utils/github";

const OVERVIEW = "/api/dashboard/overview";
const RECENT = "/api/dashboard/recent-reviews";

const overview = makeDashboardOverview();
const recent = [
  makeDashboardRecentReview({
    id: 9,
    status: "FAILED",
    repositoryOwner: "globex-with-a-very-long-owner-name",
    repositoryName: "billing-api-with-a-very-long-repository-name",
    pullRequestNumber: 18,
    pullRequestTitle: "Retry invoice exports after a timeout on the payment provider",
    totalFindings: 4,
    criticalFindings: 2,
    startedAt: "2026-12-22T09:00:00.000Z",
    createdAt: "2026-12-22T08:59:00.000Z",
  }),
  makeDashboardRecentReview(),
];

let server: ReturnType<typeof mockApi>;

beforeEach(() => {
  server = mockApi();
  server.on(OVERVIEW, ok({ data: overview }));
  server.on(RECENT, ok({ data: recent }));
  server.on("/api/github/repos", ok({ data: [], pagination: { page: 1, perPage: 20, hasNextPage: false } }));
  server.on("/api/github/repos/acme/web-app/pulls/42", ok({ data: makePullRequestDetails() }));
  server.on("/api/reviews/7", ok({ data: makeReview() }));
  server.on("/api/reviews/7/findings", ok({ data: [makeFinding()] }));
  server.on("/api/reviews/9", ok({ data: makeReview({ id: 9, status: "FAILED" }) }));
  server.on("/api/reviews/9/findings", ok({ data: [] }));
});

describe("DashboardPage", () => {
  it("renders real overview, recent reviews, agents and severity data", async () => {
    renderApp("/");

    expect(await screen.findByRole("link", { name: "Total Reviews: 12" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Completed Reviews: 8" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Failed Reviews: 2" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Total Findings: 20" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Repositories: 3" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pull Requests: 7" })).toBeInTheDocument();

    const table = await screen.findByRole("table", { name: "Recent reviews" });
    expect(within(table).getByText("acme/web-app")).toBeInTheDocument();
    expect(within(table).getByRole("link", { name: "#42 Add checkout validation" })).toHaveAttribute(
      "href",
      "/pull-requests/acme/web-app/42",
    );
    expect(within(table).getByText("Completed")).toBeInTheDocument();
    expect(within(table).getByText("Failed")).toBeInTheDocument();
    expect(within(table).getByText("3")).toBeInTheDocument();
    expect(within(table).getByText("2")).toBeInTheDocument();
    expect(within(table).getByText(formatDate("2026-12-22T09:00:00.000Z", true)!)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View full review history" })).toHaveAttribute("href", "/reviews");

    const bug = screen.getByRole("article", { name: "Bug Agent" });
    expect(within(bug).getByText("8")).toBeInTheDocument();
    expect(within(bug).getByText("Completed")).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Security Agent" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Performance Agent" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Code Quality Agent" })).toBeInTheDocument();

    const severity = screen.getByRole("list", { name: "Finding severity distribution" });
    expect(within(severity).getByText("Critical")).toBeInTheDocument();
    expect(within(severity).getByText("2")).toBeInTheDocument();
    expect(within(severity).getByText("High")).toBeInTheDocument();
    expect(within(severity).getByText("4")).toBeInTheDocument();
    expect(within(severity).getByText("Medium")).toBeInTheDocument();
    expect(within(severity).getByText("6")).toBeInTheDocument();
    expect(within(severity).getByText("Low")).toBeInTheDocument();
    expect(within(severity).getByText("5")).toBeInTheDocument();
    expect(within(severity).getByText("Info")).toBeInTheDocument();
    expect(within(severity).getByText("3")).toBeInTheDocument();
  });

  it("navigates from a pull request link in recent activity", async () => {
    const { user, location } = renderApp("/");
    const table = await screen.findByRole("table", { name: "Recent reviews" });

    await user.click(within(table).getByRole("link", { name: "#42 Add checkout validation" }));
    expect(location()).toBe("/pull-requests/acme/web-app/42");
  });

  it("navigates from a review action to the review details page", async () => {
    const { user, location } = renderApp("/");
    const table = await screen.findByRole("table", { name: "Recent reviews" });
    await user.click(within(table).getAllByRole("link", { name: "View review" })[1]!);
    expect(location()).toBe("/reviews/7");
    expect(await screen.findByRole("heading", { name: "Review #7" })).toBeInTheDocument();
  });

  it("opens repositories from a statistic card", async () => {
    const { user, location } = renderApp("/");
    await user.click(await screen.findByRole("link", { name: "Repositories: 3" }));
    expect(location()).toBe("/repositories");
  });

  it("shows loading placeholders before dashboard data arrives", async () => {
    const pendingOverview = deferred<MockReply>();
    const pendingRecent = deferred<MockReply>();
    server.on(OVERVIEW, () => pendingOverview.promise);
    server.on(RECENT, () => pendingRecent.promise);
    renderApp("/");

    expect(screen.getByRole("status", { name: "Loading dashboard statistics" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading recent reviews" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading agent execution statistics" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading finding severity distribution" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Total Reviews:/ })).not.toBeInTheDocument();

    pendingOverview.resolve(ok({ data: overview }));
    pendingRecent.resolve(ok({ data: recent }));
    expect(await screen.findByRole("link", { name: "Total Reviews: 12" })).toBeInTheDocument();
  });

  it("shows overview and recent-review errors independently and retries", async () => {
    server.on(OVERVIEW, fail(500, apiError("INTERNAL_ERROR", "Unexpected server error.")));
    const { user } = renderApp("/");

    expect(await screen.findByText("Could not load dashboard statistics")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Total Reviews:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Completed Reviews:/ })).not.toBeInTheDocument();
    expect(await screen.findByRole("table", { name: "Recent reviews" })).toBeInTheDocument();

    server.on(OVERVIEW, ok({ data: overview }));
    await user.click(screen.getAllByRole("button", { name: /Retry/ })[0]!);
    expect(await screen.findByRole("link", { name: "Total Reviews: 12" })).toBeInTheDocument();
  });

  it("does not treat a recent-reviews failure as an empty activity list", async () => {
    server.on(RECENT, fail(503, apiError("DATABASE_UNAVAILABLE", "Database is unavailable. Try again later.")));
    const { user } = renderApp("/");

    expect(await screen.findByRole("link", { name: "Total Reviews: 12" })).toBeInTheDocument();
    expect(await screen.findByText("The review database is unavailable")).toBeInTheDocument();
    expect(screen.queryByText("No review activity yet")).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Recent reviews" })).not.toBeInTheDocument();

    server.on(RECENT, ok({ data: recent }));
    await user.click(screen.getByRole("button", { name: /Retry/ }));
    expect(await screen.findByRole("table", { name: "Recent reviews" })).toBeInTheDocument();
  });

  it("shows genuine zeros and an empty activity state for an empty database", async () => {
    server.on(OVERVIEW, ok({ data: makeEmptyDashboardOverview() }));
    server.on(RECENT, ok({ data: [] }));
    renderApp("/");

    expect(await screen.findByRole("link", { name: "Total Reviews: 0" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Total Findings: 0" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Repositories: 0" })).toBeInTheDocument();
    expect(await screen.findByText("No review activity yet")).toBeInTheDocument();
    expect(screen.getByText("No findings recorded")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Browse repositories" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Bug Agent" })).toHaveTextContent("No executions recorded");
  });

  it("shows a no-findings message when reviews exist without findings", async () => {
    server.on(
      OVERVIEW,
      ok({
        data: makeDashboardOverview({
          findings: { total: 0, critical: 0, high: 0, medium: 0, low: 0, info: 0 },
        }),
      }),
    );
    server.on(RECENT, ok({ data: [makeDashboardRecentReview({ totalFindings: 0, criticalFindings: 0, highFindings: 0 })] }));
    renderApp("/");

    expect(await screen.findByRole("link", { name: "Total Reviews: 12" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Total Findings: 0" })).toBeInTheDocument();
    expect(await screen.findByText("No findings recorded")).toBeInTheDocument();
    expect(screen.getByText("Stored reviews have not produced any findings yet.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Finding severity distribution" })).not.toBeInTheDocument();
  });

  it("keeps quick actions for existing review workflow pages", async () => {
    const { user, location } = renderApp("/");
    await screen.findByRole("link", { name: "Total Reviews: 12" });

    await user.click(screen.getByRole("button", { name: /Browse Repositories/ }));
    expect(location()).toBe("/repositories");
  });
});
