import { z } from "zod";
import { MAX_PAGE, MAX_PER_PAGE, MAX_PULL_NUMBER } from "../config/limits.js";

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

const positiveIntParam = (max: number, label: string) =>
  z
    .string()
    .regex(/^[1-9]\d*$/, `${label} must be a positive integer`)
    .transform((value) => Number(value))
    .pipe(z.number().int().positive().max(max));

const pageSchema = z.coerce.number().int().min(1).max(MAX_PAGE).default(1);
const perPageSchema = z.coerce.number().int().min(1).max(MAX_PER_PAGE).default(30);

export const repoParamsSchema = z.object({
  owner: ownerSchema,
  repo: repoSchema,
});

export const pullRequestParamsSchema = repoParamsSchema.extend({
  pullNumber: positiveIntParam(MAX_PULL_NUMBER, "Pull request number"),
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
