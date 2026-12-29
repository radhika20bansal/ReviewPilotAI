import { Router } from "express";
import {
  getPullRequestReviewHistory,
  getReview,
  getReviewFindings,
  initiatePullRequestReview,
} from "../controllers/review.controller.js";

export const reviewRouter = Router();

reviewRouter.post("/repos/:owner/:repo/pulls/:pullNumber", initiatePullRequestReview);
reviewRouter.get("/repos/:owner/:repo/pulls/:pullNumber", getPullRequestReviewHistory);
reviewRouter.get("/:reviewId/findings", getReviewFindings);
reviewRouter.get("/:reviewId", getReview);
