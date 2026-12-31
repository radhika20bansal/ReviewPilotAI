import { describe, expect, it } from "vitest";
import { getActiveRoute, pullRequestDetailsPath, pullRequestsPath } from "../../navigation";
import { ApiClientError } from "../../services/api-error";
import { makePullRequest, makeRepository } from "../../test/fixtures";
import { describeGitHubLoadError } from "../github-errors";
import {
  filterPullRequests,
  filterRepositories,
  formatDate,
  getPullRequestStatus,
  parsePage,
  parsePullNumber,
  safeExternalUrl,
} from "../github";

describe("navigation", () => {
  it("builds pull request paths", () => {
    expect(pullRequestsPath({ owner: "acme", repo: "web.app" })).toBe("/pull-requests/acme/web.app");
    expect(pullRequestDetailsPath({ owner: "acme", repo: "web", pullNumber: 3 })).toBe(
      "/pull-requests/acme/web/3",
    );
  });

  it("maps nested routes to their sidebar section", () => {
    expect(getActiveRoute("/")).toBe("/");
    expect(getActiveRoute("/pull-requests/acme/web")).toBe("/pull-requests");
    expect(getActiveRoute("/pull-requests/acme/web/3")).toBe("/pull-requests");
    expect(getActiveRoute("/pull-requests/acme")).toBeUndefined();
    expect(getActiveRoute("/unknown")).toBeUndefined();
  });
});

describe("github utils", () => {
  it("parses route and query numbers", () => {
    expect(parsePage("3")).toBe(3);
    expect(parsePage("0")).toBe(1);
    expect(parsePage("abc")).toBe(1);
    expect(parsePage("10001")).toBe(1);
    expect(parsePage(null)).toBe(1);
    expect(parsePullNumber("12")).toBe(12);
    expect(parsePullNumber("01")).toBeNull();
  });

  it("formats valid dates only", () => {
    expect(formatDate("2026-12-15T12:00:00Z")).toContain("2026");
    expect(formatDate("nope")).toBeNull();
    expect(formatDate(null)).toBeNull();
  });

  it("only allows http(s) external links", () => {
    expect(safeExternalUrl("https://github.com/acme")).toBe("https://github.com/acme");
    expect(safeExternalUrl("javascript:alert(1)")).toBeUndefined();
  });

  it("derives pull request status", () => {
    expect(getPullRequestStatus({ state: "open", draft: false })).toBe("open");
    expect(getPullRequestStatus({ state: "open", draft: true })).toBe("draft");
    expect(getPullRequestStatus({ state: "closed", draft: true })).toBe("closed");
    expect(getPullRequestStatus({ state: "closed", draft: false, merged: true })).toBe("merged");
  });

  it("filters repositories case-insensitively", () => {
    const repos = [
      makeRepository({ id: 1, name: "Alpha", description: null, language: null }),
      makeRepository({ id: 2, name: "beta", isPrivate: true, language: "Go" }),
    ];
    expect(filterRepositories(repos, { search: "  ALPHA ", visibility: "all" })).toEqual([repos[0]]);
    expect(filterRepositories(repos, { search: "go", visibility: "private" })).toEqual([repos[1]]);
    expect(filterRepositories(repos, { search: "go", visibility: "public" })).toEqual([]);
  });

  it("filters pull requests by number and draft state", () => {
    const pulls = [makePullRequest({ number: 5 }), makePullRequest({ number: 9, draft: true })];
    expect(filterPullRequests(pulls, { search: "#9", draft: "all" })).toEqual([pulls[1]]);
    expect(filterPullRequests(pulls, { search: "", draft: "ready" })).toEqual([pulls[0]]);
  });
});

describe("describeGitHubLoadError", () => {
  it("explains rate limits, timeouts and GitHub outages", () => {
    expect(
      describeGitHubLoadError(
        new ApiClientError("GitHub API rate limit exceeded.", { status: 429, code: "GITHUB_RATE_LIMITED" }),
      ).message,
    ).toMatch(/limiting requests/);
    expect(
      describeGitHubLoadError(new ApiClientError("timeout", { status: null, code: "TIMEOUT_ERROR" })).message,
    ).toMatch(/too long/);
    expect(
      describeGitHubLoadError(
        new ApiClientError("GitHub request failed.", { status: 502, code: "GITHUB_UNAVAILABLE" }),
      ).message,
    ).toMatch(/not responding/);
  });
});
