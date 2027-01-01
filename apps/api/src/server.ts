import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { disconnectDatabase } from "./services/database.service.js";
import { isGithubOauthConfigured } from "./services/oauth.service.js";

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`ReviewPilot API listening on http://localhost:${env.port}`);
  console.log(
    isGithubOauthConfigured()
      ? `GitHub OAuth redirect URI: ${env.githubOauthRedirectUri}`
      : "GitHub OAuth is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env.",
  );
});

const shutdown = () => {
  server.close(() => {
    void disconnectDatabase().finally(() => process.exit(0));
  });
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
