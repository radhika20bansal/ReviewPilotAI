import { describe, expect, it } from "vitest";
import {
  getActiveRoute,
  getPageTitle,
  reviewComparePath,
  reviewDetailsPath,
  reviewHistoryPath,
} from "../../navigation";
import { ApiClientError } from "../../services/api-error";
import { makeReviewSummary } from "../../test/fixtures";
import type { ApiClientErrorCode } from "../../types/api";
import { formatDate } from "../github";
import { elapsedMs, findConflictingReview, formatDuration, parseReviewId, reviewPollInterval } from "../review";
import { describeStartReviewError, toDisplayError } from "../review-errors";

const error = (status: number | null, code: ApiClientErrorCode, message = "Message.") =>
  new ApiClientError(message, { status, code });

describe("review helpers", () => {
  it("parses review IDs", () => {
    expect(parseReviewId("15")).toBe(15);
    expect(parseReviewId("01")).toBeNull();
    expect(parseReviewId(undefined)).toBeNull();
  });

  it("formats durations", () => {
    expect(formatDuration(null)).toBeNull();
    expect(formatDuration(250)).toBe("250 ms");
    expect(formatDuration(2500)).toBe("2.5 s");
    expect(formatDuration(120_000)).toBe("2 min");
    expect(formatDuration(125_000)).toBe("2 min 5 s");
    expect(elapsedMs("2026-12-20T10:00:00Z", "2026-12-20T10:00:02Z")).toBe(2000);
    expect(elapsedMs("2026-12-20T10:00:00Z", null)).toBeNull();
  });

  it("backs off polling and stops for finished reviews", () => {
    expect(reviewPollInterval({ status: "RUNNING" }, 1)).toBe(2000);
    expect(reviewPollInterval({ status: "PENDING" }, 20)).toBe(5000);
    expect(reviewPollInterval({ status: "RUNNING" }, 50)).toBe(15_000);
    expect(reviewPollInterval({ status: "COMPLETED" }, 1)).toBe(false);
    expect(reviewPollInterval({ status: "FAILED" }, 1)).toBe(false);
    expect(reviewPollInterval(undefined, 0)).toBe(false);
  });

  it("prefers the active review for the same head commit", () => {
    const other = makeReviewSummary({ id: 3, status: "RUNNING", headSha: "other" });
    const same = makeReviewSummary({ id: 2, status: "RUNNING", headSha: "same" });
    const done = makeReviewSummary({ id: 1, headSha: "same" });
    expect(findConflictingReview([other, same], "same")?.id).toBe(2);
    expect(findConflictingReview([other, done], "same")?.id).toBe(3);
    expect(findConflictingReview([done], "same")?.id).toBe(1);
    expect(findConflictingReview([done], "missing")).toBeNull();
  });

  it("maps the review details route", () => {
    expect(reviewDetailsPath(7)).toBe("/reviews/7");
    expect(reviewHistoryPath({ owner: "acme", repo: "web-app", pullNumber: 42 })).toBe(
      "/reviews/repos/acme/web-app/pulls/42",
    );
    expect(reviewComparePath(7, 8)).toBe("/reviews/compare/7/8");
    expect(getActiveRoute("/reviews/7")).toBe("/reviews");
    expect(getActiveRoute("/reviews/repos/acme/web-app/pulls/42")).toBe("/reviews");
    expect(getPageTitle("/reviews/7")).toBe("Review Details");
    expect(getPageTitle("/reviews/compare/7/8")).toBe("Review Comparison");
    expect(getPageTitle("/reviews")).toBe("Review History");
  });
});

describe("describeStartReviewError", () => {
  it.each<[ApiClientError, string]>([
    [error(400, "UNKNOWN_ERROR"), "invalid"],
    [error(401, "GITHUB_UNAUTHORIZED"), "access"],
    [error(404, "UNKNOWN_ERROR"), "not-found"],
    [error(409, "UNKNOWN_ERROR"), "conflict"],
    [error(409, "DATABASE_CONFLICT", "Review is no longer running."), "server"],
    [error(422, "UNKNOWN_ERROR"), "stale"],
    [error(422, "GITHUB_UNPROCESSABLE", "GitHub could not process the request."), "unprocessable"],
    [error(429, "UNKNOWN_ERROR"), "rate-limited"],
    [error(502, "GITHUB_UNAVAILABLE"), "github-unavailable"],
    [error(503, "DATABASE_UNAVAILABLE"), "server"],
    [error(504, "UNKNOWN_ERROR"), "timeout"],
    [error(null, "NETWORK_ERROR"), "network"],
  ])("classifies %o as %s", (cause, kind) => {
    expect(describeStartReviewError(cause).kind).toBe(kind);
  });

  it("includes the rate limit reset time", () => {
    const reset = "2026-12-30T12:00:00.000Z";
    const described = describeStartReviewError(
      error(429, "GITHUB_RATE_LIMITED", `GitHub API rate limit exceeded. Limit resets at ${reset}.`),
    );
    expect(described.message).toContain(formatDate(reset, true));
  });

  it("keeps validation details", () => {
    const details = [{ path: "owner", message: "Bad owner" }];
    const cause = new ApiClientError("Invalid.", { status: 400, code: "VALIDATION_ERROR", details });
    expect(toDisplayError(cause, describeStartReviewError(cause)).details).toEqual(details);
  });
});
