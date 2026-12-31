import { matchPath } from "react-router-dom";
import type { PullRequestParams, RepositoryParams } from "./types/github";

export const APP_ROUTES = {
  dashboard: "/",
  repositories: "/repositories",
  pullRequests: "/pull-requests",
  reviewHistory: "/reviews",
  settings: "/settings",
} as const;

export type AppRoutePath = (typeof APP_ROUTES)[keyof typeof APP_ROUTES];

export const PAGE_TITLES: Record<AppRoutePath, string> = {
  [APP_ROUTES.dashboard]: "Dashboard",
  [APP_ROUTES.repositories]: "Repositories",
  [APP_ROUTES.pullRequests]: "Pull Requests",
  [APP_ROUTES.reviewHistory]: "Review History",
  [APP_ROUTES.settings]: "Settings",
};

export const isAppRoutePath = (path: string): path is AppRoutePath =>
  Object.values(APP_ROUTES).includes(path as AppRoutePath);

export const PULL_REQUEST_ROUTES = {
  list: `${APP_ROUTES.pullRequests}/:owner/:repo`,
  details: `${APP_ROUTES.pullRequests}/:owner/:repo/:pullNumber`,
} as const;

export const pullRequestsPath = ({ owner, repo }: RepositoryParams): string =>
  `${APP_ROUTES.pullRequests}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

export const pullRequestDetailsPath = (params: PullRequestParams): string =>
  `${pullRequestsPath(params)}/${params.pullNumber}`;

export const REVIEW_ROUTES = {
  details: `${APP_ROUTES.reviewHistory}/:reviewId`,
  repository: `${APP_ROUTES.reviewHistory}/repos/:owner/:repo`,
  history: `${APP_ROUTES.reviewHistory}/repos/:owner/:repo/pulls/:pullNumber`,
  compare: `${APP_ROUTES.reviewHistory}/compare/:leftId/:rightId`,
} as const;

export const reviewDetailsPath = (reviewId: number): string =>
  `${APP_ROUTES.reviewHistory}/${reviewId}`;

export const reviewRepositoryPath = ({ owner, repo }: RepositoryParams): string =>
  `${APP_ROUTES.reviewHistory}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

export const reviewHistoryPath = ({ owner, repo, pullNumber }: PullRequestParams): string =>
  `${reviewRepositoryPath({ owner, repo })}/pulls/${pullNumber}`;

export const reviewComparePath = (leftId: number, rightId: number): string =>
  `${APP_ROUTES.reviewHistory}/compare/${leftId}/${rightId}`;

const isReviewDetailsPath = (path: string): boolean => {
  const reviewId = matchPath(REVIEW_ROUTES.details, path)?.params.reviewId;
  return Boolean(reviewId && /^[1-9]\d*$/.test(reviewId));
};
const isReviewHistoryPath = (path: string): boolean =>
  matchPath(REVIEW_ROUTES.repository, path) !== null ||
  matchPath(REVIEW_ROUTES.history, path) !== null ||
  matchPath(REVIEW_ROUTES.compare, path) !== null;

// Resolves nested routes to the sidebar section they belong to.
export const getActiveRoute = (path: string): AppRoutePath | undefined => {
  if (isAppRoutePath(path)) {
    return path;
  }

  if (isReviewDetailsPath(path) || isReviewHistoryPath(path)) {
    return APP_ROUTES.reviewHistory;
  }

  const isPullRequestRoute = Object.values(PULL_REQUEST_ROUTES).some((pattern) =>
    matchPath(pattern, path),
  );
  return isPullRequestRoute ? APP_ROUTES.pullRequests : undefined;
};

export const getPageTitle = (path: string): string => {
  if (matchPath(REVIEW_ROUTES.compare, path)) {
    return "Review Comparison";
  }
  if (isReviewDetailsPath(path)) {
    return "Review Details";
  }
  const route = getActiveRoute(path);
  return route ? PAGE_TITLES[route] : "Page not found";
};
