import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { api } from "../services/api";

export type MockRequest = {
  url: string;
  params: Record<string, string | number>;
};

export type MockReply = { status: number; body: unknown } | "network-error";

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

  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const request: MockRequest = {
      url: config.url ?? "",
      params: { ...(config.params as MockRequest["params"] | undefined) },
    };
    requests.push(request);

    const handler = handlers.get(request.url);
    const reply = handler
      ? await handler(request)
      : fail(404, { error: { code: "GITHUB_NOT_FOUND", message: `Unhandled ${request.url}` } });

    if (reply === "network-error") {
      throw new AxiosError("Network Error", AxiosError.ERR_NETWORK, config);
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
    requestsTo: (url: string) => requests.filter((request) => request.url === url),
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
