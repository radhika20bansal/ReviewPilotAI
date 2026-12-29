import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  AuthenticationError,
  PermissionDeniedError,
  RateLimitError,
} from "openai";
import { LlmProviderError } from "./llm.errors.js";
import type { LlmGenerateRequest, LlmGenerateResult, LlmProvider } from "./llm.provider.js";

const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_PROVIDER_NAME = "openai";

export type OpenAiCompatibleConfig = {
  apiKey: string;
  model: string;
  timeoutMs: number;
  baseUrl?: string;
  maxRetries?: number;
  providerName?: string;
};

export type OpenAiResponsePayload = {
  status?: string | null;
  model?: string | null;
  output_text?: string | null;
  usage?: {
    input_tokens?: number | null;
    output_tokens?: number | null;
  } | null;
  error?: {
    message?: string | null;
  } | null;
};

export type OpenAiResponsesClient = {
  responses: {
    create: (
      body: {
        model: string;
        input: string;
        instructions?: string;
        max_output_tokens?: number;
        store: false;
      },
      options?: { timeout?: number },
    ) => Promise<OpenAiResponsePayload>;
  };
};

const toTokenCount = (value: number | null | undefined): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;

export const extractOpenAiUsage = (
  response: Pick<OpenAiResponsePayload, "model" | "usage">,
  fallbackModel: string,
): Pick<LlmGenerateResult, "model" | "promptTokens" | "completionTokens"> => ({
  model: response.model?.trim() || fallbackModel,
  promptTokens: toTokenCount(response.usage?.input_tokens),
  completionTokens: toTokenCount(response.usage?.output_tokens),
});

const requireNonEmpty = (value: string, field: string, provider: string): string => {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new LlmProviderError(
      "LLM_INVALID_CONFIG",
      `${field} is required for the ${provider} provider.`,
      provider,
      false,
    );
  }
  return trimmed;
};

export const createOpenAiClient = (config: OpenAiCompatibleConfig): OpenAI => {
  const provider = config.providerName ?? DEFAULT_PROVIDER_NAME;
  const apiKey = requireNonEmpty(config.apiKey, "API key", provider);

  return new OpenAI({
    apiKey,
    timeout: config.timeoutMs,
    maxRetries: config.maxRetries ?? DEFAULT_MAX_RETRIES,
    ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
  });
};

const validateConfig = (config: OpenAiCompatibleConfig): OpenAiCompatibleConfig => {
  const provider = config.providerName ?? DEFAULT_PROVIDER_NAME;
  const apiKey = requireNonEmpty(config.apiKey, "API key", provider);
  const model = requireNonEmpty(config.model, "Model", provider);

  if (!Number.isInteger(config.timeoutMs) || config.timeoutMs <= 0) {
    throw new LlmProviderError(
      "LLM_INVALID_CONFIG",
      `Timeout must be a positive integer for the ${provider} provider.`,
      provider,
      false,
    );
  }

  return { ...config, apiKey, model, providerName: provider };
};

const validateRequest = (request: LlmGenerateRequest, provider: string): LlmGenerateRequest => {
  const input = request.input.trim();
  if (!input) {
    throw new LlmProviderError(
      "LLM_INVALID_REQUEST",
      "LLM input must be a non-empty string.",
      provider,
      false,
    );
  }

  if (request.maxOutputTokens !== undefined) {
    if (!Number.isInteger(request.maxOutputTokens) || request.maxOutputTokens <= 0) {
      throw new LlmProviderError(
        "LLM_INVALID_REQUEST",
        "maxOutputTokens must be a positive integer.",
        provider,
        false,
      );
    }
  }

  const instructions = request.instructions?.trim();
  return {
    input,
    ...(instructions ? { instructions } : {}),
    ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {}),
  };
};

const toGenerateResult = (
  response: OpenAiResponsePayload,
  fallbackModel: string,
  provider: string,
): LlmGenerateResult => {
  if (response.error) {
    throw new LlmProviderError(
      "LLM_INVALID_RESPONSE",
      `${provider} returned an error response.`,
      provider,
      false,
    );
  }

  if (response.status && response.status !== "completed") {
    throw new LlmProviderError(
      "LLM_INVALID_RESPONSE",
      `${provider} response did not complete successfully.`,
      provider,
      response.status === "incomplete",
    );
  }

  const outputText = response.output_text?.trim() ?? "";
  if (!outputText) {
    throw new LlmProviderError(
      "LLM_INVALID_RESPONSE",
      `${provider} returned an empty response.`,
      provider,
      false,
    );
  }

  return {
    outputText,
    ...extractOpenAiUsage(response, fallbackModel),
  };
};

export const mapOpenAiError = (error: unknown, provider: string): LlmProviderError => {
  if (error instanceof LlmProviderError) {
    return error;
  }

  if (error instanceof APIConnectionTimeoutError) {
    return new LlmProviderError(
      "LLM_TIMEOUT",
      `${provider} request timed out.`,
      provider,
      true,
    );
  }

  if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) {
    return new LlmProviderError(
      "LLM_UNAUTHORIZED",
      `${provider} rejected the API credentials.`,
      provider,
      false,
    );
  }

  if (error instanceof RateLimitError) {
    return new LlmProviderError(
      "LLM_RATE_LIMITED",
      `${provider} rate limit exceeded.`,
      provider,
      true,
    );
  }

  if (error instanceof APIConnectionError) {
    return new LlmProviderError(
      "LLM_UNAVAILABLE",
      `${provider} is unavailable. Try again later.`,
      provider,
      true,
    );
  }

  if (error instanceof APIError) {
    if (error.status === 401 || error.status === 403) {
      return new LlmProviderError(
        "LLM_UNAUTHORIZED",
        `${provider} rejected the API credentials.`,
        provider,
        false,
      );
    }

    if (error.status === 429) {
      return new LlmProviderError(
        "LLM_RATE_LIMITED",
        `${provider} rate limit exceeded.`,
        provider,
        true,
      );
    }

    if (typeof error.status === "number" && error.status >= 500) {
      return new LlmProviderError(
        "LLM_UNAVAILABLE",
        `${provider} is unavailable. Try again later.`,
        provider,
        true,
      );
    }

    return new LlmProviderError(
      "LLM_REQUEST_FAILED",
      `${provider} request failed.`,
      provider,
      false,
    );
  }

  return new LlmProviderError(
    "LLM_REQUEST_FAILED",
    `${provider} request failed.`,
    provider,
    false,
  );
};

// Shared by OpenAI now and by later OpenAI-compatible providers such as Grok.
export const createOpenAiCompatibleProvider = (
  rawConfig: OpenAiCompatibleConfig,
  client?: OpenAiResponsesClient,
): LlmProvider => {
  const config = validateConfig(rawConfig);
  const provider = config.providerName ?? DEFAULT_PROVIDER_NAME;
  const responsesClient = client ?? createOpenAiClient(config);

  return {
    name: provider,
    model: config.model,
    async generate(request) {
      const payload = validateRequest(request, provider);

      try {
        const response = await responsesClient.responses.create(
          {
            model: config.model,
            input: payload.input,
            store: false,
            ...(payload.instructions ? { instructions: payload.instructions } : {}),
            ...(payload.maxOutputTokens !== undefined
              ? { max_output_tokens: payload.maxOutputTokens }
              : {}),
          },
          { timeout: config.timeoutMs },
        );

        return toGenerateResult(response, config.model, provider);
      } catch (error) {
        throw mapOpenAiError(error, provider);
      }
    },
  };
};

export const createOpenAiProvider = (
  config: Omit<OpenAiCompatibleConfig, "providerName">,
  client?: OpenAiResponsesClient,
): LlmProvider => createOpenAiCompatibleProvider({ ...config, providerName: DEFAULT_PROVIDER_NAME }, client);
