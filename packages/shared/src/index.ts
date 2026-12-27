export type HealthResponse = {
  status: "ok";
  service: string;
  timestamp: string;
};

export type ApiResponse<T> = {
  data: T;
};

export type Pagination = {
  page: number;
  perPage: number;
  hasNextPage: boolean;
};

export type PaginatedResponse<T> = {
  data: T[];
  pagination: Pagination;
};

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "GITHUB_UNAUTHORIZED"
  | "GITHUB_FORBIDDEN"
  | "GITHUB_NOT_FOUND"
  | "GITHUB_RATE_LIMITED"
  | "GITHUB_UNPROCESSABLE"
  | "GITHUB_UNAVAILABLE"
  | "INTERNAL_ERROR";

export type ApiErrorResponse = {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: { path: string; message: string }[];
  };
};

export type GitHubUser = {
  login: string;
  avatarUrl: string;
  htmlUrl: string;
};

export type GitHubRepository = {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  isPrivate: boolean;
  description: string | null;
  defaultBranch: string;
  language: string | null;
  htmlUrl: string;
  updatedAt: string | null;
};

export type GitHubPullRequestSummary = {
  number: number;
  title: string;
  state: "open" | "closed";
  draft: boolean;
  author: GitHubUser | null;
  headRef: string;
  baseRef: string;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
};

export type GitHubPullRequestDetails = GitHubPullRequestSummary & {
  body: string | null;
  merged: boolean;
  mergeable: boolean | null;
  headSha: string;
  baseSha: string;
  labels: string[];
  commits: number;
  additions: number;
  deletions: number;
  changedFiles: number;
};

export type GitHubFileStatus =
  | "added"
  | "removed"
  | "modified"
  | "renamed"
  | "copied"
  | "changed"
  | "unchanged";

export type GitHubPullRequestFile = {
  sha: string | null;
  filename: string;
  previousFilename: string | null;
  status: GitHubFileStatus;
  additions: number;
  deletions: number;
  changes: number;
  // GitHub omits the patch for binary files and very large diffs.
  patch: string | null;
  blobUrl: string;
};
