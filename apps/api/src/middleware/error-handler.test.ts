import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ApiErrorResponse } from "@reviewpilot/shared";
import { Prisma } from "../generated/prisma/client.js";
import { NotFoundError } from "../errors/not-found.error.js";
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
});
