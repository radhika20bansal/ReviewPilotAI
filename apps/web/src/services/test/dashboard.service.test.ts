import { beforeEach, describe, expect, it } from "vitest";
import {
  apiError,
  makeDashboardOverview,
  makeDashboardRecentReview,
} from "../../test/fixtures";
import { fail, mockApi, ok } from "../../test/mock-api";
import { getDashboardOverview, getDashboardRecentReviews } from "../dashboard.service";

let server: ReturnType<typeof mockApi>;

beforeEach(() => {
  server = mockApi();
});

describe("dashboard service", () => {
  it("loads overview statistics", async () => {
    const overview = makeDashboardOverview();
    server.on("/api/dashboard/overview", ok({ data: overview }));
    await expect(getDashboardOverview()).resolves.toEqual(overview);
  });

  it("loads recent reviews", async () => {
    const reviews = [makeDashboardRecentReview(), makeDashboardRecentReview({ id: 8 })];
    server.on("/api/dashboard/recent-reviews", ok({ data: reviews }));
    await expect(getDashboardRecentReviews()).resolves.toEqual(reviews);
  });

  it("accepts empty recent reviews and zero overview counts", async () => {
    await expect(getDashboardRecentReviews()).resolves.toEqual([]);
    await expect(getDashboardOverview()).resolves.toMatchObject({
      reviews: { total: 0 },
      findings: { total: 0 },
    });
  });

  it.each([
    ["a missing envelope", makeDashboardOverview()],
    ["a negative count", { data: { ...makeDashboardOverview(), repositories: -1 } }],
    ["an unknown agent", { data: { ...makeDashboardOverview(), agents: [{ agentName: "lint", completed: 0, failed: 0, running: 0, pending: 0 }] } }],
  ])("rejects overview responses with %s", async (_name, body) => {
    server.on("/api/dashboard/overview", ok(body));
    await expect(getDashboardOverview()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("preserves dashboard API errors", async () => {
    server.on(
      "/api/dashboard/overview",
      fail(503, apiError("DATABASE_UNAVAILABLE", "Database is unavailable. Try again later.")),
    );
    await expect(getDashboardOverview()).rejects.toMatchObject({
      status: 503,
      code: "DATABASE_UNAVAILABLE",
    });
  });
});
