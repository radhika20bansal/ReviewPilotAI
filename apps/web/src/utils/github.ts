import {
  MAX_PAGE,
  MAX_PULL_NUMBER,
  type DraftFilter,
  type GitHubPullRequestSummary,
  type GitHubRepository,
  type PullRequestStatus,
  type VisibilityFilter,
} from "../types/github";

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatDate(value: string | null | undefined, withTime = false): string | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return (withTime ? dateTimeFormatter : dateFormatter).format(date);
}

export const pluralize = (count: number, singular: string, plural = `${singular}s`): string =>
  `${count} ${count === 1 ? singular : plural}`;

export function parsePositiveInt(value: string | null | undefined, max: number): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) {
    return null;
  }
  const parsed = Number(value);
  return parsed <= max ? parsed : null;
}

export const parsePage = (value: string | null): number => parsePositiveInt(value, MAX_PAGE) ?? 1;

export const parsePullNumber = (value: string | undefined): number | null =>
  parsePositiveInt(value, MAX_PULL_NUMBER);

export function parseOption<T extends string>(
  value: string | null,
  options: readonly T[],
  fallback: T,
): T {
  return options.find((option) => option === value) ?? fallback;
}

export const safeExternalUrl = (value: string): string | undefined =>
  /^https?:\/\//i.test(value) ? value : undefined;

const normalize = (search: string): string => search.trim().toLowerCase();

const matches = (term: string, fields: (string | null | undefined)[]): boolean =>
  term === "" || fields.some((field) => field?.toLowerCase().includes(term));

export function filterRepositories(
  repositories: GitHubRepository[],
  { search, visibility }: { search: string; visibility: VisibilityFilter },
): GitHubRepository[] {
  const term = normalize(search);
  return repositories.filter((repository) => {
    if (visibility !== "all" && repository.isPrivate !== (visibility === "private")) {
      return false;
    }
    return matches(term, [repository.fullName, repository.description, repository.language]);
  });
}

export function filterPullRequests(
  pullRequests: GitHubPullRequestSummary[],
  { search, draft }: { search: string; draft: DraftFilter },
): GitHubPullRequestSummary[] {
  const term = normalize(search);
  return pullRequests.filter((pullRequest) => {
    if (draft !== "all" && pullRequest.draft !== (draft === "draft")) {
      return false;
    }
    return matches(term, [
      `#${pullRequest.number}`,
      pullRequest.title,
      pullRequest.author?.login,
      pullRequest.headRef,
      pullRequest.baseRef,
    ]);
  });
}

export function getPullRequestStatus(
  pullRequest: Pick<GitHubPullRequestSummary, "state" | "draft"> & { merged?: boolean },
): PullRequestStatus {
  if (pullRequest.merged) {
    return "merged";
  }
  if (pullRequest.state === "closed") {
    return "closed";
  }
  return pullRequest.draft ? "draft" : "open";
}
