import { isAxiosError } from "axios";
import { ZodError, type z } from "zod";
import type { ApiClientErrorCode, ApiErrorDetail, ApiErrorResponse } from "../types/api";

const API_ERROR_CODES = new Set<string>([
  "VALIDATION_ERROR",
  "GITHUB_UNAUTHORIZED",
  "GITHUB_FORBIDDEN",
  "GITHUB_NOT_FOUND",
  "GITHUB_RATE_LIMITED",
  "GITHUB_UNPROCESSABLE",
  "GITHUB_UNAVAILABLE",
  "DATABASE_UNAVAILABLE",
  "DATABASE_CONFLICT",
  "DATABASE_NOT_FOUND",
  "INTERNAL_ERROR",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "CSRF_INVALID",
  "OAUTH_DENIED",
  "OAUTH_INVALID_STATE",
  "OAUTH_FAILED",
  "OAUTH_NOT_CONFIGURED",
]);

export class ApiClientError extends Error {
  readonly status: number | null;
  readonly code: ApiClientErrorCode;
  readonly details: ApiErrorDetail[] | undefined;

  constructor(
    message: string,
    options: {
      status: number | null;
      code: ApiClientErrorCode;
      details?: ApiErrorDetail[];
    },
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isApiErrorResponse = (value: unknown): value is ApiErrorResponse => {
  if (!isRecord(value) || !isRecord(value.error)) {
    return false;
  }

  return (
    typeof value.error.code === "string" &&
    typeof value.error.message === "string"
  );
};

const isKnownApiErrorCode = (code: string): code is ApiClientErrorCode =>
  API_ERROR_CODES.has(code);

const toApiErrorCode = (code: string): ApiClientErrorCode =>
  isKnownApiErrorCode(code) ? code : "UNKNOWN_ERROR";

export const isApiClientError = (error: unknown): error is ApiClientError =>
  error instanceof ApiClientError;

export const toApiClientError = (error: unknown): ApiClientError => {
  if (isApiClientError(error)) {
    return error;
  }

  if (error instanceof ZodError) {
    return new ApiClientError("The API returned an unexpected response.", {
      status: null,
      code: "INVALID_RESPONSE",
    });
  }

  if (isAxiosError(error)) {
    if (!error.response) {
      if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
        return new ApiClientError("The ReviewPilot API took too long to respond.", {
          status: null,
          code: "TIMEOUT_ERROR",
        });
      }

      return new ApiClientError(
        "Unable to reach the ReviewPilot API. Check that the server is running.",
        {
          status: null,
          code: "NETWORK_ERROR",
        },
      );
    }

    if (isApiErrorResponse(error.response.data)) {
      return new ApiClientError(error.response.data.error.message, {
        status: error.response.status,
        code: toApiErrorCode(error.response.data.error.code),
        details: error.response.data.error.details,
      });
    }

    return new ApiClientError(
      error.message || "The API request failed.",
      {
        status: error.response.status,
        code: "UNKNOWN_ERROR",
      },
    );
  }

  if (error instanceof Error) {
    return new ApiClientError(error.message, {
      status: null,
      code: "UNKNOWN_ERROR",
    });
  }

  return new ApiClientError("An unexpected error occurred.", {
    status: null,
    code: "UNKNOWN_ERROR",
  });
};

export const parseResponse = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw toApiClientError(result.error);
  }
  return result.data;
};

export const getApiErrorMessage = (error: unknown): string =>
  toApiClientError(error).message;
