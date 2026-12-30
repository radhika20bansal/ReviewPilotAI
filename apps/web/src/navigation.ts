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
