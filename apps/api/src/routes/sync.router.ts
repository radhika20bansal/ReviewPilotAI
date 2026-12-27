import { Router } from "express";
import {
  syncOpenPullRequests,
  syncPullRequest,
  syncRepositories,
} from "../controllers/sync.controller.js";

export const syncRouter = Router();

syncRouter.post("/repos", syncRepositories);
syncRouter.post("/repos/:owner/:repo/pulls", syncOpenPullRequests);
syncRouter.post("/repos/:owner/:repo/pulls/:pullNumber", syncPullRequest);
