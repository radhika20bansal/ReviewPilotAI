import type { Request, Response } from "express";
import type {
  ApiResponse,
  PaginatedResponse,
  StoredPullRequest,
  StoredRepository,
} from "@reviewpilot/shared";
import {
  listRepositoriesQuerySchema,
  paginationQuerySchema,
  pullRequestParamsSchema,
  repoParamsSchema,
} from "../schemas/github.schema.js";
import {
  getPullRequest,
  getRepository,
  listOpenPullRequests,
  listRepositories,
} from "../services/github.service.js";
import { savePullRequests, saveRepositories } from "../services/persistence.service.js";

export const syncRepositories = async (
  req: Request,
  res: Response<PaginatedResponse<StoredRepository>>,
): Promise<void> => {
  const query = listRepositoriesQuerySchema.parse(req.query);
  const { data, pagination } = await listRepositories(query);

  res.status(200).json({ data: await saveRepositories(data), pagination });
};

export const syncOpenPullRequests = async (
  req: Request,
  res: Response<PaginatedResponse<StoredPullRequest>>,
): Promise<void> => {
  const params = repoParamsSchema.parse(req.params);
  const query = paginationQuerySchema.parse(req.query);
  const [repository, { data, pagination }] = await Promise.all([
    getRepository(params),
    listOpenPullRequests(params, query),
  ]);

  res.status(200).json({ data: await savePullRequests(repository, data), pagination });
};

export const syncPullRequest = async (
  req: Request,
  res: Response<ApiResponse<StoredPullRequest>>,
): Promise<void> => {
  const params = pullRequestParamsSchema.parse(req.params);
  const [repository, pullRequest] = await Promise.all([
    getRepository(params),
    getPullRequest(params),
  ]);
  const saved = await savePullRequests(repository, [pullRequest]);
  
  if (!saved.length) {
    throw new Error("Failed to persist pull request");
  }

  res.status(200).json({ data: saved[0] });
};
