import type { ApiErrorCode, ApiErrorResponse, PaginatedResponse } from "../types/api";
import type {
  GitHubPullRequestDetails,
  GitHubPullRequestSummary,
  GitHubRepository,
  GitHubUser,
  Pagination,
} from "../types/github";

export const makeUser = (login = "octocat"): GitHubUser => ({
  id: 1,
  login,
  type: "User",
  avatarUrl: `https://avatars.example.com/${login}`,
  htmlUrl: `https://github.com/${login}`,
});

export function makeRepository(overrides: Partial<GitHubRepository> = {}): GitHubRepository {
  const owner = overrides.owner ?? "acme";
  const name = overrides.name ?? "web-app";
  return {
    id: 100,
    name,
    owner,
    fullName: `${owner}/${name}`,
    ownerAccount: makeUser(owner),
    isPrivate: false,
    description: "Customer facing storefront",
    defaultBranch: "main",
    language: "TypeScript",
    htmlUrl: `https://github.com/${owner}/${name}`,
    updatedAt: "2026-12-01T10:00:00Z",
    ...overrides,
  };
}

export function makePullRequest(
  overrides: Partial<GitHubPullRequestSummary> = {},
): GitHubPullRequestSummary {
  const number = overrides.number ?? 42;
  return {
    id: 1000 + number,
    number,
    title: "Add checkout validation",
    state: "open",
    draft: false,
    author: makeUser("hubot"),
    headRef: "feature/checkout",
    baseRef: "develop",
    htmlUrl: `https://github.com/acme/web-app/pull/${number}`,
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-15T12:00:00Z",
    ...overrides,
  };
}

export const makePullRequestDetails = (
  overrides: Partial<GitHubPullRequestDetails> = {},
): GitHubPullRequestDetails => ({
  ...makePullRequest(),
  body: "Validates the shipping address.",
  merged: false,
  mergeable: true,
  headSha: "abcdef1234567890",
  baseSha: "1234567890abcdef",
  labels: ["enhancement"],
  commits: 3,
  additions: 120,
  deletions: 15,
  changedFiles: 7,
  ...overrides,
});

export const paginated = <T>(
  data: T[],
  pagination: Partial<Pagination> = {},
): PaginatedResponse<T> => ({
  data,
  pagination: { page: 1, perPage: 20, hasNextPage: false, ...pagination },
});

export const apiError = (code: ApiErrorCode, message: string): ApiErrorResponse => ({
  error: { code, message },
});
