import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ApiErrorResponse } from "@reviewpilot/shared";
import { Prisma } from "../generated/prisma/client.js";
import { UnauthenticatedError } from "../errors/auth.error.js";
import { ConflictError } from "../errors/conflict.error.js";
import { NotFoundError } from "../errors/not-found.error.js";
import { ReviewLimitError } from "../errors/review-limit.error.js";
import { StalePullRequestError } from "../errors/stale-pull-request.error.js";
import { errorHandler } from "./error-handler.js";

type MockResponse = {
  headersSent: boolean;
  statusCode: number;
  body: ApiErrorResponse | undefined;
  status: (code: number) => MockResponse;
  json: (body: ApiErrorResponse) => MockResponse;
};

const createResponse = (): MockResponse => {
  const res: MockResponse = {
    headersSent: false,
    statusCode: 0,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  return res;
};

const handle = (error: unknown): MockResponse => {
  const res = createResponse();
  errorHandler(error, {} as never, res as never, () => undefined);
  return res;
};

describe("errorHandler", () => {
  it("maps missing authentication to a 401 without exposing secrets", () => {
    const res = handle(new UnauthenticatedError());

    assert.equal(res.statusCode, 401);
    assert.equal(res.body?.error.code, "UNAUTHENTICATED");
    assert.equal(JSON.stringify(res.body).includes("stack"), false);
  });

  it("maps missing records to a 404 without exposing a stack trace", () => {
    const res = handle(new NotFoundError("Review not found."));

    assert.equal(res.statusCode, 404);
    assert.equal(res.body?.error.code, "DATABASE_NOT_FOUND");
    assert.equal(res.body?.error.message, "Review not found.");
    assert.equal(JSON.stringify(res.body).includes("stack"), false);
  });

  it("maps a missing GitHub pull request to 404", () => {
    const error = Object.assign(new Error("Not Found"), { name: "HttpError", status: 404 });
    const res = handle(error);

    assert.equal(res.statusCode, 404);
    assert.equal(res.body?.error.code, "GITHUB_NOT_FOUND");
    assert.equal(JSON.stringify(res.body).includes("Not Found"), false);
  });

  it("maps an in-flight duplicate review to 409", () => {
    const res = handle(new ConflictError("A review is already running for this pull request."));

    assert.equal(res.statusCode, 409);
    assert.equal(res.body?.error.code, "DATABASE_CONFLICT");
    assert.equal(res.body?.error.message, "A review is already running for this pull request.");
  });

  it("includes the running review ID on a duplicate start conflict", () => {
    const res = handle(
      new ConflictError("A review is already running for this pull request.", [
        { path: "reviewId", message: "12" },
      ]),
    );

    assert.equal(res.statusCode, 409);
    assert.deepEqual(res.body?.error.details, [{ path: "reviewId", message: "12" }]);
  });

  it("maps a mid-review head SHA change to 422", () => {
    const res = handle(new StalePullRequestError());

    assert.equal(res.statusCode, 422);
    assert.equal(res.body?.error.code, "GITHUB_UNPROCESSABLE");
    assert.match(res.body?.error.message ?? "", /head changed/);
  });

  it("maps database failures to safe API errors", () => {
    const missingRelation = new Prisma.PrismaClientKnownRequestError("Foreign key constraint failed on the field: pull_request_id", {
      code: "P2003",
      clientVersion: "7.10.1",
    });
    const unavailable = new Prisma.PrismaClientInitializationError("Can't reach database server", "7.10.1");

    const conflict = handle(missingRelation);
    const down = handle(unavailable);

    assert.equal(conflict.statusCode, 409);
    assert.equal(conflict.body?.error.code, "DATABASE_CONFLICT");
    assert.equal(conflict.body?.error.message.includes("pull_request_id"), false);
    assert.equal(down.statusCode, 503);
    assert.equal(down.body?.error.code, "DATABASE_UNAVAILABLE");
    assert.equal(JSON.stringify(down.body).includes("Can't reach database server"), false);
  });

  it("maps GitHub rate limits to 429 without exposing upstream details", () => {
    const error = Object.assign(new Error("API rate limit exceeded for xxx"), {
      name: "HttpError",
      status: 403,
      response: { headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1790000000" } },
    });
    const res = handle(error);

    assert.equal(res.statusCode, 429);
    assert.equal(res.body?.error.code, "GITHUB_RATE_LIMITED");
    assert.match(res.body?.error.message ?? "", /rate limit exceeded/i);
    assert.equal(JSON.stringify(res.body).includes("xxx"), false);
  });

  it("maps GitHub network failures and timeouts to 502", () => {
    const network = Object.assign(new TypeError("fetch failed"), {
      cause: { code: "ECONNRESET" },
    });
    const timeout = Object.assign(new Error("The operation was aborted"), { name: "TimeoutError" });

    const networkRes = handle(network);
    const timeoutRes = handle(timeout);

    assert.equal(networkRes.statusCode, 502);
    assert.equal(networkRes.body?.error.code, "GITHUB_UNAVAILABLE");
    assert.equal(timeoutRes.statusCode, 502);
    assert.equal(timeoutRes.body?.error.code, "GITHUB_UNAVAILABLE");
    assert.equal(JSON.stringify(networkRes.body).includes("ECONNRESET"), false);
  });

  it("maps GitHub 422 responses to a generic unprocessable error", () => {
    const error = Object.assign(new Error("Validation Failed: secret-token"), {
      name: "HttpError",
      status: 422,
    });
    const res = handle(error);

    assert.equal(res.statusCode, 422);
    assert.equal(res.body?.error.code, "GITHUB_UNPROCESSABLE");
    assert.equal(JSON.stringify(res.body).includes("secret-token"), false);
  });

  it("maps oversized review diffs and oversized JSON bodies to safe client errors", () => {
    const limit = handle(new ReviewLimitError("Pull request diff is too large to review."));
    const payload = handle(Object.assign(new Error("request entity too large"), {
      type: "entity.too.large",
      status: 413,
    }));

    assert.equal(limit.statusCode, 422);
    assert.equal(limit.body?.error.code, "GITHUB_UNPROCESSABLE");
    assert.equal(payload.statusCode, 400);
    assert.equal(payload.body?.error.code, "VALIDATION_ERROR");
    assert.equal(payload.body?.error.message, "Request body is too large.");
  });
});
