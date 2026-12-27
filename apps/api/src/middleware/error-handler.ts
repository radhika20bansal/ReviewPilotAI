import type { ErrorRequestHandler } from "express";
import type { ApiErrorResponse } from "@reviewpilot/shared";
import { ZodError } from "zod";

type ApiError = ApiErrorResponse["error"];

type GitHubRequestError = Error & {
  status: number;
  response?: { headers: Record<string, string | number | undefined> };
};

const isGitHubRequestError = (error: unknown): error is GitHubRequestError =>
  error instanceof Error &&
  error.name === "HttpError" &&
  typeof (error as { status?: unknown }).status === "number";

const fromGitHubError = (error: GitHubRequestError): [number, ApiError] => {
  const headers = error.response?.headers ?? {};
  const isRateLimited =
    error.status === 429 ||
    (error.status === 403 &&
      (String(headers["x-ratelimit-remaining"]) === "0" || headers["retry-after"] !== undefined));

  if (isRateLimited) {
    const resetSeconds = Number(headers["x-ratelimit-reset"]);
    const resetAt = Number.isFinite(resetSeconds)
      ? ` Limit resets at ${new Date(resetSeconds * 1000).toISOString()}.`
      : "";

    return [429, { code: "GITHUB_RATE_LIMITED", message: `GitHub API rate limit exceeded.${resetAt}` }];
  }

  switch (error.status) {
    case 401:
      return [401, {
        code: "GITHUB_UNAUTHORIZED",
        message: "GitHub rejected the server token. Check that GITHUB_TOKEN is valid and not expired.",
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
      return [422, { code: "GITHUB_UNPROCESSABLE", message: error.message }];
    default:
      return [502, { code: "GITHUB_UNAVAILABLE", message: "GitHub request failed. Try again later." }];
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
  } else if (isGitHubRequestError(error)) {
    [status, body] = fromGitHubError(error);
    console.error(`GitHub API error ${error.status}: ${error.message}`);
  } else {
    status = 500;
    body = { code: "INTERNAL_ERROR", message: "Unexpected server error." };
    console.error(error);
  }

  res.status(status).json({ error: body } satisfies ApiErrorResponse);
};
