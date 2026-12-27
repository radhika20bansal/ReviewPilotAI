import { z } from "zod";

const ownerSchema = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/,
    "Owner must be 1-39 characters: letters, numbers or hyphens, not starting with a hyphen",
  );

const repoSchema = z
  .string()
  .regex(
    /^[A-Za-z0-9._-]{1,100}$/,
    "Repository name must be 1-100 characters: letters, numbers, '.', '_' or '-'",
  )
  .refine((name) => name !== "." && name !== "..", "Invalid repository name");

const pageSchema = z.coerce.number().int().min(1).default(1);
const perPageSchema = z.coerce.number().int().min(1).max(100).default(30);

export const repoParamsSchema = z.object({
  owner: ownerSchema,
  repo: repoSchema,
});

export const pullRequestParamsSchema = repoParamsSchema.extend({
  pullNumber: z.coerce.number().int().positive(),
});

export const paginationQuerySchema = z.object({
  page: pageSchema,
  perPage: perPageSchema,
});

export const listRepositoriesQuerySchema = paginationQuerySchema.extend({
  sort: z.enum(["created", "updated", "pushed", "full_name"]).default("updated"),
});

export type RepoParams = z.infer<typeof repoParamsSchema>;
export type PullRequestParams = z.infer<typeof pullRequestParamsSchema>;
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type ListRepositoriesQuery = z.infer<typeof listRepositoriesQuerySchema>;
