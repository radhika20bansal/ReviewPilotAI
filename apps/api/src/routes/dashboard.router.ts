import { Router } from "express";
import { getOverview, getRecentReviews } from "../controllers/dashboard.controller.js";

export const dashboardRouter = Router();

dashboardRouter.get("/overview", getOverview);
dashboardRouter.get("/recent-reviews", getRecentReviews);
