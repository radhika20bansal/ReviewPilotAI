import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { healthRouter } from "./routes/health.router.js";
import { authRouter } from "./routes/auth.router.js";
import { githubRouter } from "./routes/github.router.js";
import { syncRouter } from "./routes/sync.router.js";
import { dashboardRouter } from "./routes/dashboard.router.js";
import { reviewRouter } from "./routes/review.router.js";
import { errorHandler } from "./middleware/error-handler.js";
import { requireAuthAndCsrf } from "./middleware/auth.js";
import { env } from "./config/env.js";
import { JSON_BODY_LIMIT } from "./config/limits.js";

export function createApp() {
  const app = express();

  app.set("trust proxy", 1);
  app.use(cors({
    origin: env.clientUrl,
    credentials: true,
  }));
  app.use(cookieParser());
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/github", ...requireAuthAndCsrf, githubRouter);
  app.use("/api/sync", ...requireAuthAndCsrf, syncRouter);
  app.use("/api/reviews", ...requireAuthAndCsrf, reviewRouter);
  app.use("/api/dashboard", ...requireAuthAndCsrf, dashboardRouter);
  app.use(errorHandler);

  return app;
}
