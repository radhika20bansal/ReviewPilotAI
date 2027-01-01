import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { fail, mockApi } from "../../test/mock-api";
import { renderApp } from "../../test/render";

let server: ReturnType<typeof mockApi>;

beforeEach(() => {
  server = mockApi();
  server.on("/api/auth/me", fail(401, { error: { code: "UNAUTHENTICATED", message: "Sign in with GitHub to continue." } }));
});

describe("LoginPage", () => {
  it("shows a GitHub login action for signed-out users", async () => {
    renderApp("/login", { authenticated: false });

    expect(await screen.findByRole("link", { name: /Login with GitHub/ })).toHaveAttribute(
      "href",
      "/api/auth/github",
    );
  });

  it("explains missing GitHub OAuth configuration", async () => {
    renderApp("/login?error=OAUTH_NOT_CONFIGURED", { authenticated: false });

    expect(
      await screen.findByText(
        "GitHub sign-in is not configured. Create a GitHub OAuth App and set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env.",
      ),
    ).toBeInTheDocument();
  });

  it("explains a denied GitHub authorization", async () => {
    renderApp("/login?error=OAUTH_DENIED", { authenticated: false });

    expect(
      await screen.findByText("GitHub login was cancelled or the requested permissions were denied."),
    ).toBeInTheDocument();
  });

  it("redirects signed-out users away from the dashboard", async () => {
    renderApp("/", { authenticated: false });

    expect(await screen.findByRole("link", { name: /Login with GitHub/ })).toBeInTheDocument();
  });
});
