import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  apiError,
  makeFinding,
  makePullRequest,
  makePullRequestDetails,
  makeRepository,
  makeReview,
  makeReviewSummary,
  paginated,
} from "../../test/fixtures";
import { deferred, fail, mockApi, ok, type MockReply } from "../../test/mock-api";
import { renderApp } from "../../test/render";
import { formatDate } from "../../utils/github";

const REPOS = "/api/github/repos";
const PULLS = `${REPOS}/acme/web-app/pulls`;
const PULL = `${PULLS}/42`;
const HISTORY = "/api/reviews/repos/acme/web-app/pulls/42";
const ROUTE = "/reviews/repos/acme/web-app/pulls/42";

const history = [
  makeReviewSummary({
    id: 8,
    headSha: "bbbbbbbbbbbbbbbb",
    findingCount: 2,
    createdAt: "2026-12-21T10:00:00.000Z",
    completedAt: "2026-12-21T10:00:03.000Z",
  }),
  makeReviewSummary(),
];

let server: ReturnType<typeof mockApi>;

beforeEach(() => {
  server = mockApi();
  server.on(REPOS, ok(paginated([makeRepository(), makeRepository({ id: 2, name: "docs" })])));
  server.on(PULLS, ok(paginated([makePullRequest(), makePullRequest({ number: 43, title: "Fix typo" })])));
  server.on(PULL, ok({ data: makePullRequestDetails() }));
  server.on(HISTORY, ok(paginated(history, { perPage: 20 })));
});

const findRows = async () =>
  within(await screen.findByRole("list", { name: "Review history" })).getAllByRole("listitem");

describe("ReviewHistoryPage", () => {
  it("prompts for a repository and then a pull request", async () => {
    const { user, location } = renderApp("/reviews");
    expect(screen.getByText("Select a repository", { selector: "strong" })).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Select repository" }));
    await user.click(await screen.findByTitle("acme/web-app"));
    expect(location()).toBe("/reviews/repos/acme/web-app");
    expect(await screen.findByText("Select a pull request", { selector: "strong" })).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Select pull request" }));
    await user.click(await screen.findByTitle("#42 Add checkout validation"));
    expect(location()).toBe(ROUTE);
    expect(await findRows()).toHaveLength(2);
  });

  it("loads historical reviews with stored metadata", async () => {
    const pending = deferred<MockReply>();
    server.on(HISTORY, () => pending.promise);
    renderApp(ROUTE);
    expect(screen.getByRole("status", { name: "Loading review history" })).toBeInTheDocument();

    pending.resolve(ok(paginated(history, { perPage: 20 })));
    const rows = await findRows();
    expect(rows).toHaveLength(2);

    const latest = within(rows[0]!);
    expect(latest.getByText("Review #8")).toBeInTheDocument();
    expect(latest.getByText("acme/web-app")).toBeInTheDocument();
    expect(latest.getByRole("link", { name: "#42" })).toHaveAttribute(
      "href",
      "/pull-requests/acme/web-app/42",
    );
    expect(latest.getByText(formatDate("2026-12-21T10:00:03.000Z", true)!)).toBeInTheDocument();
    expect(latest.getByText("bbbbbbbbbbbbbbbb")).toBeInTheDocument();
    expect(latest.getByText("Not recorded with this review")).toBeInTheDocument();
    expect(latest.getByText("Completed")).toBeInTheDocument();
    expect(latest.getByText("2")).toBeInTheDocument();
    expect(latest.getByText("4 completed, 0 failed")).toBeInTheDocument();
    expect(server.requests.some((request) => request.method === "POST")).toBe(false);
    expect(server.requestsTo(HISTORY)[0]?.params).toEqual({ page: 1, perPage: 20 });
  });

  it("shows an empty history state", async () => {
    server.on(HISTORY, ok(paginated([], { perPage: 20 })));
    renderApp(ROUTE);
    expect(await screen.findByText("No review history")).toBeInTheDocument();
  });

  it("treats a missing stored pull request as empty history", async () => {
    server.on(HISTORY, fail(404, apiError("DATABASE_NOT_FOUND", "Pull request not found.")));
    renderApp(ROUTE);
    expect(await screen.findByText("No review history")).toBeInTheDocument();
  });

  it("recovers from an API error", async () => {
    server.on(HISTORY, fail(500, apiError("INTERNAL_ERROR", "Unexpected server error.")));
    const { user } = renderApp(ROUTE);
    expect(await screen.findByText("Could not load review history")).toBeInTheDocument();

    server.on(HISTORY, ok(paginated(history, { perPage: 20 })));
    await user.click(screen.getByRole("button", { name: /Retry/ }));
    expect(await findRows()).toHaveLength(2);
  });

  it("paginates with page and perPage", async () => {
    server.on(HISTORY, ({ params }) => {
      const page = Number(params.page);
      const perPage = Number(params.perPage);
      return ok(
        paginated([makeReviewSummary({ id: page, headSha: `page-${page}` })], {
          page,
          perPage,
          hasNextPage: page < 2,
        }),
      );
    });
    const { user, location } = renderApp(ROUTE);
    expect(await screen.findByText("page-1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Next/ }));
    expect(await screen.findByText("page-2")).toBeInTheDocument();
    expect(location()).toBe(`${ROUTE}?page=2`);
    expect(server.requestsTo(HISTORY).at(-1)?.params).toEqual({ page: 2, perPage: 20 });

    await user.click(screen.getByRole("button", { name: /Previous/ }));
    expect(await screen.findByText("page-1")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Items per page" }));
    await user.click(await screen.findByTitle("50 per page"));
    await waitFor(() =>
      expect(server.requestsTo(HISTORY).at(-1)?.params).toEqual({ page: 1, perPage: 50 }),
    );
    expect(location()).toBe(`${ROUTE}?perPage=50`);
  });

  it("opens a historical review without starting a new one", async () => {
    const oldReview = makeReview({
      id: 7,
      headSha: "abcdef1234567890",
      findingCount: 1,
    });
    server.on("/api/reviews/7", ok({ data: oldReview }));
    server.on(
      "/api/reviews/7/findings",
      ok({ data: [makeFinding({ reviewId: 7, title: "Historical secret" })] }),
    );
    const { user, location } = renderApp(ROUTE);
    await findRows();

    await user.click(screen.getByRole("button", { name: "Open review #7" }));
    expect(location()).toBe("/reviews/7");
    expect(await screen.findByRole("heading", { name: "Review #7" })).toBeInTheDocument();
    expect(await screen.findByText("Historical secret")).toBeInTheDocument();
    expect(screen.getByText("abcdef1234567890")).toBeInTheDocument();
    expect(screen.getByText("Not recorded with this review")).toBeInTheDocument();
    expect(server.requests.filter((request) => request.method === "POST")).toHaveLength(0);
    expect(server.requestsTo("/api/reviews/7/findings")).toHaveLength(1);
  });

  it("navigates back to the repository and pull request pages", async () => {
    const { user, location } = renderApp(ROUTE);
    await findRows();

    await user.click(screen.getByRole("button", { name: "Back to repository" }));
    expect(location()).toBe("/pull-requests/acme/web-app");
  });

  it("navigates back to the pull request page", async () => {
    const { user, location } = renderApp(ROUTE);
    await findRows();
    await user.click(screen.getByRole("button", { name: /Back to pull request/ }));
    expect(location()).toBe("/pull-requests/acme/web-app/42");
  });

  it("opens a comparison after selecting two reviews", async () => {
    server.on("/api/reviews/7", ok({ data: makeReview({ id: 7 }) }));
    server.on("/api/reviews/8", ok({ data: makeReview({ id: 8, headSha: "bbbbbbbbbbbbbbbb" }) }));
    server.on("/api/reviews/7/findings", ok({ data: [] }));
    server.on("/api/reviews/8/findings", ok({ data: [] }));
    const { user, location } = renderApp(ROUTE);
    await findRows();

    await user.click(screen.getByRole("checkbox", { name: "Select review #8 for comparison" }));
    await user.click(screen.getByRole("checkbox", { name: "Select review #7 for comparison" }));
    await user.click(screen.getByRole("button", { name: "Compare selected reviews" }));
    expect(location()).toBe("/reviews/compare/8/7");
    expect(await screen.findByRole("heading", { name: "Review Comparison" })).toBeInTheDocument();
  });

  it("uses the history and comparison layout containers", async () => {
    renderApp(ROUTE);
    await findRows();
    expect(document.querySelector(".history-facts")).not.toBeNull();
    expect(document.querySelector(".history-toolbar")).not.toBeNull();
  });
});
