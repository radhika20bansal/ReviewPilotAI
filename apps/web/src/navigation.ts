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

// Resolves nested routes to the sidebar section they belong to.
export const getActiveRoute = (path: string): AppRoutePath | undefined => {
  if (isAppRoutePath(path)) {
    return path;
  }

  const isPullRequestRoute = Object.values(PULL_REQUEST_ROUTES).some((pattern) =>
    matchPath(pattern, path),
  );
  return isPullRequestRoute ? APP_ROUTES.pullRequests : undefined;
};
