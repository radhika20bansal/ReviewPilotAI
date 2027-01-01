import axios, { type AxiosRequestConfig } from "axios";
import type { ApiResponse, PaginatedResponse } from "@reviewpilot/shared";
import { ApiClientError, toApiClientError } from "./api-error";
import { getCsrfToken } from "./csrf-token";

const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();

// Default to "/" so existing Vite proxying of /api to localhost:4000 keeps working.
export const API_BASE_URL =
  configuredBaseUrl && configuredBaseUrl.length > 0
    ? configuredBaseUrl.replace(/\/$/, "")
    : "/";

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    Accept: "application/json",
    "Content-Type": "application/json",
  },
});

const MUTATING_METHODS = new Set(["post", "put", "patch", "delete"]);

api.interceptors.request.use((config) => {
  const method = (config.method ?? "get").toLowerCase();
  const csrfToken = getCsrfToken();
  if (csrfToken && MUTATING_METHODS.has(method)) {
    config.headers.set("X-CSRF-Token", csrfToken);
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => Promise.reject(toApiClientError(error)),
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const invalidResponse = (): ApiClientError =>
  new ApiClientError("The API returned an unexpected response.", {
    status: null,
    code: "INVALID_RESPONSE",
  });

export const unwrapApiData = <T>(payload: unknown): T => {
  if (!isRecord(payload) || !("data" in payload)) {
    throw invalidResponse();
  }

  return (payload as ApiResponse<T>).data;
};

export const unwrapPaginatedResponse = <T>(
  payload: unknown,
): PaginatedResponse<T> => {
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.data) ||
    !isRecord(payload.pagination)
  ) {
    throw invalidResponse();
  }

  const pagination = payload.pagination;
  if (
    typeof pagination.page !== "number" ||
    typeof pagination.perPage !== "number" ||
    typeof pagination.hasNextPage !== "boolean"
  ) {
    throw invalidResponse();
  }

  return payload as PaginatedResponse<T>;
};

export async function apiGetData<T>(
  url: string,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await api.get<unknown>(url, config);
  return unwrapApiData<T>(response.data);
}

export async function apiPostData<T>(
  url: string,
  body?: unknown,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await api.post<unknown>(url, body, config);
  return unwrapApiData<T>(response.data);
}

export async function apiGetPaginated<T>(
  url: string,
  config?: AxiosRequestConfig,
): Promise<PaginatedResponse<T>> {
  const response = await api.get<unknown>(url, config);
  return unwrapPaginatedResponse<T>(response.data);
}
