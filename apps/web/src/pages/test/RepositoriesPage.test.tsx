import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { apiError, makePullRequest, makeRepository, paginated } from "../../test/fixtures";
import { deferred, fail, mockApi, ok, type MockReply } from "../../test/mock-api";
import { renderApp } from "../../test/render";

const REPOS = "/api/github/repos";

const repositories = [
  makeRepository(),
  makeRepository({
    id: 101,
    owner: "globex",
    name: "billing-api",
    isPrivate: true,
    defaultBranch: "trunk",
    description: "Invoices and payments",
    language: "Go",
  }),
  makeRepository({
    id: 102,
    name: "docs",
    description: null,
    language: null,
    updatedAt: null,
  }),
];

let server: ReturnType<typeof mockApi>;

beforeEach(() => {
  server = mockApi();
  server.on(REPOS, ok(paginated(repositories)));
});

const findRows = async () =>
  within(await screen.findByRole("list", { name: "Repositories" })).getAllByRole("listitem");

const searchBox = () => screen.getByRole("textbox", { name: "Search repositories" });

describe("RepositoriesPage", () => {
  it("shows a loading state and then the repositories", async () => {
    const pending = deferred<MockReply>();
    server.on(REPOS, () => pending.promise);
    renderApp("/repositories");

    expect(screen.getByRole("status", { name: "Loading repositories" })).toBeInTheDocument();
    pending.resolve(ok(paginated(repositories)));

    const [first, second, third] = await findRows();
    expect(screen.queryByRole("status", { name: "Loading repositories" })).not.toBeInTheDocument();
    expect(screen.getByText("3 repositories")).toBeInTheDocument();

    expect(within(first!).getByText("acme")).toBeInTheDocument();
    expect(within(first!).getByText("web-app")).toBeInTheDocument();
    expect(within(first!).getByText("Public")).toBeInTheDocument();
    expect(within(first!).getByText("main")).toBeInTheDocument();
    expect(within(first!).getByText("Customer facing storefront")).toBeInTheDocument();

    expect(within(second!).getByText("globex")).toBeInTheDocument();
    expect(within(second!).getByText("Private")).toBeInTheDocument();
    expect(within(second!).getByText("trunk")).toBeInTheDocument();

    expect(within(third!).queryByText(/Updated/)).not.toBeInTheDocument();
  });

  it("shows an empty state with a refresh action", async () => {
    server.on(REPOS, ok(paginated([])));
    const { user } = renderApp("/repositories");

    expect(await screen.findByText("No repositories found")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Search repositories" })).not.toBeInTheDocument();

    server.on(REPOS, ok(paginated(repositories)));
    await user.click(screen.getAllByRole("button", { name: /Refresh/ })[1]!);
    expect(await findRows()).toHaveLength(3);
  });

  it("shows the API error and recovers on retry", async () => {
    server.on(REPOS, fail(401, apiError("GITHUB_UNAUTHORIZED", "GitHub rejected the server token.")));
    const { user } = renderApp("/repositories");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load repositories");
    expect(alert).toHaveTextContent("GitHub rejected the server token.");

    server.on(REPOS, ok(paginated(repositories)));
    await user.click(within(alert).getByRole("button", { name: /Retry/ }));
    expect(await findRows()).toHaveLength(3);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("reports network failures and malformed responses", async () => {
    server.on(REPOS, "network-error");
    const { user } = renderApp("/repositories");
    expect(await screen.findByText(/Unable to reach the ReviewPilot API/)).toBeInTheDocument();

    server.on(REPOS, ok({ repositories: [] }));
    await user.click(screen.getByRole("button", { name: /Retry/ }));
    expect(await screen.findByText("The API returned an unexpected response.")).toBeInTheDocument();
  });

  it("keeps cached repositories when a refresh fails", async () => {
    const { user } = renderApp("/repositories");
    await findRows();

    server.on(REPOS, fail(502, apiError("GITHUB_UNAVAILABLE", "GitHub request failed.")));
    await user.click(screen.getByRole("button", { name: /Refresh/ }));
    expect(await screen.findByText("GitHub is not responding. Wait a moment, then try again.")).toBeInTheDocument();
    expect(await findRows()).toHaveLength(3);
  });

  it("searches by name, owner and description", async () => {
    const { user, location } = renderApp("/repositories");
    await findRows();

    await user.type(searchBox(), "billing");
    expect(await findRows()).toHaveLength(1);
    expect(screen.getByText("1 of 3 repositories")).toBeInTheDocument();
    expect(location()).toBe("/repositories?q=billing");

    await user.clear(searchBox());
    await user.type(searchBox(), "ACME");
    expect(await findRows()).toHaveLength(2);

    await user.clear(searchBox());
    await user.type(searchBox(), "invoices");
    expect(screen.getByRole("link", { name: "globex/billing-api" })).toBeInTheDocument();
    expect(await findRows()).toHaveLength(1);
  });

  it("filters by visibility and clears filters when nothing matches", async () => {
    const { user } = renderApp("/repositories");
    await findRows();

    const chooseFilter = (name: string) =>
      user.click(screen.getByText(name, { selector: ".ant-segmented-item-label" }));

    await chooseFilter("Private");
    expect(await findRows()).toHaveLength(1);
    expect(screen.getByRole("link", { name: "globex/billing-api" })).toBeInTheDocument();

    await chooseFilter("Public");
    expect(await findRows()).toHaveLength(2);

    await user.type(searchBox(), "billing");
    expect(screen.getByText("No matching repositories")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await findRows()).toHaveLength(3);
    expect(searchBox()).toHaveValue("");
  });

  it("requests a different sort order from the API", async () => {
    const { user } = renderApp("/repositories");
    await findRows();

    await user.click(screen.getByRole("combobox", { name: "Sort repositories" }));
    await user.click(await screen.findByTitle("Name (A–Z)"));
    await waitFor(() => expect(server.requestsTo(REPOS).at(-1)?.params.sort).toBe("full_name"));
  });

  it("paginates long lists and searches across all pages", async () => {
    const many = Array.from({ length: 25 }, (_, index) =>
      makeRepository({ id: index + 1, name: `service-${index + 1}` }),
    );
    server.on(REPOS, ok(paginated(many)));
    const { user } = renderApp("/repositories");

    expect(await findRows()).toHaveLength(20);
    await user.click(screen.getByRole("button", { name: /Next/ }));
    expect(await findRows()).toHaveLength(5);
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();

    await user.type(searchBox(), "service-1");
    expect(await findRows()).toHaveLength(11);
  });

  it("notes when only part of the repository list was loaded", async () => {
    server.on(REPOS, ({ params }) =>
      ok(paginated([makeRepository({ id: Number(params.page) })], { hasNextPage: true })),
    );
    renderApp("/repositories");
    expect(await screen.findByText(/Showing the first 10 repositories/)).toBeInTheDocument();
  });

  it("navigates from a repository to its pull requests and back", async () => {
    server.on(`${REPOS}/globex/billing-api/pulls`, ok(paginated([makePullRequest()])));
    const { user, location } = renderApp("/repositories");
    await findRows();

    await user.type(searchBox(), "globex");
    await user.click(
      screen.getByRole("button", { name: "View pull requests for globex/billing-api" }),
    );

    expect(location()).toBe("/pull-requests/globex/billing-api");
    expect(await screen.findByText("Add checkout validation")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Pull Requests/ })).toHaveClass(
      "ant-menu-item-selected",
    );

    const breadcrumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(breadcrumbs).toHaveTextContent("globex/billing-api");
    await user.click(within(breadcrumbs).getByRole("link", { name: "Repositories" }));
    expect(location()).toBe("/repositories");
    expect(await findRows()).toHaveLength(3);
  });

  it("links the repository name to its pull requests", async () => {
    renderApp("/repositories");
    expect(await screen.findByRole("link", { name: "acme/web-app" })).toHaveAttribute(
      "href",
      "/pull-requests/acme/web-app",
    );
  });
});
