import type { CookieOptions, Response } from "express";
import { env } from "../config/env.js";

export const SESSION_COOKIE = "rp_session";
export const OAUTH_STATE_COOKIE = "rp_oauth_state";

const baseCookie = (): CookieOptions => ({
  httpOnly: true,
  secure: env.nodeEnv === "production",
  sameSite: "lax",
  path: "/",
});

export const setSessionCookie = (res: Response, token: string, maxAgeMs: number): void => {
  res.cookie(SESSION_COOKIE, token, { ...baseCookie(), maxAge: maxAgeMs });
};

export const clearSessionCookie = (res: Response): void => {
  res.clearCookie(SESSION_COOKIE, baseCookie());
};

export const setOauthStateCookie = (res: Response, state: string): void => {
  res.cookie(OAUTH_STATE_COOKIE, state, { ...baseCookie(), maxAge: 10 * 60 * 1000 });
};

export const clearOauthStateCookie = (res: Response): void => {
  res.clearCookie(OAUTH_STATE_COOKIE, baseCookie());
};

export const readCookie = (cookies: unknown, name: string): string | undefined => {
  if (!cookies || typeof cookies !== "object") {
    return undefined;
  }

  const value = (cookies as Record<string, unknown>)[name];
  return typeof value === "string" && value.length > 0 ? value : undefined;
};
