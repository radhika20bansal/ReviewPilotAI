import type { Request, Response } from "express";
import type {
  ApiResponse,
  GitHubPullRequestDetails,
  GitHubPullRequestFile,
  GitHubPullRequestSummary,
  GitHubRepository,
  PaginatedResponse,
} from "@reviewpilot/shared";
import {
  listRepositoriesQuerySchema,
  paginationQuerySchema,
  pullRequestParamsSchema,
  repoParamsSchema,
} from "../schemas/github.schema.js";
import {
  getPullRequest,
  listOpenPullRequests,
  listPullRequestFiles,
  listRepositories,
} from "../services/github.service.js";

export const getRepositories = async (
  req: Request,
  res: Response<PaginatedResponse<GitHubRepository>>,
): Promise<void> => {
  const query = listRepositoriesQuerySchema.parse(req.query);

  res.status(200).json(await listRepositories(query));
};

export const getOpenPullRequests = async (
  req: Request,
  res: Response<PaginatedResponse<GitHubPullRequestSummary>>,
): Promise<void> => {
  const params = repoParamsSchema.parse(req.params);
  const query = paginationQuerySchema.parse(req.query);

  res.status(200).json(await listOpenPullRequests(params, query));
};

export const getPullRequestDetails = async (
  req: Request,
  res: Response<ApiResponse<GitHubPullRequestDetails>>,
): Promise<void> => {
  const params = pullRequestParamsSchema.parse(req.params);

  res.status(200).json({ data: await getPullRequest(params) });
};

export const getPullRequestFiles = async (
  req: Request,
  res: Response<ApiResponse<GitHubPullRequestFile[]>>,
): Promise<void> => {
  const params = pullRequestParamsSchema.parse(req.params);

  res.status(200).json({ data: await listPullRequestFiles(params) });
};
