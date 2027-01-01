import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { api } from "../services/api";
import { TEST_AUTH_SESSION } from "./auth-session";
import { makeEmptyDashboardOverview } from "./fixtures";

export type MockRequest = {
  url: string;
  method: string;
  params: Record<string, string | number>;
};

export type MockReply = { status: number; body: unknown } | "network-error" | "timeout";

type Handler = (request: MockRequest) => MockReply | Promise<MockReply>;

export const ok = (body: unknown): MockReply => ({ status: 200, body });
export const fail = (status: number, body: unknown): MockReply => ({ status, body });

// Replaces only the transport so tests exercise the real client, interceptors and parsing.
export function mockApi() {
  const handlers = new Map<string, Handler>();
  const requests: MockRequest[] = [];

  handlers.set("/api/health", () =>
    ok({ data: { status: "ok", service: "reviewpilot-api", timestamp: "2026-12-30T00:00:00Z" } }),
  );
  handlers.set("/api/auth/me", () => ok({ data: TEST_AUTH_SESSION }));
  handlers.set("POST /api/auth/logout", () => ok({ data: { ok: true } }));
  handlers.set("/api/dashboard/overview", () => ok({ data: makeEmptyDashboardOverview() }));
  handlers.set("/api/dashboard/recent-reviews", () => ok({ data: [] }));

  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const request: MockRequest = {
      url: config.url ?? "",
      method: (config.method ?? "get").toUpperCase(),
      params: { ...(config.params as MockRequest["params"] | undefined) },
    };
    requests.push(request);

    // A "POST /path" key takes precedence over a plain "/path" key.
    const handler = handlers.get(`${request.method} ${request.url}`) ?? handlers.get(request.url);
    const reply = handler
      ? await handler(request)
      : fail(404, { error: { code: "GITHUB_NOT_FOUND", message: `Unhandled ${request.url}` } });

    if (reply === "network-error") {
      throw new AxiosError("Network Error", AxiosError.ERR_NETWORK, config);
    }
    if (reply === "timeout") {
      throw new AxiosError("timeout exceeded", AxiosError.ECONNABORTED, config);
    }

    const response: AxiosResponse = {
      data: reply.body,
      status: reply.status,
      statusText: "",
      headers: new AxiosHeaders(),
      config,
    };
    if (reply.status >= 400) {
      throw new AxiosError(
        `Request failed with status code ${reply.status}`,
        AxiosError.ERR_BAD_RESPONSE,
        config,
        null,
        response,
      );
    }
    return response;
  };

  return {
    on(url: string, handler: Handler | MockReply) {
      handlers.set(url, typeof handler === "function" ? handler : () => handler);
    },
    requestsTo: (url: string, method?: string) =>
      requests.filter(
        (request) => request.url === url && (method === undefined || request.method === method),
      ),
    requests,
  };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
