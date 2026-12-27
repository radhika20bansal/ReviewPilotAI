import type {
  GitHubPullRequestDetails,
  GitHubPullRequestSummary,
  GitHubRepository,
  GitHubUser,
  StoredPullRequest,
  StoredRepository,
} from "@reviewpilot/shared";
import type {
  AccountType,
  PullRequest,
  PullRequestState,
  Repository,
  User,
} from "../generated/prisma/client.js";
import { prisma, type DbClient } from "./database.service.js";

type GitHubPullRequest = GitHubPullRequestSummary | GitHubPullRequestDetails;

// A page of up to 100 records means a few hundred statements; the 5s default is too tight for remote databases.
const TRANSACTION_OPTIONS = { timeout: 15_000 };

const isPullRequestDetails = (pr: GitHubPullRequest): pr is GitHubPullRequestDetails =>
  "headSha" in pr;

const toAccountType = (type: string): AccountType => {
  switch (type) {
    case "Organization":
      return "ORGANIZATION";
    case "Bot":
      return "BOT";
    default:
      return "USER";
  }
};

const toPullRequestState = (pr: GitHubPullRequest): PullRequestState => {
  if (isPullRequestDetails(pr) && pr.merged) return "MERGED";
  return pr.state === "open" ? "OPEN" : "CLOSED";
};

const toStoredRepository = (repo: Repository, owner: string): StoredRepository => ({
  id: repo.id,
  githubId: Number(repo.githubId),
  fullName: repo.fullName,
  owner,
  isPrivate: repo.isPrivate,
  syncedAt: repo.updatedAt.toISOString(),
});

const toStoredPullRequest = (
  pr: PullRequest,
  repositoryFullName: string,
  author: string | null,
): StoredPullRequest => ({
  id: pr.id,
  githubId: Number(pr.githubId),
  repositoryFullName,
  number: pr.number,
  title: pr.title,
  state: pr.state,
  author,
  syncedAt: pr.updatedAt.toISOString(),
});

// Upserts are keyed on a single unique GitHub ID, so Prisma issues INSERT ... ON CONFLICT,
// which is safe against concurrent syncs of the same record.
export const upsertUser = (user: GitHubUser, db: DbClient = prisma): Promise<User> => {
  const data = {
    login: user.login,
    type: toAccountType(user.type),
    avatarUrl: user.avatarUrl,
    htmlUrl: user.htmlUrl,
  };

  return db.user.upsert({
    where: { githubId: BigInt(user.id) },
    create: { githubId: BigInt(user.id), ...data },
    update: data,
  });
};

export const upsertRepository = (
  repo: GitHubRepository,
  ownerId: number,
  db: DbClient = prisma,
): Promise<Repository> => {
  const data = {
    ownerId,
    name: repo.name,
    fullName: repo.fullName,
    description: repo.description,
    isPrivate: repo.isPrivate,
    defaultBranch: repo.defaultBranch,
    language: repo.language,
    htmlUrl: repo.htmlUrl,
    githubUpdatedAt: repo.updatedAt ? new Date(repo.updatedAt) : null,
  };

  return db.repository.upsert({
    where: { githubId: BigInt(repo.id) },
    create: { githubId: BigInt(repo.id), ...data },
    update: data,
  });
};

export const upsertPullRequest = (
  pr: GitHubPullRequest,
  repositoryId: number,
  authorId: number | null,
  db: DbClient = prisma,
): Promise<PullRequest> => {
  // Summaries from the list endpoint leave these undefined, which Prisma skips on update,
  // so a list sync never erases details stored by an earlier single-PR sync.
  const details = isPullRequestDetails(pr)
    ? {
        body: pr.body,
        headSha: pr.headSha,
        baseSha: pr.baseSha,
        additions: pr.additions,
        deletions: pr.deletions,
        changedFiles: pr.changedFiles,
      }
    : {};

  const data = {
    repositoryId,
    authorId,
    number: pr.number,
    title: pr.title,
    state: toPullRequestState(pr),
    draft: pr.draft,
    headRef: pr.headRef,
    baseRef: pr.baseRef,
    htmlUrl: pr.htmlUrl,
    githubCreatedAt: new Date(pr.createdAt),
    githubUpdatedAt: new Date(pr.updatedAt),
    ...details,
  };

  return db.pullRequest.upsert({
    where: { githubId: BigInt(pr.id) },
    create: { githubId: BigInt(pr.id), ...data },
    update: data,
  });
};

// Many records share one owner/author, so each account is upserted once per batch.
const upsertUsers = async (users: GitHubUser[], db: DbClient): Promise<Map<number, User>> => {
  const unique = new Map(users.map((user) => [user.id, user]));
  const saved = new Map<number, User>();

  for (const [githubId, user] of unique) {
    saved.set(githubId, await upsertUser(user, db));
  }

  return saved;
};

export const saveRepositories = (repos: GitHubRepository[]): Promise<StoredRepository[]> =>
  prisma.$transaction(async (tx) => {
    const owners = await upsertUsers(repos.map((repo) => repo.ownerAccount), tx);
    const saved: StoredRepository[] = [];

    for (const repo of repos) {
      const owner = owners.get(repo.ownerAccount.id)!;
      saved.push(toStoredRepository(await upsertRepository(repo, owner.id, tx), owner.login));
    }

    return saved;
  }, TRANSACTION_OPTIONS);

export const savePullRequests = (
  repo: GitHubRepository,
  pullRequests: GitHubPullRequest[],
): Promise<StoredPullRequest[]> =>
  prisma.$transaction(async (tx) => {
    const owner = await upsertUser(repo.ownerAccount, tx);
    const repository = await upsertRepository(repo, owner.id, tx);
    const authors = await upsertUsers(
      pullRequests.flatMap((pr) => (pr.author ? [pr.author] : [])),
      tx,
    );
    const saved: StoredPullRequest[] = [];

    for (const pr of pullRequests) {
      const author = pr.author ? authors.get(pr.author.id)! : null;
      const record = await upsertPullRequest(pr, repository.id, author?.id ?? null, tx);
      saved.push(toStoredPullRequest(record, repository.fullName, author?.login ?? null));
    }

    return saved;
  }, TRANSACTION_OPTIONS);
