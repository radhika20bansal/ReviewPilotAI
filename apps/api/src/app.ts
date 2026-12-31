import cors from "cors";
import express from "express";
import { healthRouter } from "./routes/health.router.js";
import { githubRouter } from "./routes/github.router.js";
import { syncRouter } from "./routes/sync.router.js";
import { dashboardRouter } from "./routes/dashboard.router.js";
import { reviewRouter } from "./routes/review.router.js";
import { errorHandler } from "./middleware/error-handler.js";
import { env } from "./config/env.js";
import { JSON_BODY_LIMIT } from "./config/limits.js";

export function createApp() {
  const app = express();

  app.use(cors({
    origin: env.clientUrl,
  }));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use("/api/health", healthRouter);
  app.use("/api/github", githubRouter);
  app.use("/api/sync", syncRouter);
  app.use("/api/reviews", reviewRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use(errorHandler);

  return app;
}
