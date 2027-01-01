import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { ApiErrorResponse, ApiResponse, AuthSession } from "@reviewpilot/shared";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import { prisma } from "../services/database.service.js";
import { hashToken } from "../services/crypto.service.js";

const uniqueGithubId = (): number => 9_300_000_000 + Math.floor(Math.random() * 100_000_000);

let server: Server;
let baseUrl: string;
const createdAccountIds: number[] = [];
const originalFetch = globalThis.fetch;

const cookieValue = (response: Response, name: string): string | undefined => {
  const cookies = response.headers.getSetCookie();
  const match = cookies.find((cookie) => cookie.startsWith(`${name}=`));
  return match?.split(";")[0];
};

const json = async <T>(path: string, init?: RequestInit): Promise<{ status: number; body: T; response: Response }> => {
  const response = await fetch(`${baseUrl}${path}`, { redirect: "manual", ...init });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as T,
    response,
  };
};

const mockGithubOauth = (profile: { id: number; login: string }) => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://github.com/login/oauth/access_token")) {
      return new Response(JSON.stringify({ access_token: "gho_test_access_token", scope: "read:user,repo", token_type: "bearer" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.startsWith("https://api.github.com/user")) {
      return new Response(
        JSON.stringify({
          id: profile.id,
          login: profile.login,
          type: "User",
          avatar_url: "https://example.com/avatar.png",
          html_url: `https://github.com/${profile.login}`,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return originalFetch(input, init);
  }) as typeof fetch;
};

before(async () => {
  env.githubClientId = "test-github-client-id";
  env.githubClientSecret = "test-github-client-secret";
  server = createServer(createApp());
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  globalThis.fetch = originalFetch;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  if (createdAccountIds.length > 0) {
    await prisma.account.deleteMany({ where: { id: { in: createdAccountIds } } });
  }
  await prisma.$disconnect();
});

describe("auth API", () => {
  it("rejects unauthenticated access to protected endpoints", async () => {
    const { status, body } = await json<ApiErrorResponse>("/api/dashboard/overview");

    assert.equal(status, 401);
    assert.equal(body.error.code, "UNAUTHENTICATED");
    assert.equal(JSON.stringify(body).includes("token"), false);
  });

  it("redirects to login when GitHub OAuth is not configured", async () => {
    const previousId = env.githubClientId;
    const previousSecret = env.githubClientSecret;
    env.githubClientId = "replace-with-github-oauth-client-id";
    env.githubClientSecret = "replace-with-github-oauth-client-secret";

    try {
      const response = await fetch(`${baseUrl}/api/auth/github`, { redirect: "manual" });
      assert.equal(response.status, 302);
      assert.equal(
        response.headers.get("location"),
        "http://localhost:5173/login?error=OAUTH_NOT_CONFIGURED",
      );
    } finally {
      env.githubClientId = previousId;
      env.githubClientSecret = previousSecret;
    }
  });

  it("starts GitHub OAuth with a state cookie and redirect", async () => {
    const response = await fetch(`${baseUrl}/api/auth/github`, { redirect: "manual" });
    const location = response.headers.get("location") ?? "";
    const stateCookie = cookieValue(response, "rp_oauth_state");

    assert.equal(response.status, 302);
    assert.match(location, /^https:\/\/github\.com\/login\/oauth\/authorize\?/);
    assert.match(location, /state=/);
    assert.ok(stateCookie);
    assert.match(response.headers.getSetCookie().join(";"), /HttpOnly/i);
    assert.equal(location.includes("client_secret"), false);
  });

  it("rejects a callback with an invalid state", async () => {
    const response = await fetch(`${baseUrl}/api/auth/github/callback?code=abc&state=wrong`, {
      redirect: "manual",
    });

    assert.equal(response.status, 302);
    assert.match(response.headers.get("location") ?? "", /error=OAUTH_INVALID_STATE/);
  });

  it("redirects to login when GitHub permissions are denied", async () => {
    const response = await fetch(`${baseUrl}/api/auth/github/callback?error=access_denied&state=abc`, {
      redirect: "manual",
    });

    assert.equal(response.status, 302);
    assert.match(response.headers.get("location") ?? "", /error=OAUTH_DENIED/);
  });

  it("creates one account per GitHub numeric ID and updates renamed logins", async () => {
    const githubId = uniqueGithubId();
    mockGithubOauth({ id: githubId, login: "first-login" });

    const start = await fetch(`${baseUrl}/api/auth/github`, { redirect: "manual" });
    const authorize = new URL(start.headers.get("location") ?? "https://github.com");
    const state = authorize.searchParams.get("state");
    const stateCookie = cookieValue(start, "rp_oauth_state");
    assert.ok(state);
    assert.ok(stateCookie);

    const callback = await fetch(`${baseUrl}/api/auth/github/callback?code=ok&state=${state}`, {
      redirect: "manual",
      headers: { cookie: stateCookie },
    });
    const sessionCookie = cookieValue(callback, "rp_session");
    assert.equal(callback.status, 302);
    assert.equal(callback.headers.get("location"), "http://localhost:5173/");
    assert.ok(sessionCookie);
    assert.match(callback.headers.getSetCookie().join(";"), /HttpOnly/i);
    assert.equal(callback.headers.getSetCookie().join(";").includes("gho_test_access_token"), false);

    const me = await json<ApiResponse<AuthSession>>("/api/auth/me", {
      headers: { cookie: sessionCookie },
    });
    assert.equal(me.status, 200);
    assert.equal(me.body.data.account.login, "first-login");
    assert.equal(me.body.data.account.authenticated, true);
    assert.equal("accessToken" in me.body.data, false);
    assert.equal(JSON.stringify(me.body).includes("gho_test_access_token"), false);
    createdAccountIds.push(me.body.data.account.id);

    const identity = await prisma.gitHubIdentity.findUnique({
      where: { githubId: BigInt(githubId) },
    });
    assert.ok(identity);
    assert.equal(identity.encryptedAccessToken.includes("gho_test_access_token"), false);

    mockGithubOauth({ id: githubId, login: "renamed-login" });
    const restart = await fetch(`${baseUrl}/api/auth/github`, { redirect: "manual" });
    const nextState = new URL(restart.headers.get("location") ?? "https://github.com").searchParams.get("state");
    const nextCookie = cookieValue(restart, "rp_oauth_state");
    const second = await fetch(`${baseUrl}/api/auth/github/callback?code=ok&state=${nextState}`, {
      redirect: "manual",
      headers: { cookie: `${nextCookie}; ${sessionCookie}` },
    });
    const rotatedCookie = cookieValue(second, "rp_session");
    assert.ok(rotatedCookie);
    assert.notEqual(rotatedCookie, sessionCookie);

    const renamed = await json<ApiResponse<AuthSession>>("/api/auth/me", {
      headers: { cookie: rotatedCookie ?? "" },
    });
    assert.equal(renamed.body.data.account.id, me.body.data.account.id);
    assert.equal(renamed.body.data.account.login, "renamed-login");

    const accounts = await prisma.gitHubIdentity.count({ where: { githubId: BigInt(githubId) } });
    assert.equal(accounts, 1);

    const stale = await json<ApiErrorResponse>("/api/auth/me", {
      headers: { cookie: sessionCookie },
    });
    assert.equal(stale.status, 401);

    const logout = await json<ApiResponse<{ ok: true }>>("/api/auth/logout", {
      method: "POST",
      headers: {
        cookie: rotatedCookie ?? "",
        "x-csrf-token": renamed.body.data.csrfToken,
      },
    });
    assert.equal(logout.status, 200);

    const afterLogout = await json<ApiErrorResponse>("/api/auth/me", {
      headers: { cookie: rotatedCookie ?? "" },
    });
    assert.equal(afterLogout.status, 401);

    const stored = await prisma.session.findFirst({
      where: { tokenHash: hashToken(rotatedCookie?.slice("rp_session=".length) ?? "") },
    });
    assert.ok(stored?.revokedAt);
  });

  it("rejects state-changing requests without a CSRF token", async () => {
    const githubId = uniqueGithubId();
    mockGithubOauth({ id: githubId, login: "csrf-user" });

    const start = await fetch(`${baseUrl}/api/auth/github`, { redirect: "manual" });
    const state = new URL(start.headers.get("location") ?? "https://github.com").searchParams.get("state");
    const stateCookie = cookieValue(start, "rp_oauth_state");
    const callback = await fetch(`${baseUrl}/api/auth/github/callback?code=ok&state=${state}`, {
      redirect: "manual",
      headers: { cookie: stateCookie ?? "" },
    });
    const sessionCookie = cookieValue(callback, "rp_session");
    const me = await json<ApiResponse<AuthSession>>("/api/auth/me", {
      headers: { cookie: sessionCookie ?? "" },
    });
    createdAccountIds.push(me.body.data.account.id);

    const logout = await json<ApiErrorResponse>("/api/auth/logout", {
      method: "POST",
      headers: { cookie: sessionCookie ?? "" },
    });
    assert.equal(logout.status, 403);
    assert.equal(logout.body.error.code, "CSRF_INVALID");
  });

  it("keeps the health endpoint public", async () => {
    const { status, body } = await json<ApiResponse<{ status: string }>>("/api/health");
    assert.equal(status, 200);
    assert.equal(body.data.status, "ok");
  });
});
