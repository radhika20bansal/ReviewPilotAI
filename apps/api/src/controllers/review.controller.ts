import type { Request, Response } from "express";
import type {
  ApiResponse,
  PaginatedResponse,
  StoredFinding,
  StoredReview,
  StoredReviewSummary,
} from "@reviewpilot/shared";
import { pullRequestParamsSchema } from "../schemas/github.schema.js";
import {
  reviewHistoryParamsSchema,
  reviewHistoryQuerySchema,
  reviewIdParamsSchema,
} from "../schemas/review.schema.js";
import {
  getReviewById,
  listPullRequestReviews,
  listReviewFindings,
} from "../services/review-query.service.js";
import { runPersistedPullRequestReview } from "../services/review-run.service.js";

export const initiatePullRequestReview = async (
  req: Request,
  res: Response<ApiResponse<StoredReview>>,
): Promise<void> => {
  const params = pullRequestParamsSchema.parse(req.params);
  const created = await runPersistedPullRequestReview(params);

  res.status(201).json({ data: await getReviewById(created.id) });
};

export const getPullRequestReviewHistory = async (
  req: Request,
  res: Response<PaginatedResponse<StoredReviewSummary>>,
): Promise<void> => {
  const params = reviewHistoryParamsSchema.parse(req.params);
  const query = reviewHistoryQuerySchema.parse(req.query);

  res.status(200).json(await listPullRequestReviews(params, query));
};

export const getReview = async (
  req: Request,
  res: Response<ApiResponse<StoredReview>>,
): Promise<void> => {
  const { reviewId } = reviewIdParamsSchema.parse(req.params);

  res.status(200).json({ data: await getReviewById(reviewId) });
};

export const getReviewFindings = async (
  req: Request,
  res: Response<ApiResponse<StoredFinding[]>>,
): Promise<void> => {
  const { reviewId } = reviewIdParamsSchema.parse(req.params);

  res.status(200).json({ data: await listReviewFindings(reviewId) });
};
