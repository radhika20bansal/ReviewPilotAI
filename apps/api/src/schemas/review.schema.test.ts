import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { reviewHistoryQuerySchema, reviewIdParamsSchema } from "./review.schema.js";

describe("reviewIdParamsSchema", () => {
  it("coerces a positive review ID", () => {
    assert.deepEqual(reviewIdParamsSchema.parse({ reviewId: "12" }), { reviewId: 12 });
  });

  it("rejects a non-positive review ID", () => {
    assert.equal(reviewIdParamsSchema.safeParse({ reviewId: "0" }).success, false);
    assert.equal(reviewIdParamsSchema.safeParse({ reviewId: "abc" }).success, false);
  });
});

describe("reviewHistoryQuerySchema", () => {
  it("defaults pagination", () => {
    assert.deepEqual(reviewHistoryQuerySchema.parse({}), { page: 1, perPage: 30 });
  });
});
