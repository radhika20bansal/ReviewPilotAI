import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import {
  getReview,
  getReviewFindings,
  listRecentReviews,
  listReviewHistory,
  startReview,
} from "../services/review.service";
import type { GitHubPullRequestDetails, PaginationParams, PullRequestParams } from "../types/github";
import type { ExecutionStatus, StoredReview } from "../types/review";
import {
  REVIEW_POLL_INTERVAL_MS,
  findConflictingReview,
  isReviewActive,
  reviewPollInterval,
  reviewPullRequestParams,
} from "../utils/review";
import { describeStartReviewError } from "../utils/review-errors";
import { dashboardQueryKeys } from "./useDashboard";
import { githubQueryKeys } from "./useGitHub";

const pullRequestKey = ({ owner, repo, pullNumber }: PullRequestParams) =>
  [owner.toLowerCase(), repo.toLowerCase(), pullNumber] as const;

export const reviewQueryKeys = {
  all: ["reviews"] as const,
  detail: (reviewId: number) => ["reviews", "detail", reviewId] as const,
  findings: (reviewId: number) => ["reviews", "findings", reviewId] as const,
  conflict: (params: PullRequestParams, headSha: string) =>
    ["reviews", "conflict", ...pullRequestKey(params), headSha] as const,
  history: (params: PullRequestParams, { page, perPage }: PaginationParams) =>
    ["reviews", "history", ...pullRequestKey(params), page, perPage] as const,
  start: (params: PullRequestParams) => ["reviews", "start", ...pullRequestKey(params)] as const,
};

type CachedReview = { state: { data: StoredReview | undefined } };

const isActive = ({ state }: CachedReview): boolean =>
  state.data !== undefined && isReviewActive(state.data.status);

export function useReview(reviewId: number) {
  const queryClient = useQueryClient();
  const wasActive = useRef(false);
  const query = useQuery({
    queryKey: reviewQueryKeys.detail(reviewId),
    queryFn: ({ signal }) => getReview(reviewId, signal),
    retry: false,
    // Finished reviews never change, and a just-created review is already in the cache.
    staleTime: (cached) => (isActive(cached) ? REVIEW_POLL_INTERVAL_MS : Infinity),
    // Polling pauses after a failed request until the user retries.
    refetchInterval: ({ state }) =>
      state.status === "error" ? false : reviewPollInterval(state.data, state.dataUpdateCount),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: isActive,
    refetchOnReconnect: isActive,
  });

  useEffect(() => {
    const status = query.data?.status;
    const active = status !== undefined && isReviewActive(status);
    if (wasActive.current && status !== undefined && !active) {
      void queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.all });
    }
    wasActive.current = active;
  }, [query.data?.status, queryClient]);

  return query;
}

export function useReviewFindings(reviewId: number, status: ExecutionStatus | undefined) {
  const active = status !== undefined && isReviewActive(status);

  return useQuery({
    queryKey: reviewQueryKeys.findings(reviewId),
    queryFn: ({ signal }) => getReviewFindings(reviewId, signal),
    enabled: status !== undefined,
    retry: false,
    // Finished reviews never change. Active reviews can persist findings as agents complete.
    staleTime: active ? REVIEW_POLL_INTERVAL_MS : Infinity,
    refetchInterval: ({ state }) =>
      state.status === "error" || !active
        ? false
        : reviewPollInterval({ status: "RUNNING" }, state.dataUpdateCount),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: active,
    refetchOnReconnect: active,
  });
}

export function useStartReview(params: PullRequestParams) {
  const queryClient = useQueryClient();
  const mutationKey = reviewQueryKeys.start(params);
  // Covers a request started before the user navigated away and came back.
  const inFlight = useIsMutating({ mutationKey, exact: true }) > 0;

  const mutation = useMutation({
    mutationKey,
    mutationFn: () => startReview(params),
    // Repeating this request can create a duplicate review, so retries are always manual.
    retry: false,
    // Fail immediately when offline instead of sending the request later without warning.
    networkMode: "always",
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.all });
    },
    onSuccess: (review) => {
      queryClient.setQueryData(reviewQueryKeys.detail(review.id), review);

      const canonical = reviewPullRequestParams(review);
      const sourceKey = githubQueryKeys.pullRequest(params);
      const targetKey = githubQueryKeys.pullRequest(canonical);
      const cached = queryClient.getQueryState<GitHubPullRequestDetails>(sourceKey);
      if (cached?.data && cached.data.headSha !== review.headSha) {
        void queryClient.invalidateQueries({ queryKey: sourceKey, refetchType: "none" });
        void queryClient.invalidateQueries({ queryKey: targetKey, refetchType: "none" });
      } else if (cached?.data && !queryClient.getQueryData(targetKey)) {
        queryClient.setQueryData(targetKey, cached.data, { updatedAt: cached.dataUpdatedAt });
      }
    },
    onError: (error) => {
      if (describeStartReviewError(error).kind === "stale") {
        void queryClient.invalidateQueries({ queryKey: githubQueryKeys.pullRequest(params) });
      }
    },
  });

  return {
    ...mutation,
    isSubmitting: mutation.isPending || inFlight,
    isInFlight: () => queryClient.isMutating({ mutationKey, exact: true }) > 0,
  };
}

export function useReviewHistory(params: PullRequestParams, pagination: PaginationParams) {
  return useQuery({
    queryKey: reviewQueryKeys.history(params, pagination),
    queryFn: ({ signal }) => listReviewHistory(params, pagination, signal),
    retry: false,
    staleTime: 15_000,
  });
}

export function useConflictingReview(params: PullRequestParams, headSha: string, enabled: boolean) {
  return useQuery({
    queryKey: reviewQueryKeys.conflict(params, headSha),
    queryFn: async ({ signal }) => findConflictingReview(await listRecentReviews(params, signal), headSha),
    enabled,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
}
