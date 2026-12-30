import type {
  GitHubPullRequestDetails,
  GitHubPullRequestSummary,
  GitHubRepository,
  PaginatedResponse,
} from "@reviewpilot/shared";
import { beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import {
  apiError,
  makePullRequest,
  makePullRequestDetails,
  makeRepository,
  paginated,
} from "../../test/fixtures";
import { fail, mockApi, ok } from "../../test/mock-api";
import type { ListRepositoriesParams, RepositoryCollection } from "../../types/github";
import { ApiClientError } from "../api-error";
import {
  MAX_REPOSITORY_PAGES,
  getPullRequest,
  listAllRepositories,
  listOpenPullRequests,
  listRepositories,
} from "../github.service";
import { getHealth } from "../health.service";

const REPOS = "/api/github/repos";
const PULLS = "/api/github/repos/acme/web-app/pulls";
const repoParams = { owner: "acme", repo: "web-app" };
const listParams: ListRepositoriesParams = { page: 2, perPage: 10, sort: "full_name" };

let server: ReturnType<typeof mockApi>;

beforeEach(() => {
  server = mockApi();
});

async function captureError(promise: Promise<unknown>): Promise<ApiClientError> {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiClientError);
  return error as ApiClientError;
}

describe("github service types", () => {
  it("returns the shared API contracts", () => {
    expectTypeOf(listRepositories).returns.resolves.toEqualTypeOf<
      PaginatedResponse<GitHubRepository>
    >();
    expectTypeOf(listAllRepositories).returns.resolves.toEqualTypeOf<RepositoryCollection>();
    expectTypeOf(listOpenPullRequests).returns.resolves.toEqualTypeOf<
      PaginatedResponse<GitHubPullRequestSummary>
    >();
    expectTypeOf(getPullRequest).returns.resolves.toEqualTypeOf<GitHubPullRequestDetails>();
    expectTypeOf(getPullRequest).parameter(0).toHaveProperty("pullNumber").toEqualTypeOf<number>();
    // @ts-expect-error unsupported sort values are rejected at compile time
    const invalid: ListRepositoriesParams = { page: 1, perPage: 10, sort: "stars" };
    expect(invalid.sort).toBe("stars");
  });
});

describe("listRepositories", () => {
  it("sends pagination and sort and returns the paginated response", async () => {
    const body = paginated([makeRepository()], { page: 2, perPage: 10, hasNextPage: true });
    server.on(REPOS, ok(body));

    await expect(listRepositories(listParams)).resolves.toEqual(body);
    expect(server.requestsTo(REPOS)[0]?.params).toEqual(listParams);
  });

  it.each([
    ["a bare array", [makeRepository()]],
    ["a missing pagination block", { data: [] }],
    ["a malformed repository", paginated([{ id: 1, name: "broken" }])],
    ["a wrong field type", paginated([{ ...makeRepository(), isPrivate: "yes" }])],
  ])("rejects %s as an invalid response", async (_label, body) => {
    server.on(REPOS, ok(body));
    expect((await captureError(listRepositories(listParams))).code).toBe("INVALID_RESPONSE");
  });

  it("maps API errors to ApiClientError", async () => {
    server.on(REPOS, fail(429, apiError("GITHUB_RATE_LIMITED", "Slow down.")));
    const error = await captureError(listRepositories(listParams));
    expect(error).toMatchObject({ status: 429, code: "GITHUB_RATE_LIMITED", message: "Slow down." });
  });

  it("maps network failures to ApiClientError", async () => {
    server.on(REPOS, "network-error");
    const error = await captureError(listRepositories(listParams));
    expect(error).toMatchObject({ status: null, code: "NETWORK_ERROR" });
  });
});

describe("listAllRepositories", () => {
  it("follows pages and removes duplicates", async () => {
    const first = makeRepository({ id: 1, name: "one" });
    const second = makeRepository({ id: 2, name: "two" });
    server.on(REPOS, ({ params }) =>
      params.page === 1
        ? ok(paginated([first], { hasNextPage: true }))
        : ok(paginated([first, second], { page: 2 })),
    );

    await expect(listAllRepositories("pushed")).resolves.toEqual({
      repositories: [first, second],
      truncated: false,
    });
    expect(server.requestsTo(REPOS).map((request) => request.params)).toEqual([
      { page: 1, perPage: 100, sort: "pushed" },
      { page: 2, perPage: 100, sort: "pushed" },
    ]);
  });

  it("stops at the page limit and reports truncation", async () => {
    server.on(REPOS, ({ params }) =>
      ok(paginated([makeRepository({ id: Number(params.page) })], { hasNextPage: true })),
    );
    const result = await listAllRepositories("updated");
    expect(result.truncated).toBe(true);
    expect(result.repositories).toHaveLength(MAX_REPOSITORY_PAGES);
  });
});

describe("listOpenPullRequests", () => {
  it("requests the repository's pull requests with pagination", async () => {
    const body = paginated([makePullRequest(), makePullRequest({ number: 7, author: null })]);
    server.on(PULLS, ok(body));

    await expect(listOpenPullRequests(repoParams, { page: 1, perPage: 20 })).resolves.toEqual(body);
    expect(server.requestsTo(PULLS)[0]?.params).toEqual({ page: 1, perPage: 20 });
  });

  it("encodes path segments", async () => {
    await captureError(
      listOpenPullRequests({ owner: "a/b", repo: "c d" }, { page: 1, perPage: 20 }),
    );
    expect(server.requests[0]?.url).toBe("/api/github/repos/a%2Fb/c%20d/pulls");
  });

  it("rejects an unknown pull request state", async () => {
    server.on(PULLS, ok(paginated([{ ...makePullRequest(), state: "merged" }])));
    const error = await captureError(listOpenPullRequests(repoParams, { page: 1, perPage: 20 }));
    expect(error.code).toBe("INVALID_RESPONSE");
  });
});

describe("getPullRequest", () => {
  const params = { ...repoParams, pullNumber: 42 };

  it("unwraps the data envelope", async () => {
    const details = makePullRequestDetails({ mergeable: null, body: null });
    server.on(`${PULLS}/42`, ok({ data: details }));
    await expect(getPullRequest(params)).resolves.toEqual(details);
  });

  it.each([
    ["a missing envelope", makePullRequestDetails()],
    ["a summary without details", { data: makePullRequest() }],
  ])("rejects %s", async (_label, body) => {
    server.on(`${PULLS}/42`, ok(body));
    expect((await captureError(getPullRequest(params))).code).toBe("INVALID_RESPONSE");
  });
});

describe("getHealth", () => {
  it("still reads the health endpoint", async () => {
    await expect(getHealth()).resolves.toMatchObject({ status: "ok", service: "reviewpilot-api" });
  });
});
