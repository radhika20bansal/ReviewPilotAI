import { ApiClientError, toApiClientError } from "../services/api-error";
import { formatDate } from "./github";
import { parseReviewId } from "./review";

export type StartReviewErrorKind =
  | "invalid"
  | "not-found"
  | "access"
  | "rate-limited"
  | "github-unavailable"
  | "conflict"
  | "stale"
  | "unprocessable"
  | "timeout"
  | "network"
  | "server";

export type StartReviewError = {
  kind: StartReviewErrorKind;
  title: string;
  message: string;
  // Label for a manual retry. Absent when retrying cannot help.
  retryLabel?: string;
  existingReviewId?: number;
};

const MAY_EXIST =
  "The review may still have been created. Check review history before retrying, because retrying could start a second review.";

// Several backend failures share one error code, so the known messages tell them apart.
const OTHER_CONFLICTS = [
  /^Review is no longer running/i,
  /^Review cannot finish/i,
  /^A record with the same unique value/i,
  /^A related record does not exist/i,
];
const TOO_LARGE = /too large/i;
const GITHUB_REJECTED = /^GitHub could not process/i;

function conflictReviewId(error: ApiClientError): number | undefined {
  if (!Array.isArray(error.details)) {
    return undefined;
  }
  const detail = error.details.find((item) => item?.path === "reviewId");
  return parseReviewId(detail?.message) ?? undefined;
}

function rateLimitMessage(message: string): string {
  const resetAt = formatDate(message.match(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/)?.[0], true);
  return resetAt
    ? `GitHub is limiting requests from ReviewPilot. You can try again after ${resetAt}.`
    : "GitHub is limiting requests from ReviewPilot. Wait a few minutes, then try again.";
}

export function describeStartReviewError(cause: unknown): StartReviewError {
  const error = toApiClientError(cause);
  const { code, status, message } = error;

  if (code === "TIMEOUT_ERROR" || status === 408 || status === 504) {
    return {
      kind: "timeout",
      title: "The review request timed out",
      message: `The server took too long to respond. ${MAY_EXIST}`,
      retryLabel: "Retry",
    };
  }
  if (code === "NETWORK_ERROR") {
    return {
      kind: "network",
      title: "Could not reach ReviewPilot",
      message: `Check your connection and that the ReviewPilot server is running. ${MAY_EXIST}`,
      retryLabel: "Retry",
    };
  }
  if (code === "VALIDATION_ERROR" || status === 400) {
    return {
      kind: "invalid",
      title: "Invalid repository or pull request",
      message: "ReviewPilot could not accept this repository or pull request number. Check the address and try again from the repositories list.",
    };
  }
  if (code === "GITHUB_NOT_FOUND" || code === "DATABASE_NOT_FOUND" || status === 404) {
    return {
      kind: "not-found",
      title: "Repository or pull request not found",
      message: "GitHub could not find this repository or pull request, or the server's GitHub token cannot access it.",
    };
  }
  if (code === "GITHUB_UNAUTHORIZED" || code === "GITHUB_FORBIDDEN" || status === 401 || status === 403) {
    return {
      kind: "access",
      title: "GitHub access was denied",
      message,
      retryLabel: "Retry",
    };
  }
  if (code === "GITHUB_RATE_LIMITED" || status === 429) {
    return {
      kind: "rate-limited",
      title: "GitHub rate limit reached",
      message: rateLimitMessage(message),
      retryLabel: "Retry",
    };
  }
  if (code === "DATABASE_CONFLICT" || status === 409) {
    if (OTHER_CONFLICTS.some((pattern) => pattern.test(message))) {
      return {
        kind: "server",
        title: "The review conflicted with stored data",
        message: `${message} Try starting the review again.`,
        retryLabel: "Retry",
      };
    }
    return {
      kind: "conflict",
      title: "A review is already running",
      message: "Another review for this pull request and head commit is already running.",
      existingReviewId: conflictReviewId(error),
    };
  }
  if (code === "GITHUB_UNPROCESSABLE" || status === 422) {
    if (TOO_LARGE.test(message)) {
      return {
        kind: "unprocessable",
        title: "Pull request is too large to review",
        message: `${message} Split the changes into smaller pull requests to review them.`,
      };
    }
    if (GITHUB_REJECTED.test(message)) {
      return {
        kind: "unprocessable",
        title: "GitHub could not process this pull request",
        message,
        retryLabel: "Retry",
      };
    }
    return {
      kind: "stale",
      title: "The pull request changed",
      message: "The pull request changed while the review was being prepared. Retry to review the latest commit.",
      retryLabel: "Retry review",
    };
  }
  if (code === "GITHUB_UNAVAILABLE") {
    return {
      kind: "github-unavailable",
      title: "GitHub is not responding",
      message: "The request to GitHub failed or timed out. Wait a moment, then try again.",
      retryLabel: "Retry",
    };
  }
  if (code === "DATABASE_UNAVAILABLE") {
    return {
      kind: "server",
      title: "The review database is unavailable",
      message: `${message} ${MAY_EXIST}`,
      retryLabel: "Retry",
    };
  }
  if (code === "INVALID_RESPONSE") {
    return {
      kind: "server",
      title: "Unexpected response from the server",
      message: `ReviewPilot could not read the server's response. ${MAY_EXIST}`,
      retryLabel: "Retry",
    };
  }
  return {
    kind: "server",
    title: "Could not start the review",
    message: `Something went wrong on the server. ${MAY_EXIST}`,
    retryLabel: "Retry",
  };
}

export type LoadReviewError = {
  kind: "invalid" | "not-found" | "other";
  title: string;
  error: ApiClientError;
};

export function describeLoadFindingsError(cause: unknown): LoadReviewError {
  const error = toApiClientError(cause);
  const { code, status, details } = error;
  const describe = (kind: LoadReviewError["kind"], title: string, message: string): LoadReviewError => ({
    kind,
    title,
    error: new ApiClientError(message, { code, status, details: kind === "other" ? details : undefined }),
  });

  if (code === "VALIDATION_ERROR" || status === 400) {
    return describe("invalid", "Invalid review ID", "The review ID in this address is not valid.");
  }
  if (code === "DATABASE_NOT_FOUND" || status === 404) {
    return describe("not-found", "Review not found", "This review does not exist or has been removed.");
  }
  if (code === "TIMEOUT_ERROR" || status === 408 || status === 504) {
    return describe("other", "Loading findings timed out", "The server took too long to respond. Try again.");
  }
  if (code === "NETWORK_ERROR" || code === "INVALID_RESPONSE") {
    return describe("other", "Could not load findings", error.message);
  }
  if (code === "DATABASE_UNAVAILABLE") {
    return describe("other", "The review database is unavailable", error.message);
  }
  return describe("other", "Could not load findings", "Something went wrong on the server. Try again in a moment.");
}

export function describeLoadHistoryError(cause: unknown): LoadReviewError {
  const error = toApiClientError(cause);
  const { code, status, details } = error;
  const describe = (kind: LoadReviewError["kind"], title: string, message: string): LoadReviewError => ({
    kind,
    title,
    error: new ApiClientError(message, { code, status, details: kind === "other" ? details : undefined }),
  });

  if (code === "VALIDATION_ERROR" || status === 400) {
    return describe("invalid", "Invalid repository or pull request", "Review history could not be loaded for this address.");
  }
  if (code === "DATABASE_NOT_FOUND" || status === 404) {
    return describe(
      "not-found",
      "No stored pull request",
      "This pull request has no stored review history yet. Start a review from the pull request page first.",
    );
  }
  if (code === "TIMEOUT_ERROR" || status === 408 || status === 504) {
    return describe("other", "Loading review history timed out", "The server took too long to respond. Try again.");
  }
  if (code === "NETWORK_ERROR" || code === "INVALID_RESPONSE") {
    return describe("other", "Could not load review history", error.message);
  }
  if (code === "DATABASE_UNAVAILABLE") {
    return describe("other", "The review database is unavailable", error.message);
  }
  return describe("other", "Could not load review history", "Something went wrong on the server. Try again in a moment.");
}

export function describeLoadReviewError(cause: unknown, reviewId: number): LoadReviewError {
  const error = toApiClientError(cause);
  const { code, status, details } = error;
  const describe = (kind: LoadReviewError["kind"], title: string, message: string): LoadReviewError => ({
    kind,
    title,
    error: new ApiClientError(message, { code, status, details: kind === "other" ? details : undefined }),
  });

  if (code === "VALIDATION_ERROR" || status === 400) {
    return describe("invalid", "Invalid review ID", "The review ID in this address is not valid.");
  }
  if (code === "DATABASE_NOT_FOUND" || status === 404) {
    return describe("not-found", "Review not found", `Review #${reviewId} does not exist or has been removed.`);
  }
  if (code === "TIMEOUT_ERROR" || status === 408 || status === 504) {
    return describe("other", "Loading the review timed out", "The server took too long to respond. Try again.");
  }
  if (code === "NETWORK_ERROR" || code === "INVALID_RESPONSE") {
    return describe("other", "Could not load review", error.message);
  }
  if (code === "DATABASE_UNAVAILABLE") {
    return describe("other", "The review database is unavailable", error.message);
  }
  return describe("other", "Could not load review", "Something went wrong on the server. Try again in a moment.");
}

// Keeps validation details from the API so ErrorState can list them.
export function toDisplayError(cause: unknown, described: StartReviewError): ApiClientError {
  const { code, status, details } = toApiClientError(cause);
  return new ApiClientError(described.message, {
    code,
    status,
    details: described.kind === "invalid" ? details : undefined,
  });
}
