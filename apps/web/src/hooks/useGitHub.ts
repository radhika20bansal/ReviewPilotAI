import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import {
  getPullRequest,
  listAllRepositories,
  listOpenPullRequests,
} from "../services/github.service";
import type {
  PaginationParams,
  PullRequestParams,
  RepositoryParams,
  RepositorySort,
} from "../types/github";

const repositoryKey = ({ owner, repo }: RepositoryParams) =>
  ["github", "pulls", owner.toLowerCase(), repo.toLowerCase()] as const;

export const githubQueryKeys = {
  all: ["github"] as const,
  repositories: () => ["github", "repos"] as const,
  repositoryList: (sort: RepositorySort) => ["github", "repos", sort] as const,
  repositoryPullRequests: repositoryKey,
  pullRequestList: (repository: RepositoryParams, { page, perPage }: PaginationParams) =>
    [...repositoryKey(repository), "list", page, perPage] as const,
  pullRequest: (params: PullRequestParams) =>
    [...repositoryKey(params), "detail", params.pullNumber] as const,
};

// Failures are surfaced immediately with a manual retry, which also avoids spending GitHub rate limit.
const githubQueryOptions = {
  retry: false,
  staleTime: 60_000,
} as const;

export function useRepositories(sort: RepositorySort = "updated") {
  return useQuery({
    ...githubQueryOptions,
    queryKey: githubQueryKeys.repositoryList(sort),
    queryFn: ({ signal }) => listAllRepositories(sort, signal),
  });
}

export function usePullRequests(repository: RepositoryParams, pagination: PaginationParams) {
  return useQuery({
    ...githubQueryOptions,
    queryKey: githubQueryKeys.pullRequestList(repository, pagination),
    queryFn: ({ signal }) => listOpenPullRequests(repository, pagination, signal),
  });
}

export function usePullRequest(params: PullRequestParams) {
  return useQuery({
    ...githubQueryOptions,
    queryKey: githubQueryKeys.pullRequest(params),
    queryFn: ({ signal }) => getPullRequest(params, signal),
  });
}

export function useInvalidateRepositories() {
  const queryClient = useQueryClient();
  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: githubQueryKeys.repositories() }),
    [queryClient],
  );
}

export function useInvalidatePullRequests({ owner, repo }: RepositoryParams) {
  const queryClient = useQueryClient();
  return useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: githubQueryKeys.repositoryPullRequests({ owner, repo }),
      }),
    [queryClient, owner, repo],
  );
}
