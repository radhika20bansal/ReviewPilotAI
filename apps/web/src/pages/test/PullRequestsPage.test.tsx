import { act, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  apiError,
  makePullRequest,
  makePullRequestDetails,
  makeRepository,
  makeUser,
  paginated,
} from "../../test/fixtures";
import { deferred, fail, mockApi, ok, type MockReply } from "../../test/mock-api";
import { renderApp } from "../../test/render";
import { formatDate } from "../../utils/github";

const REPOS = "/api/github/repos";
const PULLS = `${REPOS}/acme/web-app/pulls`;
const ROUTE = "/pull-requests/acme/web-app";

const pullRequests = [
  makePullRequest(),
  makePullRequest({
    number: 43,
    title: "Refactor search index",
    draft: true,
    author: makeUser("monalisa"),
    headRef: "wip/search",
  }),
  makePullRequest({ number: 44, title: "Fix typo", author: null, headRef: "fix/typo" }),
];

let server: ReturnType<typeof mockApi>;

beforeEach(() => {
  server = mockApi();
  server.on(REPOS, ok(paginated([makeRepository(), makeRepository({ id: 2, name: "docs" })])));
  server.on(PULLS, ok(paginated(pullRequests)));
});

const findRows = async () =>
  within(await screen.findByRole("list", { name: "Pull requests" })).getAllByRole("listitem");

const servePages = () =>
  server.on(PULLS, ({ params }) => {
    const page = Number(params.page);
    const perPage = Number(params.perPage);
    return ok(
      paginated([makePullRequest({ number: page, title: `Change on page ${page}` })], {
        page,
        perPage,
        hasNextPage: page < 2,
      }),
    );
  });

describe("PullRequestsPage without a repository", () => {
  it("prompts for a repository and links to the repository list", async () => {
    const { user, location } = renderApp("/pull-requests");
    expect(screen.getByText("Select a repository", { selector: "strong" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Browse repositories" }));
    expect(location()).toBe("/repositories");
  });

  it("opens the pull requests of a repository chosen in the picker", async () => {
    const { user, location } = renderApp("/pull-requests");
    await waitFor(() => expect(server.requestsTo(REPOS)).toHaveLength(1));

    await user.click(screen.getByRole("combobox", { name: "Select repository" }));
    await user.click(await screen.findByTitle("acme/web-app"));
    expect(location()).toBe(ROUTE);
    expect(await findRows()).toHaveLength(3);
  });
});

describe("PullRequestsPage", () => {
  it("shows a loading state and then the pull request details", async () => {
    const pending = deferred<MockReply>();
    server.on(PULLS, () => pending.promise);
    renderApp(ROUTE);

    expect(screen.getByRole("status", { name: "Loading pull requests" })).toBeInTheDocument();
    pending.resolve(ok(paginated(pullRequests)));

    const [first, second, third] = await findRows();
    const row = within(first!);
    expect(row.getByText("#42")).toBeInTheDocument();
    expect(row.getByText("Add checkout validation")).toBeInTheDocument();
    expect(row.getByText("hubot")).toBeInTheDocument();
    expect(row.getByTitle("Source branch: feature/checkout")).toBeInTheDocument();
    expect(row.getByTitle("Target branch: develop")).toBeInTheDocument();
    expect(row.getByText("Open", { selector: ".ant-tag, .ant-tag *" })).toBeInTheDocument();
    expect(row.getByText(formatDate("2026-12-15T12:00:00Z")!)).toBeInTheDocument();

    expect(within(second!).getByText("Draft")).toBeInTheDocument();
    expect(within(third!).getByText("Unknown author")).toBeInTheDocument();
    expect(screen.getByText("3 open pull requests")).toBeInTheDocument();
  });

  it("shows an empty state with next actions", async () => {
    server.on(PULLS, ok(paginated([])));
    const { user, location } = renderApp(ROUTE);

    expect(await screen.findByText("No open pull requests")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Pagination" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Choose another repository" }));
    expect(location()).toBe("/repositories");
  });

  it("shows API errors and recovers on retry", async () => {
    server.on(PULLS, fail(429, apiError("GITHUB_RATE_LIMITED", "GitHub API rate limit exceeded.")));
    const { user } = renderApp(ROUTE);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load pull requests");
    expect(alert).toHaveTextContent("GitHub is limiting requests from ReviewPilot.");
    expect(server.requestsTo(PULLS)).toHaveLength(1);

    server.on(PULLS, ok(paginated(pullRequests)));
    await user.click(within(alert).getByRole("button", { name: /Retry/ }));
    expect(await findRows()).toHaveLength(3);
    expect(server.requestsTo(PULLS)).toHaveLength(2);
  });

  it("includes validation details from the API", async () => {
    server.on(
      PULLS,
      fail(400, {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request parameters.",
          details: [{ path: "repo", message: "Invalid repository name" }],
        },
      }),
    );
    renderApp(ROUTE);
    expect(
      await screen.findByText("Invalid request parameters. Invalid repository name"),
    ).toBeInTheDocument();
  });

  it("filters by draft state and search text", async () => {
    const { user } = renderApp(ROUTE);
    await findRows();

    const chooseFilter = (name: string) =>
      user.click(screen.getByText(name, { selector: ".ant-segmented-item-label" }));

    await chooseFilter("Draft");
    expect(await findRows()).toHaveLength(1);
    expect(screen.getByText("Refactor search index")).toBeInTheDocument();

    await chooseFilter("Ready for review");
    expect(await findRows()).toHaveLength(2);

    const search = screen.getByRole("textbox", { name: "Search pull requests" });
    await user.type(search, "hubot");
    expect(await findRows()).toHaveLength(1);
    expect(screen.getByText("1 of 3 open pull requests")).toBeInTheDocument();

    await user.type(search, "zzz");
    expect(screen.getByText("No matching pull requests")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await findRows()).toHaveLength(3);
  });

  it("moves between API pages and reuses cached pages", async () => {
    servePages();
    const { user, location } = renderApp(ROUTE);

    expect(await screen.findByText("Change on page 1")).toBeInTheDocument();
    expect(screen.getByText(/apply to the current page/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Previous/ })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /Next/ }));
    expect(await screen.findByText("Change on page 2")).toBeInTheDocument();
    expect(location()).toBe(`${ROUTE}?page=2`);
    expect(server.requestsTo(PULLS).at(-1)?.params).toEqual({ page: 2, perPage: 20 });
    expect(screen.getByRole("button", { name: /Next/ })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /Previous/ }));
    expect(await screen.findByText("Change on page 1")).toBeInTheDocument();
    expect(server.requestsTo(PULLS)).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: /Refresh/ }));
    await waitFor(() => expect(server.requestsTo(PULLS)).toHaveLength(3));
    await user.click(screen.getByRole("button", { name: /Next/ }));
    await waitFor(() => expect(server.requestsTo(PULLS)).toHaveLength(4));
  });

  it("changes the page size and returns to the first page", async () => {
    servePages();
    const { user, location } = renderApp(`${ROUTE}?page=2`);
    await screen.findByText("Change on page 2");

    await user.click(screen.getByRole("combobox", { name: "Items per page" }));
    await user.click(await screen.findByTitle("50 per page"));
    expect(await screen.findByText("Change on page 1")).toBeInTheDocument();
    expect(location()).toBe(`${ROUTE}?perPage=50`);
    expect(server.requestsTo(PULLS).at(-1)?.params).toEqual({ page: 1, perPage: 50 });
  });

  it("falls back to defaults for invalid query parameters", async () => {
    renderApp(`${ROUTE}?page=-4&perPage=9999&filter=merged`);
    expect(await findRows()).toHaveLength(3);
    expect(server.requestsTo(PULLS)[0]?.params).toEqual({ page: 1, perPage: 20 });
  });

  it("offers a way back from an empty later page", async () => {
    server.on(PULLS, ({ params }) =>
      ok(params.page === 5 ? paginated([], { page: 5 }) : paginated(pullRequests)),
    );
    const { user } = renderApp(`${ROUTE}?page=5`);
    await user.click(await screen.findByRole("button", { name: "Go to first page" }));
    expect(await findRows()).toHaveLength(3);
  });

  it("switches repositories with the picker", async () => {
    server.on(
      `${REPOS}/acme/docs/pulls`,
      ok(paginated([makePullRequest({ title: "Update guide" })])),
    );
    const { user, location } = renderApp(`${ROUTE}?q=checkout`);
    await findRows();

    await user.click(screen.getByRole("combobox", { name: "Select repository" }));
    await user.click(await screen.findByTitle("acme/docs"));
    expect(location()).toBe("/pull-requests/acme/docs");
    expect(await screen.findByText("Update guide")).toBeInTheDocument();
  });

  it("opens a pull request and restores the list filters on return", async () => {
    server.on(`${PULLS}/42`, ok({ data: makePullRequestDetails() }));
    const { user, location, router } = renderApp(`${ROUTE}?q=checkout`);
    await findRows();

    await user.click(screen.getByRole("button", { name: "View details for pull request #42" }));
    expect(location()).toBe(`${ROUTE}/42`);
    expect(
      await screen.findByRole("heading", { name: "Add checkout validation #42" }),
    ).toBeInTheDocument();

    await act(() => router.navigate(-1));
    expect(await findRows()).toHaveLength(1);
    expect(screen.getByRole("textbox", { name: "Search pull requests" })).toHaveValue("checkout");
  });
});
