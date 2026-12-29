import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);

dotenv.config({ path: path.join(repoRoot, ".env") });

const emptyToUndefined = (value: unknown): unknown =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

export const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_URL: z.url().default("http://localhost:5173"),
  GITHUB_TOKEN: z.string().trim().min(1, "GITHUB_TOKEN is required"),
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
  port: number;
  clientUrl: string;
  githubToken: string;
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

  return {
    port: parsed.data.PORT,
    clientUrl: parsed.data.CLIENT_URL,
    githubToken: parsed.data.GITHUB_TOKEN,
    databaseUrl: parsed.data.DATABASE_URL,
    openaiApiKey: parsed.data.OPENAI_API_KEY,
    openaiModel: parsed.data.OPENAI_MODEL,
    openaiTimeoutMs: parsed.data.OPENAI_TIMEOUT_MS,
    openaiBaseUrl: parsed.data.OPENAI_BASE_URL,
  };
};

export const env = parseEnv(process.env);
