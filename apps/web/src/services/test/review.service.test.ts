import type { StoredReview } from "@reviewpilot/shared";
import { beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { apiError, makeFinding, makeReview, makeReviewSummary, paginated } from "../../test/fixtures";
import { fail, mockApi, ok } from "../../test/mock-api";
import {
  getReview,
  getReviewFindings,
  listRecentReviews,
  listReviewHistory,
  startReview,
} from "../review.service";

const REVIEWS = "/api/reviews/repos/acme/web-app/pulls/42";
const params = { owner: "acme", repo: "web-app", pullNumber: 42 };

let server: ReturnType<typeof mockApi>;

beforeEach(() => {
  server = mockApi();
});

describe("review service", () => {
  it("starts a review with POST", async () => {
    server.on(`POST ${REVIEWS}`, { status: 201, body: { data: makeReview() } });
    const result = startReview(params);
    expectTypeOf(result).resolves.toEqualTypeOf<StoredReview>();
    await expect(result).resolves.toEqual(makeReview());
    expect(server.requestsTo(REVIEWS, "POST")).toHaveLength(1);
  });

  it("encodes path segments", async () => {
    server.on("POST /api/reviews/repos/a%2Fb/c%20d/pulls/1", { status: 201, body: { data: makeReview() } });
    await expect(startReview({ owner: "a/b", repo: "c d", pullNumber: 1 })).resolves.toEqual(makeReview());
  });

  it("loads a review and recent reviews", async () => {
    server.on("/api/reviews/7", ok({ data: makeReview() }));
    server.on(REVIEWS, ok(paginated([makeReviewSummary()])));
    await expect(getReview(7)).resolves.toEqual(makeReview());
    await expect(listRecentReviews(params)).resolves.toEqual([makeReviewSummary()]);
    expect(server.requestsTo(REVIEWS, "GET")[0]?.params).toEqual({ page: 1, perPage: 10 });
  });

  it("loads paginated review history with page and perPage", async () => {
    const summaries = [makeReviewSummary({ id: 8 }), makeReviewSummary()];
    server.on(REVIEWS, ok(paginated(summaries, { page: 2, perPage: 10, hasNextPage: true })));
    await expect(listReviewHistory(params, { page: 2, perPage: 10 })).resolves.toEqual({
      data: summaries,
      pagination: { page: 2, perPage: 10, hasNextPage: true },
    });
    expect(server.requestsTo(REVIEWS, "GET")[0]?.params).toEqual({ page: 2, perPage: 10 });
  });

  it("loads persisted findings from the review findings endpoint", async () => {
    const findings = [makeFinding()];
    server.on("/api/reviews/7/findings", ok({ data: findings }));
    await expect(getReviewFindings(7)).resolves.toEqual(findings);
    expect(server.requestsTo("/api/reviews/7/findings")).toHaveLength(1);
  });

  it("accepts an empty findings array", async () => {
    server.on("/api/reviews/7/findings", ok({ data: [] }));
    await expect(getReviewFindings(7)).resolves.toEqual([]);
  });

  it.each([
    ["a missing envelope", [makeFinding()]],
    ["an unknown agent", { data: [{ ...makeFinding(), agentName: "lint" }] }],
    ["an unknown severity", { data: [{ ...makeFinding(), severity: "SEVERE" }] }],
    ["a missing finding id", { data: [{ ...makeFinding(), id: undefined }] }],
  ])("rejects findings with %s", async (_name, body) => {
    server.on("/api/reviews/7/findings", ok(body));
    await expect(getReviewFindings(7)).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("preserves findings API errors", async () => {
    server.on("/api/reviews/7/findings", fail(404, apiError("DATABASE_NOT_FOUND", "Review not found.")));
    await expect(getReviewFindings(7)).rejects.toMatchObject({
      status: 404,
      code: "DATABASE_NOT_FOUND",
    });

    server.on("/api/reviews/7/findings", "network-error");
    await expect(getReviewFindings(7)).rejects.toMatchObject({ code: "NETWORK_ERROR" });

    server.on("/api/reviews/7/findings", fail(500, apiError("INTERNAL_ERROR", "Unexpected server error.")));
    await expect(getReviewFindings(7)).rejects.toMatchObject({ status: 500, code: "INTERNAL_ERROR" });
  });

  it.each([
    ["a missing envelope", makeReview()],
    ["an unknown status", { data: { ...makeReview(), status: "DONE" } }],
    ["a malformed repository", { data: makeReview({ repositoryFullName: "acme" }) }],
    ["an invalid timestamp", { data: makeReview({ createdAt: "yesterday" }) }],
    ["an unknown agent", { data: { ...makeReview(), executions: [{ ...makeReview().executions[0], agentName: "x" }] } }],
  ])("rejects %s", async (_name, body) => {
    server.on("/api/reviews/7", ok(body));
    server.on(`POST ${REVIEWS}`, { status: 201, body });
    await expect(getReview(7)).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(startReview(params)).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("preserves API errors and maps timeouts", async () => {
    server.on(`POST ${REVIEWS}`, fail(409, apiError("DATABASE_CONFLICT", "Busy.")));
    await expect(startReview(params)).rejects.toMatchObject({ status: 409, code: "DATABASE_CONFLICT", message: "Busy." });
    expect(server.requestsTo(REVIEWS)).toHaveLength(1);

    server.on(`POST ${REVIEWS}`, "timeout");
    await expect(startReview(params)).rejects.toMatchObject({ code: "TIMEOUT_ERROR" });
  });
});
