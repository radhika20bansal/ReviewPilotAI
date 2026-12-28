import type { AgentFinding, AgentInput, AgentResult } from "@reviewpilot/shared";
import { buildAgentResult, type Agent } from "./agent.js";
import {
  createFinding,
  FINDING_CATEGORY,
  findClosingParen,
  getSourceFiles,
  snippet,
  type FindingDetails,
  type SourceFile,
  type SourceLine,
} from "./diff.js";
import { TODO_MARKER } from "./mock-code-quality.agent.js";

const TRACKED_ISSUE = /(?:#\d+|\b[A-Z][A-Z0-9]+-\d+\b|https?:\/\/)/;
const SCRIPT_PATH = /(?:^|\/)(?:scripts?|bin|cli|tools|seeds?|migrations?)\/|(?:^|\/)(?:seed|cli)\.[cm]?[jt]s$/i;
const MAX_PARAMS = 5;
const MAX_NESTING = 4;

const countParams = (params: string): number => {
  let depth = 0;
  let count = params.trim() === "" ? 0 : 1;
  for (let i = 0; i < params.length; i++) {
    const ch = params[i];
    if ("([{<".includes(ch)) depth++;
    else if (")]}".includes(ch) || (ch === ">" && params[i - 1] !== "=")) depth--;
    else if (ch === "," && depth === 0) count++;
  }
  return params.trim().endsWith(",") ? count - 1 : count;
};

export class CodeQualityAgent implements Agent {
  readonly name = "code-quality" as const;

  async run(input: AgentInput): Promise<AgentResult> {
    const startedAt = new Date();
    const findings: AgentFinding[] = [];

    for (const file of getSourceFiles(input)) {
      for (const hunk of file.hunks) {
        let nesting = 0;
        const blocks: boolean[] = [];

        for (const line of hunk) {
          if (line.added) {
            this.checkMarker(file, line, findings);
            if (!file.isTest && line.code.trim() !== "") this.checkMaintainability(file, line, findings);
            if (!file.isTest && file.language === "js" && /^\s*@ts-ignore\b/.test(line.comment)) {
              findings.push(
                createFinding(file.filename, line, {
                  severity: "LOW",
                  category: FINDING_CATEGORY.maintainability,
                  title: "@ts-ignore suppresses type errors",
                  description: "@ts-ignore hides every type error on the next line, including future ones.",
                  suggestion: "Fix the type error, or use @ts-expect-error with an explanation.",
                }),
              );
            }
          }

          if (file.language === "js" && !file.isTest) {
            for (let i = 0; i < line.code.length; i++) {
              const ch = line.code[i];
              if (ch === "{") {
                const prefix = line.code.slice(0, i);
                const control = /\b(?:if|for|while|switch|catch)\b[^{]*\)\s*$|\b(?:else|try|do|finally)\s*$/.test(prefix);
                blocks.push(control);
                if (control && ++nesting === MAX_NESTING + 1 && line.added) {
                  findings.push(
                    createFinding(file.filename, line, {
                      severity: "LOW",
                      category: FINDING_CATEGORY.maintainability,
                      title: "Deeply nested control flow",
                      description: `Control flow is nested ${nesting} levels deep, which makes this code harder to follow.`,
                      suggestion: "Use early returns or extract the inner logic into a separate function.",
                    }),
                  );
                }
              } else if (ch === "}" && blocks.pop()) {
                nesting--;
              }
            }
          }
        }
      }
    }
    return buildAgentResult(this.name, findings, startedAt);
  }

  private checkMarker(file: SourceFile, line: SourceLine, findings: AgentFinding[]): void {
    const marker = TODO_MARKER.exec(line.comment);
    if (!marker) return;
    const note = line.comment.slice(marker.index + marker[0].length);
    if (TRACKED_ISSUE.test(note)) return;

    const isFixme = marker[1] === "FIXME";
    const detail = note.replace(/^[\s:(-]+/, "").trim();
    findings.push(
      createFinding(file.filename, line, {
        severity: isFixme ? "LOW" : "INFO",
        category: FINDING_CATEGORY.maintainability,
        title: isFixme ? "Unresolved FIXME introduced" : "Unresolved TODO introduced",
        description: detail
          ? `A ${marker[1]} marker was added: "${snippet(detail, 120)}".`
          : `A ${marker[1]} marker was added in ${snippet(file.filename, 200)}.`,
        suggestion: `Resolve the ${marker[1]} or link it to a tracked issue before merging.`,
      }),
    );
  }

  private checkMaintainability(file: SourceFile, line: SourceLine, findings: AgentFinding[]): void {
    const { code } = line;
    const add = (details: Omit<FindingDetails, "category">) =>
      findings.push(createFinding(file.filename, line, { category: FINDING_CATEGORY.maintainability, ...details }));

    const isScript = SCRIPT_PATH.test(file.filename);

    if (file.language === "js") {
      if (!isScript && /\bconsole\.(?:log|debug|trace)\s*\(/.test(code)) {
        add({
          severity: "LOW",
          title: "Debug logging left in code",
          description: "console output appears to be leftover debugging.",
          suggestion: "Remove it or replace it with the application's logger.",
        });
      }
      if (/(?:^|[;{}\s])debugger\s*;?\s*$/.test(code)) {
        add({
          severity: "MEDIUM",
          title: "debugger statement left in code",
          description: "A debugger statement pauses execution when developer tools are open.",
          suggestion: "Remove the debugger statement.",
        });
      }
      if (/\.[cm]?tsx?$/i.test(file.filename) && /(?::\s*any\b|\bas\s+any\b|<any>|\bany\[\])/.test(code)) {
        add({
          severity: "LOW",
          title: "Explicit any type",
          description: "Using any disables type checking for this value.",
          suggestion: "Use a specific type, a generic, or unknown with narrowing.",
        });
      }
      if (/^\s*var\s+[A-Za-z_$[{]/.test(code)) {
        add({
          severity: "INFO",
          title: "var declaration",
          description: "var is function-scoped and hoisted, which can lead to surprising behaviour.",
          suggestion: "Use const or let instead.",
        });
      }

      const fn = /\bfunction\b\s*\*?\s*[\w$]*\s*(?:<[^>]*>)?\s*\(/.exec(code);
      const method = fn ?? /^\s*(?:(?:public|private|protected|static|async|override)\s+)*(?!(?:if|for|while|switch|catch|return|function)\b)[\w$]+\s*\(/.exec(code);
      if (method) {
        const open = method.index + method[0].length - 1;
        const close = findClosingParen(code, open);
        const tail = close === -1 ? "" : code.slice(close + 1);
        if (close !== -1 && (fn || /^\s*(?::[^=]+)?\{\s*$/.test(tail))) {
          this.checkParamCount(countParams(code.slice(open + 1, close)), add);
        }
      }
      return;
    }

    if (!isScript && /(?<![\w.])(?:breakpoint\(\)|(?:i?pdb)\.set_trace\(\))/.test(code)) {
      add({
        severity: "MEDIUM",
        title: "Debugger breakpoint left in code",
        description: "This call stops execution and opens a debugger.",
        suggestion: "Remove the breakpoint.",
      });
    }
    const def = /^\s*(?:async\s+)?def\s+\w+\s*\(/.exec(code);
    if (def) {
      const open = def[0].length - 1;
      const close = findClosingParen(code, open);
      if (close !== -1) {
        const params = code.slice(open + 1, close).replace(/^\s*(?:self|cls)\s*,?/, "");
        this.checkParamCount(countParams(params), add);
      }
    }
  }

  private checkParamCount(count: number, add: (details: Omit<FindingDetails, "category">) => void): void {
    if (count <= MAX_PARAMS) return;
    add({
      severity: "LOW",
      title: "Too many function parameters",
      description: `This function takes ${count} parameters, which makes calls harder to read and maintain.`,
      suggestion: "Group related parameters into an options object.",
    });
  }
}
