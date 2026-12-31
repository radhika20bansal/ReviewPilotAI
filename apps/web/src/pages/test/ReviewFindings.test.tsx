import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REVIEW_POLL_INTERVAL_MS } from "../../utils/review";
import {
  apiError,
  makeExecution,
  makeFinding,
  makePullRequestDetails,
  makeReview,
} from "../../test/fixtures";
import { deferred, fail, mockApi, ok, type MockReply } from "../../test/mock-api";
import { renderApp } from "../../test/render";
import type { StoredFinding, StoredReview } from "../../types/review";

const REVIEW = "/api/reviews/7";
const FINDINGS = "/api/reviews/7/findings";
const PULL = "/api/github/repos/acme/web-app/pulls/42";
const ROUTE = "/reviews/7";

const findings: StoredFinding[] = [
  makeFinding({
    id: 1,
    severity: "CRITICAL",
    category: "injection",
    agentName: "security",
    agentExecutionId: 11,
    title: "SQL injection",
    description: "User input is interpolated into a query.",
    filePath: "src/db.ts",
    startLine: 20,
    endLine: 22,
    suggestion: "Use a parameterised query.",
  }),
  makeFinding({
    id: 2,
    severity: "HIGH",
    category: "secrets",
    agentName: "security",
    title: "Hardcoded secret",
    description: "A credential is assigned in source and may be leaked.",
    filePath: "src/config.ts",
    startLine: 12,
    endLine: 14,
    suggestion: "Load the secret from configuration.",
  }),
  makeFinding({
    id: 3,
    severity: "MEDIUM",
    category: "complexity",
    agentName: "performance",
    agentExecutionId: 12,
    title: "Nested loop over items",
    description: "The change walks the same collection twice.",
    filePath: "src/list.ts",
    startLine: 8,
    endLine: 8,
    suggestion: "Index the collection before iterating.",
  }),
  makeFinding({
    id: 4,
    severity: "LOW",
    category: "maintainability",
    agentName: "code-quality",
    agentExecutionId: 13,
    title: "TODO left in code",
    description: "A TODO comment remains in the changed file.",
    filePath: "src/app.ts",
    startLine: 4,
    endLine: 4,
    suggestion: "Finish the outstanding work or file a follow-up.",
  }),
  makeFinding({
    id: 5,
    severity: "INFO",
    category: "correctness",
    agentName: "bug",
    agentExecutionId: 10,
    title: "Unreachable branch",
    description: "This branch cannot run with the current conditions.",
    filePath: null,
    startLine: null,
    endLine: null,
    suggestion: null,
  }),
];

let server: ReturnType<typeof mockApi>;
const serveReview = (review: StoredReview) => server.on(REVIEW, ok({ data: review }));
const serveFindings = (value: StoredFinding[] | MockReply) =>
  server.on(FINDINGS, Array.isArray(value) ? ok({ data: value }) : value);

const openFindings = async () => {
  await screen.findByRole("region", { name: "Overall status" });
  const heading = await screen.findByRole("heading", { name: "Findings" });
  return within(heading.closest("section")!);
};

const findingCards = async () =>
  within(await screen.findByRole("list", { name: "Findings" })).getAllByRole("listitem");

const chooseSelect = async (
  user: ReturnType<typeof renderApp>["user"],
  label: string,
  option: string,
) => {
  await user.click(screen.getByRole("combobox", { name: label }));
  await user.click(await screen.findByTitle(option));
};

beforeEach(() => {
  server = mockApi();
  server.on("/api/github/repos", ok({ data: [], pagination: { page: 1, perPage: 20, hasNextPage: false } }));
  server.on(PULL, ok({ data: makePullRequestDetails() }));
  serveReview(makeReview({ findingCount: findings.length }));
  serveFindings(findings);
});

describe("review findings", () => {
  it("shows a loading state and then persisted findings", async () => {
    const pending = deferred<MockReply>();
    server.on(FINDINGS, () => pending.promise);
    renderApp(ROUTE);
    await screen.findByRole("region", { name: "Overall status" });
    expect(await screen.findByRole("status", { name: "Loading findings" })).toBeInTheDocument();
    expect(screen.queryByText("No findings detected")).not.toBeInTheDocument();

    pending.resolve(ok({ data: findings }));
    const section = await openFindings();
    expect(section.queryByRole("status", { name: "Loading findings" })).not.toBeInTheDocument();
    expect(await findingCards()).toHaveLength(5);
    expect(server.requestsTo(FINDINGS)).toHaveLength(1);
    expect(section.getByText("5 findings")).toBeInTheDocument();
  });

  it("shows severity counts and a distribution from persisted findings", async () => {
    renderApp(ROUTE);
    const section = await openFindings();
    const summary = within(section.getByRole("region", { name: "Severity summary" }));
    expect(summary.getByText("Critical").closest("li")).toHaveTextContent("1");
    expect(summary.getByText("High").closest("li")).toHaveTextContent("1");
    expect(summary.getByText("Medium").closest("li")).toHaveTextContent("1");
    expect(summary.getByText("Low").closest("li")).toHaveTextContent("1");
    expect(summary.getByText("Info").closest("li")).toHaveTextContent("1");
    expect(summary.getByText("Total findings").closest("li")).toHaveTextContent("5");
    expect(summary.getByRole("img", { name: "Severity distribution" })).toBeInTheDocument();
  });

  it("renders finding details, attribution, locations and GitHub links", async () => {
    const { user } = renderApp(ROUTE);
    const cards = await findingCards();
    expect(within(cards[0]!).getByRole("heading", { name: "SQL injection" })).toBeInTheDocument();
    expect(within(cards[0]!).getByText("Critical")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("Injection")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("Security analysis")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("src/db.ts:20-22")).toBeInTheDocument();

    await user.click(within(cards[0]!).getByRole("button", { name: "Show details for SQL injection" }));
    expect(within(cards[0]!).getByText("User input is interpolated into a query.")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("Suggested remediation")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("Use a parameterised query.")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("Lines 20–22")).toBeInTheDocument();
    expect(within(cards[0]!).getByRole("link", { name: /View on GitHub/ })).toHaveAttribute(
      "href",
      "https://github.com/acme/web-app/blob/abcdef1234567890/src/db.ts#L20-L22",
    );

    const info = within(cards[4]!);
    expect(info.getByText("Bug detection")).toBeInTheDocument();
    expect(info.getByText("No file location recorded.")).toBeInTheDocument();
    await user.click(info.getByRole("button", { name: "Show details for Unreachable branch" }));
    expect(info.getByText("No remediation suggestion was recorded.")).toBeInTheDocument();
    expect(info.queryByRole("button", { name: /Copy location/ })).not.toBeInTheDocument();
    expect(info.queryByRole("link", { name: /View on GitHub/ })).not.toBeInTheDocument();
  });

  it("does not infer agent attribution from category or severity", async () => {
    serveFindings([
      makeFinding({
        agentName: "bug",
        category: "secrets",
        severity: "CRITICAL",
        title: "Unexpected null",
      }),
    ]);
    renderApp(ROUTE);
    const [card] = await findingCards();
    expect(within(card!).getByText("Bug detection")).toBeInTheDocument();
    expect(within(card!).queryByText("Security analysis")).not.toBeInTheDocument();
  });

  it("filters findings by severity, category, agent and search", async () => {
    const { user, location } = renderApp(ROUTE);
    await findingCards();

    await chooseSelect(user, "Filter by severity", "High");
    expect(await findingCards()).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Hardcoded secret" })).toBeInTheDocument();
    expect(location()).toBe(`${ROUTE}?severity=HIGH`);
    expect(server.requestsTo(FINDINGS)).toHaveLength(1);

    await chooseSelect(user, "Filter by severity", "All severities");
    await chooseSelect(user, "Filter by category", "Complexity");
    expect(await findingCards()).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Nested loop over items" })).toBeInTheDocument();

    await chooseSelect(user, "Filter by category", "All categories");
    await chooseSelect(user, "Filter by agent", "Code quality analysis");
    expect(await findingCards()).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "TODO left in code" })).toBeInTheDocument();

    await chooseSelect(user, "Filter by agent", "All agents");
    await user.type(screen.getByRole("textbox", { name: "Search findings" }), "config.ts");
    expect(await findingCards()).toHaveLength(1);
    expect(screen.getByText("1 of 5 findings")).toBeInTheDocument();

    await chooseSelect(user, "Filter by severity", "Critical");
    expect(await screen.findByText("No matching findings")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Clear filters" })[0]!);
    expect(await findingCards()).toHaveLength(5);
    expect(location()).toBe(ROUTE);
  });

  it("applies combined filters from the URL", async () => {
    renderApp(`${ROUTE}?severity=HIGH&category=secrets&agent=security&q=credential`);
    const cards = await findingCards();
    expect(cards).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Hardcoded secret" })).toBeInTheDocument();
    expect(screen.getByText("1 of 5 findings")).toBeInTheDocument();
  });

  it("copies a finding location", async () => {
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    const { user } = renderApp(ROUTE);
    const [card] = await findingCards();
    await user.click(within(card!).getByRole("button", { name: "Show details for SQL injection" }));
    await user.click(within(card!).getByRole("button", { name: "Copy location src/db.ts:20-22" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("src/db.ts:20-22"));
    expect(within(card!).getByRole("button", { name: "Copy location src/db.ts:20-22" })).toHaveTextContent(
      "Copied",
    );
  });

  it("handles a finding with a file path but no line numbers", async () => {
    serveFindings([
      makeFinding({
        title: "File-level issue",
        filePath: "src/app.ts",
        startLine: null,
        endLine: null,
      }),
    ]);
    const { user } = renderApp(ROUTE);
    const [card] = await findingCards();
    expect(within(card!).getByText("src/app.ts")).toBeInTheDocument();
    await user.click(within(card!).getByRole("button", { name: "Show details for File-level issue" }));
    expect(within(card!).queryByText(/^Lines? /)).not.toBeInTheDocument();
    expect(within(card!).getByRole("link", { name: /View on GitHub/ })).toHaveAttribute(
      "href",
      "https://github.com/acme/web-app/blob/abcdef1234567890/src/app.ts",
    );
  });
});

describe("review finding states", () => {
  it("does not treat a pending review as a clean review", async () => {
    serveReview(makeReview({ status: "PENDING" }));
    serveFindings([]);
    renderApp(ROUTE);
    const section = await openFindings();
    expect(await section.findByText("Findings not yet available")).toBeInTheDocument();
    expect(section.queryByText("No findings detected")).not.toBeInTheDocument();
    expect(section.queryByRole("region", { name: "Severity summary" })).not.toBeInTheDocument();
  });

  it("shows partial findings while a review is running", async () => {
    serveReview(makeReview({ status: "RUNNING", findingCount: 1 }));
    serveFindings([findings[1]!]);
    renderApp(ROUTE);
    const section = await openFindings();
    expect(await section.findByText("Findings are still being collected")).toBeInTheDocument();
    expect(await findingCards()).toHaveLength(1);
    expect(section.queryByText("No findings detected")).not.toBeInTheDocument();
  });

  it("shows a completed review with zero findings", async () => {
    serveFindings([]);
    renderApp(ROUTE);
    expect(await screen.findByText("No findings detected")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Findings" })).not.toBeInTheDocument();
  });

  it("shows partial findings when the review failed", async () => {
    serveReview(
      makeReview({
        status: "FAILED",
        findingCount: 1,
        executions: [
          makeExecution("bug", { status: "FAILED" }),
          makeExecution("security", { status: "FAILED" }),
          makeExecution("performance", { status: "FAILED" }),
          makeExecution("code-quality", { status: "FAILED" }),
        ],
      }),
    );
    serveFindings([findings[0]!]);
    renderApp(ROUTE);
    const section = await openFindings();
    expect(await section.findByText("Partial findings from a failed review")).toBeInTheDocument();
    expect(await findingCards()).toHaveLength(1);
    expect(section.queryByText("No findings detected")).not.toBeInTheDocument();
  });

  it("does not call a failed review with no findings clean", async () => {
    serveReview(makeReview({ status: "FAILED" }));
    serveFindings([]);
    renderApp(ROUTE);
    expect(await screen.findByText("No findings were collected")).toBeInTheDocument();
    expect(screen.queryByText("No findings detected")).not.toBeInTheDocument();
  });

  it("keeps findings from completed agents when another agent failed", async () => {
    serveReview(
      makeReview({
        findingCount: 1,
        executions: [
          makeExecution("bug"),
          makeExecution("security"),
          makeExecution("performance"),
          makeExecution("code-quality", { status: "FAILED" }),
        ],
      }),
    );
    serveFindings([findings[1]!]);
    renderApp(ROUTE);
    const section = await openFindings();
    expect(await section.findByText(/Code quality analysis failed/)).toBeInTheDocument();
    expect(await findingCards()).toHaveLength(1);
  });

  it("keeps an incomplete empty review distinct from a clean review", async () => {
    serveReview(
      makeReview({
        executions: [
          makeExecution("bug"),
          makeExecution("security"),
          makeExecution("performance"),
          makeExecution("code-quality", { status: "FAILED" }),
        ],
      }),
    );
    serveFindings([]);
    renderApp(ROUTE);
    expect(await screen.findByText("No findings from completed agents")).toBeInTheDocument();
    expect(screen.queryByText("No findings detected")).not.toBeInTheDocument();
  });

  it.each<[MockReply, string]>([
    [fail(500, apiError("INTERNAL_ERROR", "Unexpected server error.")), "Something went wrong on the server. Try again in a moment."],
    [fail(503, apiError("DATABASE_UNAVAILABLE", "Database is unavailable.")), "Database is unavailable."],
    ["network-error", "Unable to reach the ReviewPilot API. Check that the server is running."],
    [ok({ data: [{ ...makeFinding(), severity: "SEVERE" }] }), "The API returned an unexpected response."],
  ])("recovers from a findings load error (%#)", async (reply, message) => {
    serveFindings(reply);
    const { user } = renderApp(ROUTE);
    const section = await openFindings();
    expect(await section.findByText(message)).toBeInTheDocument();
    expect(section.queryByText("No findings detected")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Overall status" })).toBeInTheDocument();

    serveFindings(findings);
    await user.click(section.getByRole("button", { name: /Retry/ }));
    expect(await findingCards()).toHaveLength(5);
  });
});

describe("findings polling", () => {
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("polls findings while the review is running and stops after it finishes", async () => {
    serveReview(makeReview({ status: "RUNNING" }));
    serveFindings([]);
    renderApp(ROUTE);
    expect(await screen.findByText("Findings not yet available")).toBeInTheDocument();
    expect(server.requestsTo(FINDINGS)).toHaveLength(1);

    serveFindings([findings[1]!]);
    await advance(REVIEW_POLL_INTERVAL_MS);
    expect(await screen.findByText("Hardcoded secret")).toBeInTheDocument();
    expect(server.requestsTo(FINDINGS).length).toBeGreaterThan(1);

    const polled = server.requestsTo(FINDINGS).length;
    serveReview(makeReview({ status: "COMPLETED", findingCount: 1 }));
    await advance(REVIEW_POLL_INTERVAL_MS);
    await screen.findByText("The review finished. All 4 agents completed successfully.");
    const afterFinish = server.requestsTo(FINDINGS).length;
    await advance(REVIEW_POLL_INTERVAL_MS * 5);
    expect(server.requestsTo(FINDINGS).length).toBe(afterFinish);
    expect(afterFinish).toBeGreaterThanOrEqual(polled);
  });
});
