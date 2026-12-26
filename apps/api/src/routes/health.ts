import { Router } from "express";
import type { HealthResponse } from "@reviewpilot/shared";

export const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  const body: HealthResponse = {
    status: "ok",
    service: "reviewpilot-api",
    timestamp: new Date().toISOString(),
  };

  res.json(body);
});
