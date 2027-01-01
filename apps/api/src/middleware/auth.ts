import type { Request, RequestHandler } from "express";
import { CsrfError, UnauthenticatedError } from "../errors/auth.error.js";
import { SESSION_COOKIE, clearSessionCookie, readCookie } from "../http/cookies.js";
import { githubRequestContext } from "../services/github-request-context.js";
import { csrfTokenMatches, findAuthenticatedSession } from "../services/session.service.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const attachSession = async (req: Request): Promise<void> => {
  const session = await findAuthenticatedSession(readCookie(req.cookies, SESSION_COOKIE));
  if (!session) {
    return;
  }

  req.auth = {
    account: session.account,
    sessionId: session.sessionId,
    csrfTokenHash: session.csrfTokenHash,
    csrfToken: session.csrfToken,
    accessToken: session.accessToken,
  };
};

export const requireAuth: RequestHandler = async (req, res, next) => {
  try {
    await attachSession(req);
    if (!req.auth) {
      clearSessionCookie(res);
      next(new UnauthenticatedError());
      return;
    }

    githubRequestContext.run(
      { accountId: req.auth.account.id, accessToken: req.auth.accessToken },
      () => next(),
    );
  } catch (error) {
    next(error);
  }
};

export const requireCsrf: RequestHandler = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  if (!req.auth) {
    next(new UnauthenticatedError());
    return;
  }

  const header = req.header("x-csrf-token");
  if (!csrfTokenMatches(header, req.auth.csrfTokenHash)) {
    next(new CsrfError());
    return;
  }

  next();
};

export const requireAuthAndCsrf: RequestHandler[] = [requireAuth, requireCsrf];
