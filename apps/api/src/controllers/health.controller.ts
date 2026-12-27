
import type { Request, Response } from "express";
import type { ApiResponse, DatabaseHealthResponse, HealthResponse } from "@reviewpilot/shared";
import { getHealthStatus } from "../services/health.service.js";
import { checkDatabaseHealth } from "../services/database.service.js";

export const getHealth = (
  _req: Request,
  res: Response<ApiResponse<HealthResponse>>,
) => {
  const health =  getHealthStatus();

  res.status(200).json({ data: health });
};

export const getDatabaseHealth = async (
  _req: Request,
  res: Response<ApiResponse<DatabaseHealthResponse>>,
): Promise<void> => {
  res.status(200).json({ data: await checkDatabaseHealth() });
};
