import { env } from "../config/env.js";
import { createOpenAiProvider } from "./openai.provider.js";
import type { LlmProvider } from "./llm.provider.js";

export type { LlmGenerateRequest, LlmGenerateResult, LlmProvider } from "./llm.provider.js";
export { LlmProviderError } from "./llm.errors.js";
export type { LlmErrorCode } from "./llm.errors.js";
export {
  createOpenAiClient,
  createOpenAiCompatibleProvider,
  createOpenAiProvider,
  extractOpenAiUsage,
} from "./openai.provider.js";

let cachedProvider: LlmProvider | undefined;

export const createLlmProviderFromEnv = (): LlmProvider =>
  createOpenAiProvider({
    apiKey: env.openaiApiKey,
    model: env.openaiModel,
    timeoutMs: env.openaiTimeoutMs,
    baseUrl: env.openaiBaseUrl,
  });

// Process-wide singleton. Agents should call this rather than constructing SDK clients.
export const getLlmProvider = (): LlmProvider => {
  cachedProvider ??= createLlmProviderFromEnv();
  return cachedProvider;
};
