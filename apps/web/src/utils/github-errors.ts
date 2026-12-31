import { ApiClientError, toApiClientError } from "../services/api-error";
import { formatDate } from "./github";

function rateLimitMessage(message: string): string {
  const resetAt = formatDate(message.match(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/)?.[0], true);
  return resetAt
    ? `GitHub is limiting requests from ReviewPilot. You can try again after ${resetAt}.`
    : "GitHub is limiting requests from ReviewPilot. Wait a few minutes, then try again.";
}

// Maps GitHub-backed list and detail errors to messages that keep the original data usable.
export function describeGitHubLoadError(cause: unknown): ApiClientError {
  const error = toApiClientError(cause);
  const { code, status, details, message } = error;

  if (code === "TIMEOUT_ERROR" || status === 408 || status === 504) {
    return new ApiClientError("The server took too long to respond. Try again.", {
      code,
      status,
      details,
    });
  }
  if (code === "NETWORK_ERROR") {
    return new ApiClientError("Unable to reach the ReviewPilot API. Check that the server is running.", {
      code,
      status,
    });
  }
  if (code === "GITHUB_RATE_LIMITED" || status === 429) {
    return new ApiClientError(rateLimitMessage(message), { code, status });
  }
  if (code === "GITHUB_UNAVAILABLE" || status === 502) {
    return new ApiClientError("GitHub is not responding. Wait a moment, then try again.", {
      code,
      status,
    });
  }
  if (code === "GITHUB_UNAUTHORIZED" || code === "GITHUB_FORBIDDEN" || status === 401 || status === 403) {
    return new ApiClientError(message, { code, status, details });
  }
  if (code === "INVALID_RESPONSE") {
    return new ApiClientError("The API returned an unexpected response.", { code, status });
  }
  return error;
}
