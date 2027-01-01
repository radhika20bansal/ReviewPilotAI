import type { AuthAccount, AuthSession } from "@reviewpilot/shared";
import { apiGetData, apiPostData } from "./api";
import { parseResponse } from "./api-error";
import { setCsrfToken } from "./csrf-token";
import { z } from "zod";

const authAccountSchema = z.object({
  id: z.number().int().positive(),
  login: z.string().min(1),
  avatarUrl: z.string().nullable(),
  htmlUrl: z.string().nullable(),
  authenticated: z.literal(true),
});

const authSessionSchema = z.object({
  account: authAccountSchema,
  csrfToken: z.string().min(1),
});

export const githubLoginPath = "/api/auth/github";
export { setCsrfToken };

export async function getCurrentSession(): Promise<AuthSession> {
  const session = parseResponse(authSessionSchema, await apiGetData<unknown>("/api/auth/me"));
  setCsrfToken(session.csrfToken);
  return session;
}

export async function logoutSession(): Promise<void> {
  await apiPostData<{ ok: true }>("/api/auth/logout");
  setCsrfToken(null);
}

export type { AuthAccount, AuthSession };
