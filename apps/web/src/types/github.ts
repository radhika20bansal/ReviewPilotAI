import type {
  GitHubPullRequestDetails,
  GitHubPullRequestSummary,
  GitHubRepository,
  GitHubUser,
  Pagination,
} from "@reviewpilot/shared";

export type {
  GitHubPullRequestDetails,
  GitHubPullRequestSummary,
  GitHubRepository,
  GitHubUser,
  Pagination,
};

// Mirrors the limits enforced by the API (apps/api/src/config/limits.ts).
export const MAX_PAGE = 10_000;
export const MAX_PER_PAGE = 100;
export const MAX_PULL_NUMBER = 2_147_483_647;

export const REPOSITORY_SORTS = ["updated", "pushed", "created", "full_name"] as const;
export type RepositorySort = (typeof REPOSITORY_SORTS)[number];

export type RepositoryParams = {
  owner: string;
  repo: string;
};

export type PullRequestParams = RepositoryParams & {
  pullNumber: number;
};

export type PaginationParams = {
  page: number;
  perPage: number;
};

export type ListRepositoriesParams = PaginationParams & {
  sort: RepositorySort;
};

// Repositories gathered across API pages so search can cover more than one page.
export type RepositoryCollection = {
  repositories: GitHubRepository[];
  // True when the API has more repositories beyond the client-side fetch limit.
  truncated: boolean;
};

export type VisibilityFilter = "all" | "public" | "private";
export type DraftFilter = "all" | "ready" | "draft";
export type PullRequestStatus = "open" | "draft" | "closed" | "merged";
