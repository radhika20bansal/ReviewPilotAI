import type { AuthAccount } from "@reviewpilot/shared";
import { env } from "../config/env.js";
import { prisma } from "./database.service.js";
import { decryptSecret, encryptSecret, hashToken, randomToken, tokensMatch } from "./crypto.service.js";

export type IssuedSession = {
  sessionId: string;
  sessionToken: string;
  csrfToken: string;
  expiresAt: Date;
};

export type AuthenticatedSession = {
  sessionId: string;
  account: AuthAccount;
  csrfTokenHash: string;
  csrfToken: string;
  accessToken: string;
};

const toAuthAccount = (account: {
  id: number;
  identity: { login: string; avatarUrl: string | null; htmlUrl: string | null } | null;
}): AuthAccount => ({
  id: account.id,
  login: account.identity?.login ?? "unknown",
  avatarUrl: account.identity?.avatarUrl ?? null,
  htmlUrl: account.identity?.htmlUrl ?? null,
  authenticated: true,
});

export const createSession = async (accountId: number): Promise<IssuedSession> => {
  const sessionToken = randomToken();
  const csrfToken = randomToken();
  const expiresAt = new Date(Date.now() + env.sessionTtlMs);

  const session = await prisma.session.create({
    data: {
      accountId,
      tokenHash: hashToken(sessionToken),
      csrfTokenHash: hashToken(csrfToken),
      encryptedCsrfToken: encryptSecret(csrfToken),
      expiresAt,
    },
  });

  return { sessionId: session.id, sessionToken, csrfToken, expiresAt };
};

export const rotateSession = async (
  accountId: number,
  previousToken: string | undefined,
): Promise<IssuedSession> => {
  if (previousToken) {
    await revokeSessionByToken(previousToken);
  }

  return createSession(accountId);
};

export const revokeSessionByToken = async (sessionToken: string): Promise<void> => {
  await prisma.session.updateMany({
    where: { tokenHash: hashToken(sessionToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
};

export const findAuthenticatedSession = async (
  sessionToken: string | undefined,
): Promise<AuthenticatedSession | null> => {
  if (!sessionToken) {
    return null;
  }

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(sessionToken) },
    include: {
      account: { include: { identity: true } },
    },
  });

  if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
    return null;
  }

  const identity = session.account.identity;
  if (!identity) {
    return null;
  }

  let accessToken: string;
  let csrfToken: string;
  try {
    accessToken = decryptSecret(identity.encryptedAccessToken);
    csrfToken = decryptSecret(session.encryptedCsrfToken);
  } catch {
    return null;
  }

  if (Date.now() - session.lastSeenAt.getTime() > 5 * 60 * 1000) {
    await prisma.session.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date() },
    });
  }

  return {
    sessionId: session.id,
    account: toAuthAccount(session.account),
    csrfTokenHash: session.csrfTokenHash,
    csrfToken,
    accessToken,
  };
};

export const csrfTokenMatches = (csrfToken: string | undefined, csrfTokenHash: string): boolean =>
  Boolean(csrfToken && tokensMatch(csrfToken, csrfTokenHash));
