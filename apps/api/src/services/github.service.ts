import { Octokit, type RestEndpointMethodTypes } from "@octokit/rest";
import type {
  GitHubPullRequestDetails,
  GitHubPullRequestFile,
  GitHubPullRequestSummary,
  GitHubRepository,
  GitHubUser,
  PaginatedResponse,
} from "@reviewpilot/shared";
import { env } from "../config/env.js";
import type {
  ListRepositoriesQuery,
  PaginationQuery,
  PullRequestParams,
  RepoParams,
} from "../schemas/github.schema.js";

type RawRepository =
  RestEndpointMethodTypes["repos"]["listForAuthenticatedUser"]["response"]["data"][number];
type RawRepositoryDetails = RestEndpointMethodTypes["repos"]["get"]["response"]["data"];
type RawPullRequestListItem =
  RestEndpointMethodTypes["pulls"]["list"]["response"]["data"][number];
type RawPullRequest = RestEndpointMethodTypes["pulls"]["get"]["response"]["data"];
type RawPullRequestFile =
  RestEndpointMethodTypes["pulls"]["listFiles"]["response"]["data"][number];

const octokit = new Octokit({
  auth: env.githubToken,
  userAgent: "reviewpilot-api",
});

const hasNextPage = (linkHeader: string | undefined): boolean =>
  linkHeader?.includes('rel="next"') ?? false;

const toAccount = (user: NonNullable<RawPullRequestListItem["user"]>): GitHubUser => ({
  id: user.id,
  login: user.login,
  type: user.type,
  avatarUrl: user.avatar_url,
  htmlUrl: user.html_url,
});

const toUser = (user: RawPullRequestListItem["user"]): GitHubUser | null =>
  user ? toAccount(user) : null;

const toRepository = (repo: RawRepository | RawRepositoryDetails): GitHubRepository => ({
  id: repo.id,
  name: repo.name,
  fullName: repo.full_name,
  owner: repo.owner.login,
  ownerAccount: toAccount(repo.owner),
  isPrivate: repo.private,
  description: repo.description,
  defaultBranch: repo.default_branch,
  language: repo.language,
  htmlUrl: repo.html_url,
  updatedAt: repo.updated_at,
});

const toPullRequestSummary = (
  pr: RawPullRequestListItem | RawPullRequest,
): GitHubPullRequestSummary => ({
  id: pr.id,
  number: pr.number,
  title: pr.title,
  state: pr.state === "open" ? "open" : "closed",
  draft: pr.draft ?? false,
  author: toUser(pr.user),
  headRef: pr.head.ref,
  baseRef: pr.base.ref,
  htmlUrl: pr.html_url,
  createdAt: pr.created_at,
  updatedAt: pr.updated_at,
});

const toPullRequestFile = (file: RawPullRequestFile): GitHubPullRequestFile => ({
  sha: file.sha ?? null,
  filename: file.filename,
  previousFilename: file.previous_filename ?? null,
  status: file.status,
  additions: file.additions,
  deletions: file.deletions,
  changes: file.changes,
  patch: file.patch ?? null,
  blobUrl: file.blob_url,
});

export const listRepositories = async ({
  page,
  perPage,
  sort,
}: ListRepositoriesQuery): Promise<PaginatedResponse<GitHubRepository>> => {
  const response = await octokit.rest.repos.listForAuthenticatedUser({
    page,
    per_page: perPage,
    sort,
  });

  return {
    data: response.data.map(toRepository),
    pagination: { page, perPage, hasNextPage: hasNextPage(response.headers.link) },
  };
};

export const getRepository = async ({ owner, repo }: RepoParams): Promise<GitHubRepository> => {
  const { data } = await octokit.rest.repos.get({ owner, repo });

  return toRepository(data);
};

export const listOpenPullRequests = async (
  { owner, repo }: RepoParams,
  { page, perPage }: PaginationQuery,
): Promise<PaginatedResponse<GitHubPullRequestSummary>> => {
  const response = await octokit.rest.pulls.list({
    owner,
    repo,
    state: "open",
    page,
    per_page: perPage,
  });

  return {
    data: response.data.map(toPullRequestSummary),
    pagination: { page, perPage, hasNextPage: hasNextPage(response.headers.link) },
  };
};

export const getPullRequest = async ({
  owner,
  repo,
  pullNumber,
}: PullRequestParams): Promise<GitHubPullRequestDetails> => {
  const { data: pr } = await octokit.rest.pulls.get({
    owner,
    repo,
    pull_number: pullNumber,
  });

  return {
    ...toPullRequestSummary(pr),
    body: pr.body,
    merged: pr.merged,
    mergeable: pr.mergeable,
    headSha: pr.head.sha,
    baseSha: pr.base.sha,
    labels: pr.labels.map((label) => label.name),
    commits: pr.commits,
    additions: pr.additions,
    deletions: pr.deletions,
    changedFiles: pr.changed_files,
  };
};

// GitHub caps this endpoint at 3000 files per pull request.
export const listPullRequestFiles = async ({
  owner,
  repo,
  pullNumber,
}: PullRequestParams): Promise<GitHubPullRequestFile[]> => {
  const files = await octokit.paginate(octokit.rest.pulls.listFiles, {
    owner,
    repo,
    pull_number: pullNumber,
    per_page: 100,
  });

  return files.map(toPullRequestFile);
};
