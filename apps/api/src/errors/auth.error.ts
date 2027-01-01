import type { ApiErrorCode } from "@reviewpilot/shared";

export class AuthError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;

  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = "AuthError";
    this.status = status;
    this.code = code;
  }
}

export class UnauthenticatedError extends AuthError {
  constructor(message = "Sign in with GitHub to continue.") {
    super(401, "UNAUTHENTICATED", message);
    this.name = "UnauthenticatedError";
  }
}

export class CsrfError extends AuthError {
  constructor(message = "The request is missing a valid CSRF token.") {
    super(403, "CSRF_INVALID", message);
    this.name = "CsrfError";
  }
}

export class OauthError extends AuthError {
  constructor(code: Extract<ApiErrorCode, "OAUTH_DENIED" | "OAUTH_INVALID_STATE" | "OAUTH_FAILED" | "OAUTH_NOT_CONFIGURED">, message: string) {
    super(code === "OAUTH_NOT_CONFIGURED" ? 503 : 400, code, message);
    this.name = "OauthError";
  }
}
