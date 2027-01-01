import { env } from "../config/env.js";
import { OauthError } from "../errors/auth.error.js";
import { GITHUB_REQUEST_TIMEOUT_MS } from "../config/limits.js";
import { prisma } from "./database.service.js";
import { hashToken, randomToken } from "./crypto.service.js";
import type { GitHubProfile } from "./account.service.js";

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
const GITHUB_USER_URL = "https://api.github.com/user";

type GitHubTokenResponse = {
  access_token?: string;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
};

type GitHubUserResponse = {
  id?: number;
  login?: string;
  type?: string;
  avatar_url?: string;
  html_url?: string;
};

const githubFetch = async (input: string, init?: RequestInit): Promise<Response> => {
  const timeout = AbortSignal.timeout(GITHUB_REQUEST_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(input, { ...init, signal });
};

const PLACEHOLDER_OAUTH_VALUES = new Set([
  "replace-with-github-oauth-client-id",
  "replace-with-github-oauth-client-secret",
]);

export const isGithubOauthConfigured = (): boolean =>
  !PLACEHOLDER_OAUTH_VALUES.has(env.githubClientId) &&
  !PLACEHOLDER_OAUTH_VALUES.has(env.githubClientSecret);

export const createOauthLoginState = async (): Promise<string> => {
  const state = randomToken();
  await prisma.oAuthLoginState.create({
    data: {
      stateHash: hashToken(state),
      expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS),
    },
  });
  return state;
};

export const consumeOauthLoginState = async (
  state: string | undefined,
  cookieState: string | undefined,
): Promise<void> => {
  if (!state || !cookieState || state !== cookieState) {
    throw new OauthError("OAUTH_INVALID_STATE", "GitHub login could not be verified. Start again.");
  }

  const record = await prisma.oAuthLoginState.findUnique({
    where: { stateHash: hashToken(state) },
  });

  if (!record || record.consumedAt || record.expiresAt.getTime() <= Date.now()) {
    throw new OauthError("OAUTH_INVALID_STATE", "GitHub login expired or was already used. Start again.");
  }

  await prisma.oAuthLoginState.update({
    where: { id: record.id },
    data: { consumedAt: new Date() },
  });
};

export const githubAuthorizeUrl = (state: string): string => {
  const url = new URL(GITHUB_AUTHORIZE_URL);
  url.searchParams.set("client_id", env.githubClientId);
  url.searchParams.set("redirect_uri", env.githubOauthRedirectUri);
  url.searchParams.set("scope", env.githubOauthScopes);
  url.searchParams.set("state", state);
  url.searchParams.set("allow_signup", "true");
  return url.toString();
};

export const exchangeGithubCode = async (
  code: string,
): Promise<{ accessToken: string; scope: string | undefined }> => {
  let response: Response;
  try {
    response = await githubFetch(GITHUB_TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "reviewpilot-api",
      },
      body: JSON.stringify({
        client_id: env.githubClientId,
        client_secret: env.githubClientSecret,
        code,
        redirect_uri: env.githubOauthRedirectUri,
      }),
    });
  } catch {
    throw new OauthError("OAUTH_FAILED", "GitHub token exchange failed. Try signing in again.");
  }

  if (!response.ok) {
    throw new OauthError("OAUTH_FAILED", "GitHub token exchange failed. Try signing in again.");
  }

  const payload = (await response.json()) as GitHubTokenResponse;
  if (payload.error || !payload.access_token) {
    throw new OauthError(
      "OAUTH_FAILED",
      payload.error === "bad_verification_code"
        ? "The GitHub authorization code is invalid or expired. Start again."
        : "GitHub token exchange failed. Try signing in again.",
    );
  }

  return { accessToken: payload.access_token, scope: payload.scope };
};

export const fetchGithubProfile = async (accessToken: string): Promise<GitHubProfile> => {
  let response: Response;
  try {
    response = await githubFetch(GITHUB_USER_URL, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${accessToken}`,
        "User-Agent": "reviewpilot-api",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
  } catch {
    throw new OauthError("OAUTH_FAILED", "GitHub profile lookup failed. Try signing in again.");
  }

  if (!response.ok) {
    throw new OauthError("OAUTH_FAILED", "GitHub profile lookup failed. Try signing in again.");
  }

  const payload = (await response.json()) as GitHubUserResponse;
  if (!payload.id || !payload.login || !payload.avatar_url || !payload.html_url) {
    throw new OauthError("OAUTH_FAILED", "GitHub returned an incomplete user profile.");
  }

  return {
    id: payload.id,
    login: payload.login,
    type: payload.type ?? "User",
    avatarUrl: payload.avatar_url,
    htmlUrl: payload.html_url,
  };
};
