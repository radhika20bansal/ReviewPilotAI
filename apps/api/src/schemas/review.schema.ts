import { z } from "zod";
import { paginationQuerySchema, pullRequestParamsSchema } from "./github.schema.js";

export const reviewIdParamsSchema = z.object({
  reviewId: z.coerce.number().int().positive(),
});

export const reviewHistoryParamsSchema = pullRequestParamsSchema;

export const reviewHistoryQuerySchema = paginationQuerySchema;

export type ReviewIdParams = z.infer<typeof reviewIdParamsSchema>;
export type ReviewHistoryParams = z.infer<typeof reviewHistoryParamsSchema>;
export type ReviewHistoryQuery = z.infer<typeof reviewHistoryQuerySchema>;
