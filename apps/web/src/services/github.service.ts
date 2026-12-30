import { z } from "zod";
import type { PaginatedResponse } from "../types/api";
import {
  MAX_PER_PAGE,
  type GitHubPullRequestDetails,
  type GitHubPullRequestSummary,
  type GitHubRepository,
  type GitHubUser,
  type ListRepositoriesParams,
  type PaginationParams,
  type PullRequestParams,
  type RepositoryCollection,
  type RepositoryParams,
  type RepositorySort,
} from "../types/github";
import { apiGetData, apiGetPaginated } from "./api";
import { toApiClientError } from "./api-error";

// The API has no repository search, so up to this many pages are loaded for client-side filtering.
export const MAX_REPOSITORY_PAGES = 10;

const userSchema: z.ZodType<GitHubUser> = z.object({
  id: z.number(),
  login: z.string(),
  type: z.string(),
  avatarUrl: z.string(),
  htmlUrl: z.string(),
});

const repositorySchema: z.ZodType<GitHubRepository> = z.object({
  id: z.number(),
  name: z.string(),
  fullName: z.string(),
  owner: z.string(),
  ownerAccount: userSchema,
  isPrivate: z.boolean(),
  description: z.string().nullable(),
  defaultBranch: z.string(),
  language: z.string().nullable(),
  htmlUrl: z.string(),
  updatedAt: z.string().nullable(),
});

const pullRequestSummaryShape = {
  id: z.number(),
  number: z.number().int().positive(),
  title: z.string(),
  state: z.enum(["open", "closed"]),
  draft: z.boolean(),
  author: userSchema.nullable(),
  headRef: z.string(),
  baseRef: z.string(),
  htmlUrl: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
};

const pullRequestSummarySchema: z.ZodType<GitHubPullRequestSummary> =
  z.object(pullRequestSummaryShape);

const pullRequestDetailsSchema: z.ZodType<GitHubPullRequestDetails> = z.object({
  ...pullRequestSummaryShape,
  body: z.string().nullable(),
  merged: z.boolean(),
  mergeable: z.boolean().nullable(),
  headSha: z.string(),
  baseSha: z.string(),
  labels: z.array(z.string()),
  commits: z.number(),
  additions: z.number(),
  deletions: z.number(),
  changedFiles: z.number(),
});

const REPOSITORIES_PATH = "/api/github/repos";

const pullRequestsPath = ({ owner, repo }: RepositoryParams): string =>
  `${REPOSITORIES_PATH}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`;

const parseResponse = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw toApiClientError(result.error);
  }
  return result.data;
};

async function getValidatedPage<T>(
  url: string,
  schema: z.ZodType<T>,
  params: PaginationParams | ListRepositoriesParams,
  signal?: AbortSignal,
): Promise<PaginatedResponse<T>> {
  const { data, pagination } = await apiGetPaginated<unknown>(url, { params, signal });
  return { data: parseResponse(z.array(schema), data), pagination };
}

export function listRepositories(
  params: ListRepositoriesParams,
  signal?: AbortSignal,
): Promise<PaginatedResponse<GitHubRepository>> {
  return getValidatedPage(REPOSITORIES_PATH, repositorySchema, params, signal);
}

export async function listAllRepositories(
  sort: RepositorySort,
  signal?: AbortSignal,
): Promise<RepositoryCollection> {
  // Keyed by id because a repository can shift between pages while they are being fetched.
  const repositories = new Map<number, GitHubRepository>();
  let hasNextPage = true;

  for (let page = 1; hasNextPage && page <= MAX_REPOSITORY_PAGES; page += 1) {
    const response = await listRepositories({ page, perPage: MAX_PER_PAGE, sort }, signal);
    for (const repository of response.data) {
      repositories.set(repository.id, repository);
    }
    hasNextPage = response.pagination.hasNextPage;
  }

  return { repositories: [...repositories.values()], truncated: hasNextPage };
}

// The API only lists open pull requests.
export function listOpenPullRequests(
  repository: RepositoryParams,
  params: PaginationParams,
  signal?: AbortSignal,
): Promise<PaginatedResponse<GitHubPullRequestSummary>> {
  return getValidatedPage(pullRequestsPath(repository), pullRequestSummarySchema, params, signal);
}

export async function getPullRequest(
  params: PullRequestParams,
  signal?: AbortSignal,
): Promise<GitHubPullRequestDetails> {
  const data = await apiGetData<unknown>(`${pullRequestsPath(params)}/${params.pullNumber}`, {
    signal,
  });
  return parseResponse(pullRequestDetailsSchema, data);
}
