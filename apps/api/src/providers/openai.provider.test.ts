import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  APIConnectionTimeoutError,
  AuthenticationError,
  InternalServerError,
  RateLimitError,
} from "openai";
import { LlmProviderError } from "./llm.errors.js";
import {
  createOpenAiProvider,
  extractOpenAiUsage,
  type OpenAiResponsePayload,
  type OpenAiResponsesClient,
} from "./openai.provider.js";

const SECRET_KEY = "sk-test-secret-do-not-leak";

const config = {
  apiKey: SECRET_KEY,
  model: "gpt-4o-mini",
  timeoutMs: 15_000,
};

const successResponse = (overrides: Partial<OpenAiResponsePayload> = {}): OpenAiResponsePayload => ({
  status: "completed",
  model: "gpt-4o-mini",
  output_text: "Looks good.",
  usage: { input_tokens: 120, output_tokens: 32 },
  ...overrides,
});

const createClient = (
  impl: OpenAiResponsesClient["responses"]["create"],
): OpenAiResponsesClient => ({
  responses: { create: impl },
});

describe("createOpenAiProvider configuration", () => {
  it("rejects a blank API key without echoing it", () => {
    assert.throws(
      () => createOpenAiProvider({ ...config, apiKey: "   " }, createClient(async () => successResponse())),
      (error: unknown) => {
        assert.ok(error instanceof LlmProviderError);
        assert.equal(error.code, "LLM_INVALID_CONFIG");
        assert.equal(error.message.includes(SECRET_KEY), false);
        return true;
      },
    );
  });

  it("rejects a blank model", () => {
    assert.throws(
      () => createOpenAiProvider({ ...config, model: "" }, createClient(async () => successResponse())),
      (error: unknown) => error instanceof LlmProviderError && error.code === "LLM_INVALID_CONFIG",
    );
  });

  it("rejects a non-positive timeout", () => {
    assert.throws(
      () => createOpenAiProvider({ ...config, timeoutMs: 0 }, createClient(async () => successResponse())),
      (error: unknown) => error instanceof LlmProviderError && error.code === "LLM_INVALID_CONFIG",
    );
  });
});

describe("createOpenAiProvider generate", () => {
  it("calls the Responses API and returns text with usage metadata", async () => {
    const calls: unknown[] = [];
    const provider = createOpenAiProvider(
      config,
      createClient(async (body, options) => {
        calls.push({ body, options });
        return successResponse();
      }),
    );

    const result = await provider.generate({
      input: "Review this diff.",
      instructions: "Find bugs.",
      maxOutputTokens: 200,
    });

    assert.equal(provider.name, "openai");
    assert.equal(provider.model, "gpt-4o-mini");
    assert.deepEqual(result, {
      outputText: "Looks good.",
      model: "gpt-4o-mini",
      promptTokens: 120,
      completionTokens: 32,
    });
    assert.deepEqual(calls, [
      {
        body: {
          model: "gpt-4o-mini",
          input: "Review this diff.",
          instructions: "Find bugs.",
          max_output_tokens: 200,
          store: false,
        },
        options: { timeout: 15_000 },
      },
    ]);
  });

  it("returns null token counts when usage is missing", async () => {
    const provider = createOpenAiProvider(
      config,
      createClient(async () => successResponse({ usage: null, model: "  " })),
    );

    const result = await provider.generate({ input: "Review this diff." });

    assert.equal(result.model, "gpt-4o-mini");
    assert.equal(result.promptTokens, null);
    assert.equal(result.completionTokens, null);
  });

  it("rejects an empty model response", async () => {
    const provider = createOpenAiProvider(
      config,
      createClient(async () => successResponse({ output_text: "   " })),
    );

    await assert.rejects(
      () => provider.generate({ input: "Review this diff." }),
      (error: unknown) => error instanceof LlmProviderError && error.code === "LLM_INVALID_RESPONSE",
    );
  });

  it("rejects a response that did not complete", async () => {
    const provider = createOpenAiProvider(
      config,
      createClient(async () => successResponse({ status: "failed" })),
    );

    await assert.rejects(
      () => provider.generate({ input: "Review this diff." }),
      (error: unknown) => error instanceof LlmProviderError && error.code === "LLM_INVALID_RESPONSE",
    );
  });

  it("maps timeouts to a retryable provider error", async () => {
    const provider = createOpenAiProvider(
      config,
      createClient(async () => {
        throw new APIConnectionTimeoutError({ message: `timed out for ${SECRET_KEY}` });
      }),
    );

    await assert.rejects(
      () => provider.generate({ input: "Review this diff." }),
      (error: unknown) => {
        assert.ok(error instanceof LlmProviderError);
        assert.equal(error.code, "LLM_TIMEOUT");
        assert.equal(error.retryable, true);
        assert.equal(error.message.includes(SECRET_KEY), false);
        return true;
      },
    );
  });

  it("maps authentication failures without exposing the API key", async () => {
    const provider = createOpenAiProvider(
      config,
      createClient(async () => {
        throw new AuthenticationError(
          401,
          undefined,
          `Incorrect API key provided: ${SECRET_KEY}`,
          new Headers(),
        );
      }),
    );

    await assert.rejects(
      () => provider.generate({ input: "Review this diff." }),
      (error: unknown) => {
        assert.ok(error instanceof LlmProviderError);
        assert.equal(error.code, "LLM_UNAUTHORIZED");
        assert.equal(error.retryable, false);
        assert.equal(error.message.includes(SECRET_KEY), false);
        return true;
      },
    );
  });

  it("maps rate limits and server errors as retryable", async () => {
    const rateLimited = createOpenAiProvider(
      config,
      createClient(async () => {
        throw new RateLimitError(429, undefined, "Rate limit reached", new Headers());
      }),
    );
    const unavailable = createOpenAiProvider(
      config,
      createClient(async () => {
        throw new InternalServerError(500, undefined, "upstream failed", new Headers());
      }),
    );

    await assert.rejects(
      () => rateLimited.generate({ input: "Review this diff." }),
      (error: unknown) => error instanceof LlmProviderError && error.code === "LLM_RATE_LIMITED" && error.retryable,
    );
    await assert.rejects(
      () => unavailable.generate({ input: "Review this diff." }),
      (error: unknown) => error instanceof LlmProviderError && error.code === "LLM_UNAVAILABLE" && error.retryable,
    );
  });
});

describe("extractOpenAiUsage", () => {
  it("captures the model name, input tokens and output tokens", () => {
    assert.deepEqual(
      extractOpenAiUsage(
        { model: "gpt-4.1", usage: { input_tokens: 81, output_tokens: 19 } },
        "fallback-model",
      ),
      { model: "gpt-4.1", promptTokens: 81, completionTokens: 19 },
    );
  });

  it("falls back when usage values are missing or invalid", () => {
    assert.deepEqual(
      extractOpenAiUsage(
        { model: null, usage: { input_tokens: -1, output_tokens: 1.5 } },
        "fallback-model",
      ),
      { model: "fallback-model", promptTokens: null, completionTokens: null },
    );
  });
});
