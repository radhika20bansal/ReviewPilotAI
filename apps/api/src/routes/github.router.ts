import { Router } from "express";
import {
  getOpenPullRequests,
  getPullRequestDetails,
  getPullRequestFiles,
  getRepositories,
} from "../controllers/github.controller.js";

export const githubRouter = Router();

githubRouter.get("/repos", getRepositories);
githubRouter.get("/repos/:owner/:repo/pulls", getOpenPullRequests);
githubRouter.get("/repos/:owner/:repo/pulls/:pullNumber", getPullRequestDetails);
githubRouter.get("/repos/:owner/:repo/pulls/:pullNumber/files", getPullRequestFiles);
