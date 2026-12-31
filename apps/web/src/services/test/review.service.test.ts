import type { StoredReview } from "@reviewpilot/shared";
import { beforeEach, describe, expect, expectTypeOf, it } from "vitest";
import { apiError, makeReview, makeReviewSummary, paginated } from "../../test/fixtures";
import { fail, mockApi, ok } from "../../test/mock-api";
import { getReview, listRecentReviews, startReview } from "../review.service";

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
