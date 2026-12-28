import type { AgentFinding } from "@reviewpilot/shared";
import { buildAgentResult, type Agent } from "./agent.js";
import { parsePatch } from "./diff.js";

export const TODO_MARKER = /\b(TODO|FIXME)\b/;

const findAddedTodoLines = (patch: string): number[] =>
  parsePatch(patch)
    .flat()
    .filter((line) => line.added && TODO_MARKER.test(line.text))
    .map((line) => line.lineNumber);

// Deterministic stand-in used to exercise the Agent contract without an AI provider.
export const mockCodeQualityAgent: Agent = {
  name: "code-quality",

  async run(input) {
    const startedAt = new Date();

    const findings = input.files.flatMap((file): AgentFinding[] =>
      file.patch === null
        ? []
        : findAddedTodoLines(file.patch).map((line) => ({
            severity: "INFO",
            category: "maintainability",
            title: "Unresolved TODO introduced",
            description: `A TODO/FIXME marker was added in ${file.filename}.`,
            filePath: file.filename,
            startLine: line,
            endLine: line,
            suggestion: "Resolve the TODO or link it to a tracked issue before merging.",
          })),
    );
    return buildAgentResult("code-quality", findings, startedAt);
  },
};
