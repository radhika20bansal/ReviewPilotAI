import type {
  ApiErrorCode,
  ApiErrorResponse,
  ApiResponse,
  PaginatedResponse,
} from "@reviewpilot/shared";

export type { ApiErrorCode, ApiErrorResponse, ApiResponse, PaginatedResponse };

export type ApiClientErrorCode =
  | ApiErrorCode
  | "NETWORK_ERROR"
  | "TIMEOUT_ERROR"
  | "INVALID_RESPONSE"
  | "UNKNOWN_ERROR";

export type ApiErrorDetail = NonNullable<ApiErrorResponse["error"]["details"]>[number];
