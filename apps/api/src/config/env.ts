import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);

dotenv.config({ path: path.join(repoRoot, ".env"), override: true });

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const encryptionKeySchema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{64}$/, "TOKEN_ENCRYPTION_KEY must be 64 hexadecimal characters");

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_URL: z.url().default("http://localhost:5173"),
  GITHUB_TOKEN: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
  GITHUB_CLIENT_ID: z.string().trim().min(1, "GITHUB_CLIENT_ID is required"),
  GITHUB_CLIENT_SECRET: z.string().trim().min(1, "GITHUB_CLIENT_SECRET is required"),
  GITHUB_OAUTH_REDIRECT_URI: z.preprocess(emptyToUndefined, z.url().optional()),
  GITHUB_OAUTH_SCOPES: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1).default("read:user repo"),
  ),
  TOKEN_ENCRYPTION_KEY: encryptionKeySchema,
  SESSION_TTL_HOURS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().positive().max(24 * 30).default(168),
  ),
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: "DATABASE_URL must be a postgresql:// connection string",
  }),
  OPENAI_API_KEY: z.string().trim().min(1, "OPENAI_API_KEY is required"),
  OPENAI_MODEL: z.string().trim().min(1, "OPENAI_MODEL is required"),
  OPENAI_TIMEOUT_MS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().positive().max(300_000).default(60_000),
  ),
  OPENAI_BASE_URL: z.preprocess(emptyToUndefined, z.url().optional()),
});

export type AppEnv = {
  nodeEnv: "development" | "test" | "production";
  port: number;
  clientUrl: string;
  githubToken: string | undefined;
  githubClientId: string;
  githubClientSecret: string;
  githubOauthRedirectUri: string;
  githubOauthScopes: string;
  tokenEncryptionKey: Buffer;
  sessionTtlMs: number;
  databaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  openaiTimeoutMs: number;
  openaiBaseUrl: string | undefined;
};

export const parseEnv = (source: NodeJS.ProcessEnv): AppEnv => {
  const parsed = envSchema.safeParse(source);

  if (!parsed.success) {
    throw new Error(
      `Invalid environment configuration:\n${z.prettifyError(parsed.error)}`,
    );
  }

  const clientUrl = parsed.data.CLIENT_URL.replace(/\/$/, "");

  return {
    nodeEnv: parsed.data.NODE_ENV,
    port: parsed.data.PORT,
    clientUrl,
    githubToken: parsed.data.GITHUB_TOKEN,
    githubClientId: parsed.data.GITHUB_CLIENT_ID,
    githubClientSecret: parsed.data.GITHUB_CLIENT_SECRET,
    githubOauthRedirectUri:
      parsed.data.GITHUB_OAUTH_REDIRECT_URI ?? `${clientUrl}/api/auth/github/callback`,
    githubOauthScopes: parsed.data.GITHUB_OAUTH_SCOPES,
    tokenEncryptionKey: Buffer.from(parsed.data.TOKEN_ENCRYPTION_KEY, "hex"),
    sessionTtlMs: parsed.data.SESSION_TTL_HOURS * 60 * 60 * 1000,
    databaseUrl: parsed.data.DATABASE_URL,
    openaiApiKey: parsed.data.OPENAI_API_KEY,
    openaiModel: parsed.data.OPENAI_MODEL,
    openaiTimeoutMs: parsed.data.OPENAI_TIMEOUT_MS,
    openaiBaseUrl: parsed.data.OPENAI_BASE_URL,
  };
};

export const env = parseEnv(process.env);
