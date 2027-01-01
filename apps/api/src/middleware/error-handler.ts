import type { ErrorRequestHandler } from "express";
import type { ApiErrorResponse } from "@reviewpilot/shared";
import { ZodError } from "zod";
import { AuthError } from "../errors/auth.error.js";
import { ConflictError } from "../errors/conflict.error.js";
import { NotFoundError } from "../errors/not-found.error.js";
import { ReviewLimitError } from "../errors/review-limit.error.js";
import { StalePullRequestError } from "../errors/stale-pull-request.error.js";
import { Prisma } from "../generated/prisma/client.js";

type ApiError = ApiErrorResponse["error"];

type GitHubRequestError = Error & {
  status: number;
  response?: { headers: Record<string, string | number | undefined> };
};

type BodyParserError = Error & {
  status?: number;
  type?: string;
};

const isGitHubRequestError = (error: unknown): error is GitHubRequestError =>
  error instanceof Error &&
  error.name === "HttpError" &&
  typeof (error as { status?: unknown }).status === "number";

const headerValue = (
  headers: Record<string, string | number | undefined>,
  name: string,
): string | undefined => {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return value === undefined ? undefined : String(value);
};

const fromGitHubError = (error: GitHubRequestError): [number, ApiError] => {
  const headers = error.response?.headers ?? {};
  const remaining = headerValue(headers, "x-ratelimit-remaining");
  const retryAfter = headerValue(headers, "retry-after");
  const isRateLimited =
    error.status === 429 ||
    (error.status === 403 &&
      (remaining === "0" || retryAfter !== undefined || /rate limit/i.test(error.message)));

  if (isRateLimited) {
    const resetSeconds = Number(headerValue(headers, "x-ratelimit-reset"));
    const resetAt = Number.isFinite(resetSeconds)
      ? ` Limit resets at ${new Date(resetSeconds * 1000).toISOString()}.`
      : "";

    return [429, { code: "GITHUB_RATE_LIMITED", message: `GitHub API rate limit exceeded.${resetAt}` }];
  }

  switch (error.status) {
    case 401:
      return [401, {
        code: "GITHUB_UNAUTHORIZED",
        message: "GitHub rejected the access token. Sign in with GitHub again.",
      }];
    case 403:
      return [403, {
        code: "GITHUB_FORBIDDEN",
        message: "The GitHub token does not have permission to access this resource.",
      }];
    case 404:
      return [404, {
        code: "GITHUB_NOT_FOUND",
        message: "Repository or pull request not found, or the GitHub token cannot access it.",
      }];
    case 422:
      return [422, {
        code: "GITHUB_UNPROCESSABLE",
        message: "GitHub could not process the request for this repository or pull request.",
      }];
    default:
      return [502, { code: "GITHUB_UNAVAILABLE", message: "GitHub request failed. Try again later." }];
  }
};

const DATABASE_UNAVAILABLE: [number, ApiError] = [503, {
  code: "DATABASE_UNAVAILABLE",
  message: "Database is unavailable. Try again later.",
}];

const GITHUB_UNAVAILABLE: [number, ApiError] = [502, {
  code: "GITHUB_UNAVAILABLE",
  message: "GitHub request failed. Try again later.",
}];

// Network failures surface through the pg driver adapter with Node's socket error code, not a P1xxx code.
const NETWORK_ERROR_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN"]);

const errorCode = (error: unknown): string | undefined => {
  if (!error || typeof error !== "object") return undefined;
  if ("code" in error && typeof error.code === "string") return error.code;
  if ("cause" in error) return errorCode(error.cause);
  return undefined;
};

const isDatabaseError = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError ||
  error instanceof Prisma.PrismaClientInitializationError ||
  error instanceof Prisma.PrismaClientUnknownRequestError ||
  error instanceof Prisma.PrismaClientRustPanicError;

const isGitHubNetworkError = (error: unknown): boolean => {
  if (!(error instanceof Error) || isDatabaseError(error) || isGitHubRequestError(error)) {
    return false;
  }

  if (error.name === "AbortError" || error.name === "TimeoutError") return true;
  if (NETWORK_ERROR_CODES.has(errorCode(error) ?? "")) return true;
  return error.name === "TypeError" && /fetch failed|network|aborted|timeout/i.test(error.message);
};

const isBodyParserError = (error: unknown): error is BodyParserError =>
  error instanceof Error &&
  typeof (error as BodyParserError).type === "string" &&
  ((error as BodyParserError).type === "entity.too.large" ||
    (error as BodyParserError).type === "entity.parse.failed");

// Prisma messages can echo query arguments, so clients only receive generic messages.
const fromDatabaseError = (error: unknown): [number, ApiError] => {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return error instanceof Prisma.PrismaClientInitializationError
      ? DATABASE_UNAVAILABLE
      : [500, { code: "INTERNAL_ERROR", message: "Unexpected database error." }];
  }

  if (error.code.startsWith("P1") || NETWORK_ERROR_CODES.has(error.code)) {
    return DATABASE_UNAVAILABLE;
  }

  switch (error.code) {
    case "P2002":
      return [409, { code: "DATABASE_CONFLICT", message: "A record with the same unique value already exists." }];
    case "P2003":
      return [409, { code: "DATABASE_CONFLICT", message: "A related record does not exist." }];
    case "P2025":
      return [404, { code: "DATABASE_NOT_FOUND", message: "Record not found." }];
    case "P2028":
      return [503, { code: "DATABASE_UNAVAILABLE", message: "Database transaction timed out. Try again later." }];
    default:
      return [500, { code: "INTERNAL_ERROR", message: "Unexpected database error." }];
  }
};

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  let status: number;
  let body: ApiError;

  if (error instanceof ZodError) {
    status = 400;
    body = {
      code: "VALIDATION_ERROR",
      message: "Invalid request parameters.",
      details: error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        message: issue.message,
      })),
    };
  } else if (isBodyParserError(error)) {
    status = 400;
    body = {
      code: "VALIDATION_ERROR",
      message:
        error.type === "entity.too.large"
          ? "Request body is too large."
          : "Request body must be valid JSON.",
    };
  } else if (error instanceof AuthError) {
    status = error.status;
    body = { code: error.code, message: error.message };
  } else if (error instanceof NotFoundError) {
    status = 404;
    body = { code: error.code, message: error.message };
  } else if (error instanceof ConflictError) {
    status = 409;
    body = {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    };
  } else if (error instanceof StalePullRequestError || error instanceof ReviewLimitError) {
    status = 422;
    body = { code: error.code, message: error.message };
  } else if (isGitHubRequestError(error)) {
    [status, body] = fromGitHubError(error);
    console.error(`GitHub API error ${error.status}: ${error.message}`);
  } else if (isGitHubNetworkError(error)) {
    [status, body] = GITHUB_UNAVAILABLE;
    console.error(error);
  } else if (isDatabaseError(error)) {
    [status, body] = fromDatabaseError(error);
    console.error(error);
  } else {
    status = 500;
    body = { code: "INTERNAL_ERROR", message: "Unexpected server error." };
    console.error(error);
  }

  res.status(status).json({ error: body } satisfies ApiErrorResponse);
};
