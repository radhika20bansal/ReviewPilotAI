import { useQuery } from "@tanstack/react-query";
import { getDashboardOverview, getDashboardRecentReviews } from "../services/dashboard.service";
import type { DashboardOverview, DashboardRecentReview } from "../types/dashboard";
import { isReviewActive } from "../utils/review";

export const DASHBOARD_POLL_INTERVAL_MS = 5_000;
const DASHBOARD_STALE_TIME_MS = 15_000;

export const dashboardQueryKeys = {
  all: ["dashboard"] as const,
  overview: ["dashboard", "overview"] as const,
  recentReviews: ["dashboard", "recent-reviews"] as const,
};

const hasActiveOverviewWork = (overview: DashboardOverview | undefined): boolean =>
  overview !== undefined && (overview.reviews.pending > 0 || overview.reviews.running > 0);

const hasActiveRecentReviews = (reviews: DashboardRecentReview[] | undefined): boolean =>
  reviews?.some((review) => isReviewActive(review.status)) ?? false;

export function useDashboardOverview() {
  return useQuery({
    queryKey: dashboardQueryKeys.overview,
    queryFn: ({ signal }) => getDashboardOverview(signal),
    retry: false,
    staleTime: DASHBOARD_STALE_TIME_MS,
    refetchInterval: ({ state }) =>
      state.status === "error" || !hasActiveOverviewWork(state.data) ? false : DASHBOARD_POLL_INTERVAL_MS,
    refetchIntervalInBackground: false,
  });
}

export function useDashboardRecentReviews() {
  return useQuery({
    queryKey: dashboardQueryKeys.recentReviews,
    queryFn: ({ signal }) => getDashboardRecentReviews(signal),
    retry: false,
    staleTime: DASHBOARD_STALE_TIME_MS,
    refetchInterval: ({ state }) =>
      state.status === "error" || !hasActiveRecentReviews(state.data) ? false : DASHBOARD_POLL_INTERVAL_MS,
    refetchIntervalInBackground: false,
  });
}
