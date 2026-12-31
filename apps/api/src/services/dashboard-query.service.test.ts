import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  toAgentStats,
  toFindingStats,
  toReviewStats,
} from "./dashboard-query.service.js";

describe("dashboard aggregation mapping", () => {
  it("returns zero review counts for an empty groupBy result", () => {
    assert.deepEqual(toReviewStats([]), {
      total: 0,
      completed: 0,
      failed: 0,
      pending: 0,
      running: 0,
    });
  });

  it("sums mixed review statuses without double counting", () => {
    assert.deepEqual(
      toReviewStats([
        { status: "COMPLETED", _count: { _all: 4 } },
        { status: "FAILED", _count: { _all: 2 } },
        { status: "PENDING", _count: { _all: 1 } },
        { status: "RUNNING", _count: { _all: 3 } },
      ]),
      {
        total: 10,
        completed: 4,
        failed: 2,
        pending: 1,
        running: 3,
      },
    );
  });

  it("returns zero finding counts for an empty groupBy result", () => {
    assert.deepEqual(toFindingStats([]), {
      total: 0,
      critical: 0,
      high: 0,
      medium: 0,
      low: 0,
      info: 0,
    });
  });

  it("sums findings by the Prisma severity enum", () => {
    assert.deepEqual(
      toFindingStats([
        { severity: "CRITICAL", _count: { _all: 2 } },
        { severity: "HIGH", _count: { _all: 3 } },
        { severity: "MEDIUM", _count: { _all: 1 } },
        { severity: "LOW", _count: { _all: 4 } },
        { severity: "INFO", _count: { _all: 5 } },
      ]),
      {
        total: 15,
        critical: 2,
        high: 3,
        medium: 1,
        low: 4,
        info: 5,
      },
    );
  });

  it("returns zeros for all four agents when no executions exist", () => {
    assert.deepEqual(toAgentStats([]), [
      { agentName: "bug", completed: 0, failed: 0, running: 0, pending: 0 },
      { agentName: "security", completed: 0, failed: 0, running: 0, pending: 0 },
      { agentName: "performance", completed: 0, failed: 0, running: 0, pending: 0 },
      { agentName: "code-quality", completed: 0, failed: 0, running: 0, pending: 0 },
    ]);
  });

  it("counts execution statuses per specialised agent and ignores unknown names", () => {
    const stats = toAgentStats([
      { agentName: "bug", status: "COMPLETED", _count: { _all: 5 } },
      { agentName: "bug", status: "FAILED", _count: { _all: 1 } },
      { agentName: "security", status: "RUNNING", _count: { _all: 2 } },
      { agentName: "performance", status: "PENDING", _count: { _all: 3 } },
      { agentName: "code-quality", status: "COMPLETED", _count: { _all: 4 } },
      { agentName: "lint", status: "COMPLETED", _count: { _all: 9 } },
    ]);

    assert.deepEqual(stats.find((agent) => agent.agentName === "bug"), {
      agentName: "bug",
      completed: 5,
      failed: 1,
      running: 0,
      pending: 0,
    });
    assert.deepEqual(stats.find((agent) => agent.agentName === "security"), {
      agentName: "security",
      completed: 0,
      failed: 0,
      running: 2,
      pending: 0,
    });
    assert.deepEqual(stats.find((agent) => agent.agentName === "performance"), {
      agentName: "performance",
      completed: 0,
      failed: 0,
      running: 0,
      pending: 3,
    });
    assert.deepEqual(stats.find((agent) => agent.agentName === "code-quality"), {
      agentName: "code-quality",
      completed: 4,
      failed: 0,
      running: 0,
      pending: 0,
    });
    assert.equal(stats.length, 4);
  });
});
