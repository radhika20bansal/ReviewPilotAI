import type { GitHubUser } from "@reviewpilot/shared";
import { prisma } from "./database.service.js";
import { encryptSecret } from "./crypto.service.js";
import { upsertUser } from "./persistence.service.js";

export type GitHubProfile = GitHubUser & {
  email?: string | null;
};

export const upsertAccountFromGitHub = async (
  profile: GitHubProfile,
  accessToken: string,
  tokenScope: string | undefined,
): Promise<{ accountId: number }> => {
  const githubUser = await upsertUser(profile);
  const encryptedAccessToken = encryptSecret(accessToken);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.gitHubIdentity.findUnique({
      where: { githubId: BigInt(profile.id) },
    });

    if (existing) {
      await tx.gitHubIdentity.update({
        where: { id: existing.id },
        data: {
          githubUserId: githubUser.id,
          login: profile.login,
          avatarUrl: profile.avatarUrl,
          htmlUrl: profile.htmlUrl,
          encryptedAccessToken,
          tokenScope: tokenScope ?? existing.tokenScope,
        },
      });
      return { accountId: existing.accountId };
    }

    const account = await tx.account.create({
      data: {
        identity: {
          create: {
            githubId: BigInt(profile.id),
            githubUserId: githubUser.id,
            login: profile.login,
            avatarUrl: profile.avatarUrl,
            htmlUrl: profile.htmlUrl,
            encryptedAccessToken,
            tokenScope,
          },
        },
      },
    });

    return { accountId: account.id };
  });
};
