import { ApiClientError, toApiClientError } from "../services/api-error";
import type { LoadReviewError } from "./review-errors";

export function describeLoadDashboardError(cause: unknown, subject: string): LoadReviewError {
  const error = toApiClientError(cause);
  const { code, status, details } = error;
  const describe = (title: string, message: string): LoadReviewError => ({
    kind: "other",
    title,
    error: new ApiClientError(message, { code, status, details }),
  });

  if (code === "TIMEOUT_ERROR" || status === 408 || status === 504) {
    return describe(`Loading ${subject} timed out`, "The server took too long to respond. Try again.");
  }
  if (code === "NETWORK_ERROR" || code === "INVALID_RESPONSE") {
    return describe(`Could not load ${subject}`, error.message);
  }
  if (code === "DATABASE_UNAVAILABLE") {
    return describe("The review database is unavailable", error.message);
  }
  return describe(`Could not load ${subject}`, "Something went wrong on the server. Try again in a moment.");
}
