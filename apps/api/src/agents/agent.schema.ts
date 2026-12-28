import type { AgentExecutionMetadata, AgentFinding, AgentResult } from "@reviewpilot/shared";
import { z } from "zod";

const lineNumberSchema = z.number().int().positive().nullable();
const tokenCountSchema = z.number().int().nonnegative().nullable();

export const agentNameSchema = z.enum(["bug", "security", "performance", "code-quality"]);

export const findingSeveritySchema = z.enum(["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"]);

export const agentFindingSchema = z
  .object({
    severity: findingSeveritySchema,
    category: z.string().trim().min(1).max(100),
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(5000),
    filePath: z.string().trim().min(1).nullable(),
    startLine: lineNumberSchema,
    endLine: lineNumberSchema,
    suggestion: z.string().trim().min(1).nullable(),
  })
  .superRefine((finding, ctx) => {
    if (finding.startLine !== null && finding.filePath === null) {
      ctx.addIssue({ code: "custom", path: ["filePath"], message: "Line numbers require a file path" });
    }
    if (finding.endLine !== null && finding.startLine === null) {
      ctx.addIssue({ code: "custom", path: ["startLine"], message: "endLine requires startLine" });
    }
    if (finding.endLine !== null && finding.startLine !== null && finding.endLine < finding.startLine) {
      ctx.addIssue({ code: "custom", path: ["endLine"], message: "endLine must be >= startLine" });
    }
  }) satisfies z.ZodType<AgentFinding>;

export const agentExecutionMetadataSchema = z
  .object({
    model: z.string().min(1).nullable(),
    promptTokens: tokenCountSchema,
    completionTokens: tokenCountSchema,
    startedAt: z.iso.datetime(),
    completedAt: z.iso.datetime(),
    durationMs: z.number().int().nonnegative(),
  })
  .superRefine((metadata, ctx) => {
    if (
      metadata.completedAt !== null &&
      metadata.startedAt !== null &&
      new Date(metadata.completedAt).getTime() < new Date(metadata.startedAt).getTime()
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["completedAt"],
        message: "Completion cannot precede start time"
      });
    }
  }) satisfies z.ZodType<AgentExecutionMetadata>;

export const agentResultSchema = z.object({
  agentName: agentNameSchema,
  findings: z.array(agentFindingSchema),
  metadata: agentExecutionMetadataSchema,
}) satisfies z.ZodType<AgentResult>;
