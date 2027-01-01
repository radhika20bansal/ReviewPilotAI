import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseEnv } from "./env.js";

const validEnv = {
  PORT: "4000",
  CLIENT_URL: "http://localhost:5173",
  GITHUB_TOKEN: "test-github-token",
  GITHUB_CLIENT_ID: "test-github-client-id",
  GITHUB_CLIENT_SECRET: "test-github-client-secret",
  TOKEN_ENCRYPTION_KEY: "a".repeat(64),
  DATABASE_URL: "postgresql://reviewpilot:reviewpilot_dev@localhost:5432/reviewpilot",
  OPENAI_API_KEY: "test-openai-key",
  OPENAI_MODEL: "gpt-4o-mini",
};

describe("parseEnv", () => {
  it("reads the OpenAI API key, model and timeout from environment variables", () => {
    const parsed = parseEnv({
      ...validEnv,
      OPENAI_TIMEOUT_MS: "45000",
      OPENAI_BASE_URL: "https://api.openai.com/v1",
    });

    assert.equal(parsed.openaiApiKey, "test-openai-key");
    assert.equal(parsed.openaiModel, "gpt-4o-mini");
    assert.equal(parsed.openaiTimeoutMs, 45000);
    assert.equal(parsed.openaiBaseUrl, "https://api.openai.com/v1");
  });

  it("defaults the OpenAI timeout and leaves the base URL unset", () => {
    const parsed = parseEnv(validEnv);

    assert.equal(parsed.openaiTimeoutMs, 60_000);
    assert.equal(parsed.openaiBaseUrl, undefined);
    assert.equal(parsed.githubOauthRedirectUri, "http://localhost:5173/api/auth/github/callback");
    assert.equal(parsed.githubOauthScopes, "read:user repo");
  });

  it("rejects a missing GitHub OAuth client id", () => {
    assert.throws(
      () => parseEnv({ ...validEnv, GITHUB_CLIENT_ID: "" }),
      /GITHUB_CLIENT_ID is required/,
    );
  });

  it("rejects an invalid token encryption key", () => {
    assert.throws(
      () => parseEnv({ ...validEnv, TOKEN_ENCRYPTION_KEY: "too-short" }),
      /TOKEN_ENCRYPTION_KEY must be 64 hexadecimal characters/,
    );
  });

  it("treats blank optional OpenAI settings as unset", () => {
    const parsed = parseEnv({
      ...validEnv,
      OPENAI_TIMEOUT_MS: "  ",
      OPENAI_BASE_URL: "",
    });

    assert.equal(parsed.openaiTimeoutMs, 60_000);
    assert.equal(parsed.openaiBaseUrl, undefined);
  });

  it("rejects a missing OpenAI API key", () => {
    assert.throws(
      () => parseEnv({ ...validEnv, OPENAI_API_KEY: "  " }),
      /OPENAI_API_KEY is required/,
    );
  });

  it("rejects a missing OpenAI model", () => {
    assert.throws(
      () => parseEnv({ ...validEnv, OPENAI_MODEL: "" }),
      /OPENAI_MODEL is required/,
    );
  });

  it("rejects an invalid OpenAI timeout", () => {
    assert.throws(
      () => parseEnv({ ...validEnv, OPENAI_TIMEOUT_MS: "0" }),
      /Invalid environment configuration/,
    );
  });

  it("does not include secret values in validation errors", () => {
    const secret = "sk-secret-must-not-appear";
    try {
      parseEnv({ ...validEnv, OPENAI_API_KEY: secret, OPENAI_MODEL: "" });
      assert.fail("expected parseEnv to throw");
    } catch (error) {
      assert.ok(error instanceof Error);
      assert.equal(error.message.includes(secret), false);
    }
  });

  it("does not include the GitHub client secret in validation errors", () => {
    const secret = "github-client-secret-must-not-appear";
    try {
      parseEnv({ ...validEnv, GITHUB_CLIENT_SECRET: secret, GITHUB_CLIENT_ID: "" });
      assert.fail("expected parseEnv to throw");
    } catch (error) {
      assert.ok(error instanceof Error);
      assert.equal(error.message.includes(secret), false);
    }
  });
});
