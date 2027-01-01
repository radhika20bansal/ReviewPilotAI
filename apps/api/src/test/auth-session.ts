import { prisma } from "../services/database.service.js";
import { encryptSecret } from "../services/crypto.service.js";
import { createSession } from "../services/session.service.js";

export type TestAuth = {
  accountId: number;
  cookie: string;
  csrfToken: string;
  headers: Record<string, string>;
  cleanup: () => Promise<void>;
};

export const createTestAuth = async (): Promise<TestAuth> => {
  const githubId = 9_200_000_000 + Math.floor(Math.random() * 100_000_000);
  const account = await prisma.account.create({
    data: {
      identity: {
        create: {
          githubId: BigInt(githubId),
          login: `test-auth-${githubId}`,
          avatarUrl: "https://example.com/avatar.png",
          htmlUrl: `https://github.com/test-auth-${githubId}`,
          encryptedAccessToken: encryptSecret("test-user-github-token"),
          tokenScope: "read:user repo",
        },
      },
    },
  });
  const session = await createSession(account.id);

  return {
    accountId: account.id,
    cookie: `rp_session=${session.sessionToken}`,
    csrfToken: session.csrfToken,
    headers: {
      cookie: `rp_session=${session.sessionToken}`,
      "x-csrf-token": session.csrfToken,
    },
    cleanup: async () => {
      await prisma.account.delete({ where: { id: account.id } });
    },
  };
};
