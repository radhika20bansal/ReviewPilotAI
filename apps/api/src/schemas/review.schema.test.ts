import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pullRequestParamsSchema } from "./github.schema.js";
import { reviewHistoryQuerySchema, reviewIdParamsSchema } from "./review.schema.js";

describe("reviewIdParamsSchema", () => {
  it("coerces a positive review ID", () => {
    assert.deepEqual(reviewIdParamsSchema.parse({ reviewId: "12" }), { reviewId: 12 });
  });

  it("rejects a non-positive review ID", () => {
    assert.equal(reviewIdParamsSchema.safeParse({ reviewId: "0" }).success, false);
    assert.equal(reviewIdParamsSchema.safeParse({ reviewId: "abc" }).success, false);
  });

  it("rejects oversized or non-decimal review IDs", () => {
    assert.equal(reviewIdParamsSchema.safeParse({ reviewId: "2147483648" }).success, false);
    assert.equal(reviewIdParamsSchema.safeParse({ reviewId: "1e2" }).success, false);
    assert.equal(reviewIdParamsSchema.safeParse({ reviewId: "12.0" }).success, false);
  });
});

describe("reviewHistoryQuerySchema", () => {
  it("defaults pagination", () => {
    assert.deepEqual(reviewHistoryQuerySchema.parse({}), { page: 1, perPage: 30 });
  });

  it("rejects invalid pagination", () => {
    assert.equal(reviewHistoryQuerySchema.safeParse({ page: "0" }).success, false);
    assert.equal(reviewHistoryQuerySchema.safeParse({ perPage: "101" }).success, false);
  });

  it("rejects oversized page numbers", () => {
    assert.equal(reviewHistoryQuerySchema.safeParse({ page: "10001" }).success, false);
  });
});

describe("pullRequestParamsSchema", () => {
  it("rejects invalid review route parameters", () => {
    assert.equal(pullRequestParamsSchema.safeParse({ owner: "-acme", repo: "widgets", pullNumber: "7" }).success, false);
    assert.equal(pullRequestParamsSchema.safeParse({ owner: "acme", repo: "..", pullNumber: "7" }).success, false);
    assert.equal(pullRequestParamsSchema.safeParse({ owner: "acme", repo: "widgets", pullNumber: "abc" }).success, false);
    assert.equal(pullRequestParamsSchema.safeParse({ owner: "acme", repo: "widgets", pullNumber: "1e2" }).success, false);
    assert.equal(
      pullRequestParamsSchema.safeParse({ owner: "acme", repo: "widgets", pullNumber: "2147483648" }).success,
      false,
    );
  });
});
