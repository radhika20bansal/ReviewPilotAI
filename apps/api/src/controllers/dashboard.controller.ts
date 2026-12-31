import type { Request, Response } from "express";
import type { ApiResponse, DashboardOverview, DashboardRecentReview } from "@reviewpilot/shared";
import { getDashboardOverview, listRecentDashboardReviews } from "../services/dashboard-query.service.js";

export const getOverview = async (
  _req: Request,
  res: Response<ApiResponse<DashboardOverview>>,
): Promise<void> => {
  res.status(200).json({ data: await getDashboardOverview() });
};

export const getRecentReviews = async (
  _req: Request,
  res: Response<ApiResponse<DashboardRecentReview[]>>,
): Promise<void> => {
  res.status(200).json({ data: await listRecentDashboardReviews() });
};
