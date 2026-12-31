import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  apiError,
  makePullRequestDetails,
  makeReview,
  makeReviewSummary,
  paginated,
} from "../../test/fixtures";
import { deferred, fail, mockApi, ok, type MockReply } from "../../test/mock-api";
import { renderApp } from "../../test/render";

const PULL = "/api/github/repos/acme/web-app/pulls/42";
const REVIEWS = "/api/reviews/repos/acme/web-app/pulls/42";
const START = `POST ${REVIEWS}`;
const ROUTE = "/pull-requests/acme/web-app/42";

const created: MockReply = { status: 201, body: { data: makeReview() } };
const conflict = fail(409, apiError("DATABASE_CONFLICT", "A review is already running for this pull request."));
const stale = fail(
  422,
  apiError("GITHUB_UNPROCESSABLE", "Pull request head changed while the review was starting. Retry the review."),
);

let server: ReturnType<typeof mockApi>;
const submissions = () => server.requestsTo(REVIEWS, "POST").length;

beforeEach(() => {
  server = mockApi();
  server.on("/api/github/repos", ok(paginated([])));
  server.on("/api/github/repos/acme/web-app/pulls", ok(paginated([])));
  server.on(PULL, ok({ data: makePullRequestDetails() }));
  server.on(START, created);
  server.on("/api/reviews/7", ok({ data: makeReview() }));
  server.on("/api/reviews/7/findings", ok({ data: [] }));
  server.on("/api/reviews/9/findings", ok({ data: [] }));
});

async function openDialog() {
  const view = renderApp(ROUTE);
  await view.user.click(await screen.findByRole("button", { name: /Start review/ }));
  const dialog = await screen.findByRole("dialog", { name: "Start a review?" });
  return { ...view, dialog: within(dialog) };
}

async function confirm(reply: MockReply) {
  server.on(START, reply);
  const view = await openDialog();
  await view.user.click(view.dialog.getByRole("button", { name: "Confirm and start" }));
  return view;
}

describe("review confirmation", () => {
  it("describes the pull request, the agents and where results go", async () => {
    const { dialog } = await openDialog();
    expect(dialog.getByText("acme/web-app")).toBeInTheDocument();
    expect(dialog.getByText("#42")).toBeInTheDocument();
    expect(dialog.getByText("Add checkout validation")).toBeInTheDocument();
    expect(dialog.getByText("abcdef1234567890")).toBeInTheDocument();

    const agents = within(dialog.getByRole("list", { name: "Four specialised agents will run" }));
    expect(agents.getAllByRole("listitem")).toHaveLength(4);
    for (const name of ["Bug detection", "Security analysis", "Performance analysis", "Code quality analysis"]) {
      expect(agents.getByText(name)).toBeInTheDocument();
    }
    expect(dialog.getByText(/Stored locally/)).toBeInTheDocument();
    expect(dialog.getByText(/does not publish comments to GitHub or approve the pull request/)).toBeInTheDocument();
    expect(submissions()).toBe(0);
  });

  it("closes on cancel without starting a review", async () => {
    const { user, dialog, location } = await openDialog();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(submissions()).toBe(0);
    expect(location()).toBe(ROUTE);
  });
});

describe("starting a review", () => {
  it("creates the review and opens its details page", async () => {
    const { location } = await confirm(created);
    expect(await screen.findByRole("heading", { name: "Review #7" })).toBeInTheDocument();
    expect(location()).toBe("/reviews/7");
    expect(submissions()).toBe(1);

    const status = within(screen.getByRole("region", { name: "Overall status" }));
    expect(status.getByText("Review ID: 7")).toBeInTheDocument();
    expect(status.getByText("Completed")).toBeInTheDocument();
    // The creation response and the cached pull request are reused.
    expect(server.requestsTo("/api/reviews/7")).toHaveLength(0);
    expect(server.requestsTo(PULL)).toHaveLength(1);
  });

  it("blocks repeated submissions and cancelling while the request is in flight", async () => {
    const pending = deferred<MockReply>();
    server.on(START, () => pending.promise);
    const { dialog, location } = await openDialog();

    const button = dialog.getByRole("button", { name: "Confirm and start" });
    fireEvent.click(button);
    fireEvent.click(button);

    const running = await dialog.findByRole("button", { name: /Running review/ });
    fireEvent.click(running);
    expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(dialog.getByText(/Fetching the latest changes/)).toBeInTheDocument();
    expect(submissions()).toBe(1);

    pending.resolve(created);
    await waitFor(() => expect(location()).toBe("/reviews/7"));
    expect(submissions()).toBe(1);
  });

  it("does not redirect after the user leaves and keeps the guard on return", async () => {
    const pending = deferred<MockReply>();
    server.on(START, () => pending.promise);
    const { user, dialog, router, location } = await openDialog();
    await user.click(dialog.getByRole("button", { name: "Confirm and start" }));

    await act(() => router.navigate("/settings"));
    await act(() => router.navigate(ROUTE));
    expect(await screen.findByText("A review for this pull request is still running.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Start review/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await act(async () => pending.resolve(created));
    await waitFor(() =>
      expect(screen.queryByText("A review for this pull request is still running.")).not.toBeInTheDocument(),
    );
    expect(location()).toBe(ROUTE);
    expect(submissions()).toBe(1);
  });
});

describe("review start errors", () => {
  it("shows a server error, waits for a manual retry and then succeeds", async () => {
    const { user, dialog, location } = await confirm(fail(500, apiError("INTERNAL_ERROR", "Unexpected server error.")));
    expect(await dialog.findByText("Could not start the review")).toBeInTheDocument();
    expect(dialog.getByText(/may still have been created/)).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Check review history" })).toBeInTheDocument();
    expect(submissions()).toBe(1);
    expect(location()).toBe(ROUTE);

    server.on(START, created);
    await user.click(dialog.getByRole("button", { name: /Retry/ }));
    await waitFor(() => expect(location()).toBe("/reviews/7"));
    expect(submissions()).toBe(2);
  });

  it("clears the error when the dialog is reopened", async () => {
    const { user, dialog } = await confirm("network-error");
    expect(await dialog.findByText("Could not reach ReviewPilot")).toBeInTheDocument();
    expect(dialog.getByText(/Check review history before retrying/)).toBeInTheDocument();
    await user.click(dialog.getByText("Close"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: /Start review/ }));
    const reopened = within(await screen.findByRole("dialog"));
    expect(reopened.queryByText("Could not reach ReviewPilot")).not.toBeInTheDocument();
    expect(reopened.getByRole("button", { name: "Confirm and start" })).toBeEnabled();
  });

  it.each<[string, MockReply, string, boolean]>([
    ["invalid parameters", fail(400, apiError("VALIDATION_ERROR", "Invalid request parameters.")), "Invalid repository or pull request", false],
    ["a missing pull request", fail(404, apiError("GITHUB_NOT_FOUND", "Not found.")), "Repository or pull request not found", false],
    ["a rate limit", fail(429, apiError("GITHUB_RATE_LIMITED", "GitHub API rate limit exceeded.")), "GitHub rate limit reached", true],
    ["a GitHub outage", fail(502, apiError("GITHUB_UNAVAILABLE", "GitHub request failed.")), "GitHub is not responding", true],
    ["a timeout", "timeout", "The review request timed out", true],
    ["an oversized diff", fail(422, apiError("GITHUB_UNPROCESSABLE", "Pull request diff is too large to review.")), "Pull request is too large to review", false],
    ["a malformed response", { status: 201, body: { data: { id: 7 } } }, "Unexpected response from the server", true],
  ])("explains %s", async (_name, reply, title, retryable) => {
    const { dialog, location } = await confirm(reply);
    const alert = within(await dialog.findByRole("alert"));
    expect(alert.getByText(title)).toBeInTheDocument();
    expect(alert.queryByRole("button", { name: /Retry/ }) !== null).toBe(retryable);
    expect(submissions()).toBe(1);
    expect(location()).toBe(ROUTE);
  });

  it("links back to the pull request list when the pull request is missing", async () => {
    const { user, dialog, location } = await confirm(fail(404, apiError("GITHUB_NOT_FOUND", "Not found.")));
    await user.click(await dialog.findByRole("button", { name: "Back to pull requests" }));
    expect(location()).toBe("/pull-requests/acme/web-app");
  });
});

describe("duplicate review conflict", () => {
  it("offers the running review", async () => {
    server.on(`GET ${REVIEWS}`, ok(paginated([makeReviewSummary({ id: 9, status: "RUNNING" })])));
    server.on("/api/reviews/9", ok({ data: makeReview({ id: 9, status: "RUNNING" }) }));
    const { user, dialog, location } = await confirm(conflict);

    expect(await dialog.findByText("A review is already running")).toBeInTheDocument();
    expect(dialog.getByText(/this pull request and head commit is already running/)).toBeInTheDocument();
    await user.click(await dialog.findByRole("button", { name: "View existing review #9" }));
    expect(location()).toBe("/reviews/9");
    expect(await screen.findByText("The review is in progress.")).toBeInTheDocument();
    expect(submissions()).toBe(1);
  });

  it("uses a review ID supplied in the error details", async () => {
    const { dialog } = await confirm(
      fail(409, {
        error: {
          code: "DATABASE_CONFLICT",
          message: "A review is already running for this pull request.",
          details: [{ path: "reviewId", message: "12" }],
        },
      }),
    );
    expect(await dialog.findByRole("button", { name: "View existing review #12" })).toBeInTheDocument();
    expect(server.requestsTo(REVIEWS, "GET")).toHaveLength(0);
  });

  it("allows a retry when no existing review is found", async () => {
    server.on(`GET ${REVIEWS}`, ok(paginated([])));
    const { user, dialog, location } = await confirm(conflict);
    expect(await dialog.findByText(/No running review was found/)).toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: /View/ })).not.toBeInTheDocument();

    server.on(START, created);
    await user.click(dialog.getByRole("button", { name: /Start a new review/ }));
    await waitFor(() => expect(location()).toBe("/reviews/7"));
  });

  it("offers the latest review when the conflicting one has finished", async () => {
    server.on(`GET ${REVIEWS}`, ok(paginated([makeReviewSummary({ id: 5 })])));
    const { dialog } = await confirm(conflict);
    expect(await dialog.findByRole("button", { name: "View latest review #5" })).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: /Start a new review/ })).toBeInTheDocument();
  });

  it("recovers when looking up the existing review fails", async () => {
    server.on(`GET ${REVIEWS}`, fail(503, apiError("DATABASE_UNAVAILABLE", "Database is unavailable.")));
    const { user, dialog } = await confirm(conflict);
    const checkAgain = await dialog.findByRole("button", { name: "Check again" });

    server.on(`GET ${REVIEWS}`, ok(paginated([makeReviewSummary({ id: 9, status: "RUNNING" })])));
    await user.click(checkAgain);
    expect(await dialog.findByRole("button", { name: "View existing review #9" })).toBeInTheDocument();
  });
});

describe("pull request changed during preparation", () => {
  it("explains the change, reloads the head commit and retries on request", async () => {
    server.on(START, () => {
      server.on(PULL, ok({ data: makePullRequestDetails({ headSha: "fedcba0987654321" }) }));
      return stale;
    });
    const { user, dialog, location } = await openDialog();
    await user.click(dialog.getByRole("button", { name: "Confirm and start" }));

    expect(await dialog.findByText("The pull request changed")).toBeInTheDocument();
    expect(dialog.getByText(/changed while the review was being prepared. Retry/)).toBeInTheDocument();
    expect(await dialog.findByText("fedcba0987654321")).toBeInTheDocument();
    expect(submissions()).toBe(1);

    server.on(START, created);
    await user.click(dialog.getByRole("button", { name: /Retry review/ }));
    await waitFor(() => expect(location()).toBe("/reviews/7"));
    expect(submissions()).toBe(2);
  });
});
