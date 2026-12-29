import { z } from "zod";
import { MAX_REVIEW_ID } from "../config/limits.js";
import { paginationQuerySchema, pullRequestParamsSchema } from "./github.schema.js";

export const reviewIdParamsSchema = z.object({
  reviewId: z
    .string()
    .regex(/^[1-9]\d*$/, "Review ID must be a positive integer")
    .transform((value) => Number(value))
    .pipe(z.number().int().positive().max(MAX_REVIEW_ID)),
});

export const reviewHistoryParamsSchema = pullRequestParamsSchema;

export const reviewHistoryQuerySchema = paginationQuerySchema;

export type ReviewIdParams = z.infer<typeof reviewIdParamsSchema>;
export type ReviewHistoryParams = z.infer<typeof reviewHistoryParamsSchema>;
export type ReviewHistoryQuery = z.infer<typeof reviewHistoryQuerySchema>;
