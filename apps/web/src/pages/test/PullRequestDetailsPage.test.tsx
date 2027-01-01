import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { apiError, makePullRequestDetails, paginated } from "../../test/fixtures";
import { fail, mockApi, ok } from "../../test/mock-api";
import { renderApp } from "../../test/render";

const PULLS = "/api/github/repos/acme/web-app/pulls";
const ROUTE = "/pull-requests/acme/web-app/42";

let server: ReturnType<typeof mockApi>;

beforeEach(() => {
  server = mockApi();
  server.on("/api/github/repos", ok(paginated([])));
  server.on(PULLS, ok(paginated([])));
  server.on(`${PULLS}/42`, ok({ data: makePullRequestDetails() }));
});

describe("PullRequestDetailsPage", () => {
  it("shows the pull request and the review entry point without starting a review", async () => {
    renderApp(ROUTE);
    expect(screen.getByRole("status", { name: "Loading pull request" })).toBeInTheDocument();

    expect(
      await screen.findByRole("heading", { name: "Add checkout validation #42" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Validates the shipping address.")).toBeInTheDocument();
    expect(screen.getByText("enhancement")).toBeInTheDocument();
    expect(screen.getByText("abcdef1")).toBeInTheDocument();
    expect(screen.getByText("7 changed files")).toBeInTheDocument();
    expect(screen.getByText("No conflicts")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View on GitHub/ })).toHaveAttribute(
      "href",
      "https://github.com/acme/web-app/pull/42",
    );

    expect(screen.getByRole("button", { name: /Start review/ })).toBeEnabled();
    expect(server.requests.some((request) => request.url.startsWith("/api/reviews"))).toBe(false);

    const breadcrumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(breadcrumbs).getByRole("link", { name: "acme/web-app" })).toHaveAttribute(
      "href",
      "/pull-requests/acme/web-app",
    );
  });

  it("handles merged pull requests without a description", async () => {
    server.on(
      `${PULLS}/42`,
      ok({ data: makePullRequestDetails({ state: "closed", merged: true, body: null }) }),
    );
    renderApp(ROUTE);
    expect(await screen.findByText("Merged")).toBeInTheDocument();
    expect(screen.getByText("No description provided.")).toBeInTheDocument();
    expect(screen.queryByText("Merge status")).not.toBeInTheDocument();
  });

  it("treats a description containing only comments as empty", async () => {
    server.on(
      `${PULLS}/42`,
      ok({ data: makePullRequestDetails({ body: "<!-- Describe your change -->\n" }) }),
    );
    renderApp(ROUTE);
    expect(await screen.findByText("No description provided.")).toBeInTheDocument();
  });

  it("recovers from an error on retry", async () => {
    server.on(`${PULLS}/42`, fail(404, apiError("GITHUB_NOT_FOUND", "Pull request not found.")));
    const { user } = renderApp(ROUTE);
    expect(await screen.findByText("Pull request not found.")).toBeInTheDocument();

    server.on(`${PULLS}/42`, ok({ data: makePullRequestDetails() }));
    await user.click(screen.getByRole("button", { name: /Retry/ }));
    expect(await screen.findByText("Validates the shipping address.")).toBeInTheDocument();
  });

  it("rejects an invalid pull request number without calling the API", async () => {
    const { user, location } = renderApp("/pull-requests/acme/web-app/abc");
    expect(screen.getByText("Invalid pull request number")).toBeInTheDocument();
    expect(server.requests.some((request) => request.url.startsWith(PULLS))).toBe(false);

    await user.click(screen.getByRole("button", { name: /Back to pull requests/ }));
    expect(location()).toBe("/pull-requests/acme/web-app");
  });
});

describe("existing routes", () => {
  it("keeps the dashboard health check working", async () => {
    renderApp("/");
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main-content");
    expect(await screen.findByText("Server ok")).toBeInTheDocument();
    expect(await screen.findByText("API connected")).toBeInTheDocument();
  });

  it("renders the review history selector", () => {
    renderApp("/reviews");
    expect(screen.getByText("Select a repository", { selector: "strong" })).toBeInTheDocument();
  });

  it.each([
    ["/settings", "ReviewPilot account details for the signed-in GitHub user."],
    ["/missing", "The page you requested does not exist in ReviewPilot."],
  ])("renders %s", (route, text) => {
    renderApp(route);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});
