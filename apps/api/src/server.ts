import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { disconnectDatabase } from "./services/database.service.js";

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`ReviewPilot API listening on http://localhost:${env.port}`);
});

const shutdown = () => {
  server.close(() => {
    void disconnectDatabase().finally(() => process.exit(0));
  });
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
