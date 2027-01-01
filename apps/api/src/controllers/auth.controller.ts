import type { Request, Response } from "express";
import type { ApiResponse, AuthSession } from "@reviewpilot/shared";
import { env } from "../config/env.js";
import { OauthError, UnauthenticatedError } from "../errors/auth.error.js";
import {
  OAUTH_STATE_COOKIE,
  SESSION_COOKIE,
  clearOauthStateCookie,
  clearSessionCookie,
  readCookie,
  setOauthStateCookie,
  setSessionCookie,
} from "../http/cookies.js";
import { upsertAccountFromGitHub } from "../services/account.service.js";
import {
  consumeOauthLoginState,
  createOauthLoginState,
  exchangeGithubCode,
  fetchGithubProfile,
  githubAuthorizeUrl,
  isGithubOauthConfigured,
} from "../services/oauth.service.js";
import { attachSession } from "../middleware/auth.js";
import {
  revokeSessionByToken,
  rotateSession,
} from "../services/session.service.js";

const loginRedirect = (error?: string): string => {
  const url = new URL("/login", `${env.clientUrl}/`);
  if (error) {
    url.searchParams.set("error", error);
  }
  return url.toString();
};

export const startGithubLogin = async (_req: Request, res: Response): Promise<void> => {
  if (!isGithubOauthConfigured()) {
    res.redirect(302, loginRedirect("OAUTH_NOT_CONFIGURED"));
    return;
  }

  const state = await createOauthLoginState();
  setOauthStateCookie(res, state);
  res.redirect(302, githubAuthorizeUrl(state));
};

export const handleGithubCallback = async (req: Request, res: Response): Promise<void> => {
  const denied = typeof req.query.error === "string" ? req.query.error : undefined;
  const code = typeof req.query.code === "string" ? req.query.code : undefined;
  const state = typeof req.query.state === "string" ? req.query.state : undefined;

  try {
    if (denied) {
      throw new OauthError(
        "OAUTH_DENIED",
        denied === "access_denied"
          ? "GitHub login was cancelled or permissions were denied."
          : "GitHub login failed.",
      );
    }

    await consumeOauthLoginState(state, readCookie(req.cookies, OAUTH_STATE_COOKIE));
    clearOauthStateCookie(res);

    if (!code) {
      throw new OauthError("OAUTH_FAILED", "GitHub did not return an authorization code.");
    }

    const { accessToken, scope } = await exchangeGithubCode(code);
    const profile = await fetchGithubProfile(accessToken);
    const { accountId } = await upsertAccountFromGitHub(profile, accessToken, scope);
    const session = await rotateSession(accountId, readCookie(req.cookies, SESSION_COOKIE));

    setSessionCookie(res, session.sessionToken, env.sessionTtlMs);
    res.redirect(302, `${env.clientUrl}/`);
  } catch (error) {
    clearOauthStateCookie(res);
    const codeName = error instanceof OauthError ? error.code : "OAUTH_FAILED";
    res.redirect(302, loginRedirect(codeName));
  }
};

export const getCurrentAccount = async (
  req: Request,
  res: Response<ApiResponse<AuthSession>>,
): Promise<void> => {
  await attachSession(req);
  if (!req.auth) {
    clearSessionCookie(res);
    throw new UnauthenticatedError();
  }

  res.status(200).json({
    data: {
      account: req.auth.account,
      csrfToken: req.auth.csrfToken,
    },
  });
};

export const logout = async (req: Request, res: Response<ApiResponse<{ ok: true }>>): Promise<void> => {
  const token = readCookie(req.cookies, SESSION_COOKIE);
  if (token) {
    await revokeSessionByToken(token);
  }
  clearSessionCookie(res);
  res.status(200).json({ data: { ok: true } });
};
