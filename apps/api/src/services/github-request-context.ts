import { AsyncLocalStorage } from "node:async_hooks";

export type GitHubRequestContext = {
  accountId: number;
  accessToken: string;
};

export const githubRequestContext = new AsyncLocalStorage<GitHubRequestContext>();

export const currentGitHubAccessToken = (): string | undefined =>
  githubRequestContext.getStore()?.accessToken;

export const currentAccountId = (): number | undefined =>
  githubRequestContext.getStore()?.accountId;
