import type { AuthSession } from "@reviewpilot/shared";

export const TEST_AUTH_SESSION: AuthSession = {
  account: {
    id: 1,
    login: "octocat",
    avatarUrl: "https://example.com/octocat.png",
    htmlUrl: "https://github.com/octocat",
    authenticated: true,
  },
  csrfToken: "test-csrf-token",
};
