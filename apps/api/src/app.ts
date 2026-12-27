import cors from "cors";
import express from "express";
import { healthRouter } from "./routes/health.router.js";
import { env } from "./config/env.js";

export function createApp() {
  const app = express();

  app.use(cors({
    origin: env.clientUrl,
  }));
  app.use(express.json());
  app.use("/api/health", healthRouter);

  return app;
}
