export type LlmErrorCode =
  | "LLM_INVALID_CONFIG"
  | "LLM_INVALID_REQUEST"
  | "LLM_TIMEOUT"
  | "LLM_UNAUTHORIZED"
  | "LLM_RATE_LIMITED"
  | "LLM_UNAVAILABLE"
  | "LLM_INVALID_RESPONSE"
  | "LLM_REQUEST_FAILED";

export class LlmProviderError extends Error {
  readonly code: LlmErrorCode;
  readonly provider: string;
  readonly retryable: boolean;

  constructor(code: LlmErrorCode, message: string, provider: string, retryable: boolean) {
    super(message);
    this.name = "LlmProviderError";
    this.code = code;
    this.provider = provider;
    this.retryable = retryable;
  }
}
