import type { AgentFinding, AgentInput, AgentResult } from "@reviewpilot/shared";
import { buildAgentResult, type Agent } from "./agent.js";
import {
  createFinding,
  escapeRegExp,
  FINDING_CATEGORY,
  findClosingParen,
  getSourceFiles,
  snippet,
  type SourceFile,
  type SourceHunk,
  type SourceLine,
} from "./diff.js";

const NULLABLE_CALL =
  /(?:\.(?:find|findLast|querySelector|closest|getElementById|getItem|exec|match|findUnique|findFirst|findOne|findById)\s*\()/g;
const DB_LOOKUP = /\.(?:findUnique|findFirst|findOne|findById)\s*\($/;
const TYPEOF_RESULTS = new Set([
  "undefined",
  "object",
  "boolean",
  "number",
  "bigint",
  "string",
  "symbol",
  "function",
]);

type NullableCall = { start: number; end: number; name: string };

const findNullableCalls = (code: string): NullableCall[] => {
  const calls: NullableCall[] = [];
  for (const match of code.matchAll(NULLABLE_CALL)) {
    const open = match.index + match[0].length - 1;
    const close = findClosingParen(code, open);
    if (close === -1) continue;
    const before = code.slice(0, match.index);
    const name = match[0].slice(1).replace(/\s*\($/, "");
    // `.find(` on a repository or `.match(` on a router is not necessarily nullable.
    if (name === "find" && /(?:repo|repository|model|db|collection|prisma\.\w+)$/i.test(before)) continue;
    if (name === "match" && !/\b(?:str|string|text|value|input|line|name|url|path|message|content|s)$/i.test(before)) {
      continue;
    }
    if (name === "exec" && !/\/[a-z]*$|(?:regex|regexp|pattern|re)$/i.test(before)) continue;
    if (name === "getItem" && !/storage$/i.test(before)) continue;
    calls.push({ start: match.index, end: close, name });
  }
  return calls;
};

const receiverOf = (code: string, start: number): string => {
  const match = /[\w$.\]\)]+$/.exec(code.slice(0, start));
  return match?.[0] ?? "";
};

const LITERAL_VALUE = /^(?:(?:true|false|null|undefined)\b|-?\d|["'`])/;

const isIntentionalAssignment = (
  hunk: SourceHunk,
  index: number,
  keyword: string,
  target: string,
  value: string,
  bodyStart: number,
): boolean => {
  const line = hunk[index];
  if (/no-cond-assign/.test(line.comment)) return true;
  if (/disable-next-line\b.*\bno-cond-assign/.test(hunk[index - 1]?.comment ?? "")) return true;
  if (LITERAL_VALUE.test(value)) return false;

  // Idiomatic `while (match = regex.exec(text))` and `if (user = lookup(id))`.
  if (/^await\s/.test(value) || /\)\s*$/.test(value)) return true;

  const ref = new RegExp(`(?<![\\w$.])${escapeRegExp(target)}(?![\\w$])`);
  // Linked traversal such as `while (node = node.next)`.
  if (keyword === "while" && value.startsWith(`${target}.`)) return true;

  // Using the assigned variable in the body suggests the assignment was deliberate.
  const inlineBody = line.code.slice(bodyStart);
  if (ref.test(inlineBody)) return true;
  if (!/\{\s*$/.test(inlineBody)) return false;

  for (let i = index + 1; i < hunk.length && i <= index + 8; i++) {
    const next = hunk[i];
    if (next.code.trim() === "") continue;
    if (next.indent <= line.indent) break;
    if (ref.test(next.code)) return true;
  }
  return false;
};

export class BugDetectionAgent implements Agent {
  readonly name = "bug" as const;

  async run(input: AgentInput): Promise<AgentResult> {
    const startedAt = new Date();
    const findings: AgentFinding[] = [];

    for (const file of getSourceFiles(input)) {
      for (const hunk of file.hunks) {
        const hunkFindings: AgentFinding[] = [];
        switch (file.language) {
          case "js":
            this.scanJs(file, hunk, hunkFindings);
            break;
        
          case "python":
            this.scanPython(file, hunk, hunkFindings);
            break;
        
          default:
            // Unsupported language: skip safely.
            break;
        }

        // Keep every reported range on consecutive added lines.
        const added = new Set(hunk.filter((line) => line.added).map((line) => line.lineNumber));
        for (const finding of hunkFindings) {
          if (finding.startLine === null || !added.has(finding.startLine)) continue;
          let endLine = finding.startLine;
          while (endLine < (finding.endLine ?? endLine) && added.has(endLine + 1)) endLine++;
          findings.push({ ...finding, endLine });
        }
      }
    }
    return buildAgentResult(this.name, findings, startedAt);
  }

  private scanJs(file: SourceFile, hunk: SourceHunk, findings: AgentFinding[]): void {
    hunk.forEach((line, index) => {
      if (!line.added || line.code.trim() === "") return;
      this.checkNullSafety(file, hunk, index, findings);
      this.checkErrorHandling(file, hunk, index, findings);
      this.checkCorrectness(file, hunk, index, findings);
    });
  }

  private checkNullSafety(file: SourceFile, hunk: SourceHunk, index: number, findings: AgentFinding[]): void {
    const line = hunk[index];
    const { code } = line;

    for (const call of findNullableCalls(code)) {
      let after = code.slice(call.end + 1);
      const isDb = DB_LOOKUP.test(code.slice(call.start, code.indexOf("(", call.start) + 1));
      if (isDb) {
        // Only `(await repo.findUnique(...)).field` dereferences the result directly.
        const prefix = code.slice(0, call.start);
        if (!/\(\s*await\s+[\w$.]+$/.test(prefix) || !/^\s*\)/.test(after)) continue;
        after = after.replace(/^\s*\)/, "");
      }
      if (!/^(?:\.[A-Za-z_$]|\[)/.test(after)) continue;
      // A guard earlier on the same line makes the access ambiguous.
      if (/(?:&&|\|\||\?\?|\bif\s*\(|\bwhile\s*\()/.test(code.slice(0, call.start))) continue;

      const expression = snippet(`${receiverOf(code, call.start)}.${call.name}(...)`);
      findings.push(
        createFinding(file.filename, line, {
          severity: "MEDIUM",
          category: FINDING_CATEGORY.nullSafety,
          title: "Potential access on a null or undefined result",
          description: `\`${expression}\` can return null or undefined, and its result is dereferenced immediately.`,
          suggestion: "Use optional chaining (?.) or check the result before accessing it.",
        }),
      );
      return;
    }

    const envAccess = /\bprocess\.env\.([A-Z0-9_]+)\.[A-Za-z_$]/.exec(code);
    if (envAccess && !/(?:&&|\|\||\?\?|\bif\s*\()/.test(code.slice(0, envAccess.index))) {
      const variable = `process.env.${envAccess[1]}`;
      const guarded = hunk
        .slice(0, index)
        .some((prev) => prev.code.includes(variable) && /\b(?:if|assert|throw)\b|\?\?|\|\|/.test(prev.code));
      if (!guarded) {
        findings.push(
          createFinding(file.filename, line, {
            severity: "LOW",
            category: FINDING_CATEGORY.nullSafety,
            title: "Potential access on an unset environment variable",
            description: `\`${snippet(variable)}\` may be undefined when it is dereferenced.`,
            suggestion: "Validate the variable at startup or provide a fallback with ??.",
          }),
        );
        return;
      }
    }

    const inconsistent = /(?<![\w$.])([A-Za-z_$][\w$]*)\?\.[\w$.?]+\s*(?:\|\||\?\?)\s*([A-Za-z_$][\w$]*)\.[A-Za-z_$]/.exec(code);
    if (inconsistent && inconsistent[1] === inconsistent[2]) {
      findings.push(
        createFinding(file.filename, line, {
          severity: "MEDIUM",
          category: FINDING_CATEGORY.nullSafety,
          title: "Inconsistent optional chaining",
          description: `\`${snippet(inconsistent[1])}\` is treated as possibly nullish, but the fallback dereferences it directly.`,
          suggestion: "Use optional chaining on the fallback as well, or provide a default value.",
        }),
      );
      return;
    }

    this.checkUncheckedVariable(file, hunk, index, findings);
  }

  private checkUncheckedVariable(file: SourceFile, hunk: SourceHunk, index: number, findings: AgentFinding[]): void {
    const line = hunk[index];
    const windowStart = Math.max(0, index - 8);

    for (let i = index - 1; i >= windowStart; i--) {
      const source = hunk[i];
      const assignment = /^\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(await\s+)?([\w$.]+)\s*\(/.exec(
        source.code,
      );
      if (!assignment) continue;

      const [, name, awaited, callee] = assignment;
      const open = assignment[0].length - 1;
      const close = findClosingParen(source.code, open);
      if (close === -1 || !/^\s*;?\s*$/.test(source.code.slice(close + 1))) continue;

      const call = findNullableCalls(source.code).find((candidate) => candidate.end === close);
      if (!call) continue;
      const isDb = DB_LOOKUP.test(source.code.slice(call.start, open + 1));
      if (isDb !== Boolean(awaited)) continue;

      const ref = new RegExp(`(?<![\\w$.])${escapeRegExp(name)}(?![\\w$])`);
      const between = hunk.slice(i + 1, index);
      // Any earlier mention may be a guard, reassignment or narrowing.
      if (between.some((other) => ref.test(other.code))) continue;
      // Leaving the declaring block or entering a callback makes the flow unclear.
      if (between.some((other) => /^\s*\}/.test(other.code) || /=>|\bfunction\b|\bif\s*\(/.test(other.code))) continue;
      if (line.indent !== source.indent) continue;

      const access = new RegExp(`(?<![\\w$.])${escapeRegExp(name)}(?:\\.[A-Za-z_$]|\\[)`).exec(line.code);
      if (!access) continue;
      const prefix = line.code.slice(0, access.index);
      if (ref.test(prefix) || /\b(?:if|while|typeof)\b|=>|\bfunction\b/.test(line.code)) continue;

      findings.push(
        createFinding(file.filename, line, {
          severity: "MEDIUM",
          category: FINDING_CATEGORY.nullSafety,
          title: "Potential use of an unchecked nullable value",
          description: `\`${snippet(name)}\` comes from \`${snippet(callee)}(...)\` on line ${source.lineNumber}, which may return null or undefined, and is dereferenced without a visible check.`,
          suggestion: `Check that \`${snippet(name)}\` is defined before using it, or use optional chaining.`,
        }),
      );
      return;
    }
  }

  private checkErrorHandling(file: SourceFile, hunk: SourceHunk, index: number, findings: AgentFinding[]): void {
    const line = hunk[index];
    const { code } = line;

    const catchBlock = /(?:^|[^\w$.])catch\s*(?:\([^)]*\))?\s*\{/.exec(code);
    if (catchBlock) {
      const bodyStart = catchBlock.index + catchBlock[0].length;
      const rest = code.slice(bodyStart);
      const sameLine = /^\s*\}/.test(rest);
      let end: SourceLine | null = sameLine ? line : null;
      let hasComment = line.comment !== "" && line.text.indexOf("/", bodyStart) !== -1;

      if (!sameLine && rest.trim() === "") {
        for (let i = index + 1; i < hunk.length; i++) {
          const next = hunk[i];
          if (next.comment !== "") hasComment = true;
          if (next.code.trim() === "") continue;
          if (/^\s*\}/.test(next.code)) end = next;
          break;
        }
      }

      if (end && !hasComment) {
        findings.push(
          createFinding(
            file.filename,
            line,
            {
              severity: "MEDIUM",
              category: FINDING_CATEGORY.errorHandling,
              title: "Empty catch block",
              description: "This catch block silently swallows errors, which can hide failures.",
              suggestion: "Handle, log or rethrow the error. If ignoring it is intentional, add a comment explaining why.",
            },
            end,
          ),
        );
      }
    }

    const emptyPromiseCatch =
      /\.catch\(\s*(?:(?:async\s+)?(?:\(\s*[\w$]*\s*\)|[A-Za-z_$][\w$]*)\s*=>\s*(?:\{\s*\}|undefined|null|void 0)|function\s*\(\s*[\w$]*\s*\)\s*\{\s*\})\s*\)/;
    if (emptyPromiseCatch.test(code) && line.comment === "") {
      findings.push(
        createFinding(file.filename, line, {
          severity: "LOW",
          category: FINDING_CATEGORY.errorHandling,
          title: "Promise rejection silently ignored",
          description: "This .catch() handler discards the rejection without handling or logging it.",
          suggestion: "Log or handle the rejection, or document why it can be ignored.",
        }),
      );
    }

    if (/(?:^|[^\w$.])throw\s+["'`]/.test(code)) {
      findings.push(
        createFinding(file.filename, line, {
          severity: "LOW",
          category: FINDING_CATEGORY.errorHandling,
          title: "String thrown instead of an Error",
          description: "Throwing a string loses the stack trace and breaks handlers that expect an Error object.",
          suggestion: "Throw an Error instance, for example `throw new Error(...)`.",
        }),
      );
    }
  }

  private checkCorrectness(file: SourceFile, hunk: SourceHunk, index: number, findings: AgentFinding[]): void {
    const line = hunk[index];
    const { code } = line;
    const add = (title: string, description: string, suggestion: string, severity: AgentFinding["severity"] = "HIGH") =>
      findings.push(
        createFinding(file.filename, line, { severity, category: FINDING_CATEGORY.correctness, title, description, suggestion }),
      );

    if (/[!=]==?\s*NaN\b|\bNaN\s*[!=]==?/.test(code)) {
      add("Comparison with NaN", "NaN is never equal to any value, including itself, so this comparison is constant.", "Use Number.isNaN(value).");
    }

    const selfCompare = /(?<![\w$.\])])([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*[!=]==?\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)(?![\w$.(\[])/.exec(code);
    if (
      selfCompare &&
      selfCompare[1] === selfCompare[2] &&
      /(?:^|[(,;{?:]|&&|\|\||=>|\breturn)\s*$/.test(code.slice(0, selfCompare.index)) &&
      /^\s*(?:$|[),;}]|&&|\|\||\?)/.test(code.slice(selfCompare.index + selfCompare[0].length))
    ) {
      add(
        "Value compared with itself",
        `\`${snippet(selfCompare[1])}\` is compared with itself, which is likely a typo.`,
        "Check whether one side should refer to a different value.",
        "MEDIUM",
      );
    }

    const selfAssign = /^\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*=\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*;?\s*$/.exec(code);
    if (selfAssign && selfAssign[1] === selfAssign[2]) {
      add(
        "Variable assigned to itself",
        `\`${snippet(selfAssign[1])}\` is assigned to itself, which has no effect.`,
        "Remove the assignment or assign the intended value.",
        "MEDIUM",
      );
    }

    const condition = /(?<![\w$.])(if|while)\s*\(/.exec(code);
    if (condition) {
      const open = condition.index + condition[0].length - 1;
      const close = findClosingParen(code, open);
      const inner = close === -1 ? "" : code.slice(open + 1, close);
      const assignment = /^\s*([A-Za-z_$][\w$.]*)\s*=(?![=>])\s*([^=]+)$/.exec(inner);
      if (
        assignment &&
        !isIntentionalAssignment(hunk, index, condition[1], assignment[1], assignment[2].trim(), close + 1)
      ) {
        add(
          "Assignment inside a condition",
          "This condition assigns a value where a comparison may have been intended.",
          "Use === for comparison, or move the assignment out of the condition.",
          "MEDIUM",
        );
      }
    }

    const typeofCheck = /\btypeof\s+[\w$.]+\s*[!=]==?\s*(["'])\s*\1/.exec(code);
    if (typeofCheck) {
      const quote = typeofCheck.index + typeofCheck[0].indexOf(typeofCheck[1]);
      const value = line.text.slice(quote + 1, typeofCheck.index + typeofCheck[0].length - 1);
      if (!TYPEOF_RESULTS.has(value)) {
        add(
          "Invalid typeof comparison",
          `typeof never returns "${snippet(value)}", so this comparison is constant.`,
          "Compare against a valid typeof result such as \"string\" or \"number\".",
        );
      }
    }

    if (/\.length\s*<\s*0\b/.test(code)) {
      add("Impossible length check", "A length can never be negative, so this condition is always false.", "Use `.length === 0` to check for an empty collection.");
    }

    if (/\.forEach\(\s*async\b/.test(code)) {
      add(
        "Async callback passed to forEach",
        "forEach does not wait for async callbacks, so later code may run before the work finishes.",
        "Use a for...of loop with await, or Promise.all with map.",
        "MEDIUM",
      );
    }
  }

  private scanPython(file: SourceFile, hunk: SourceHunk, findings: AgentFinding[]): void {
    hunk.forEach((line, index) => {
      if (!line.added) return;
      const { code } = line;

      const except = /^\s*except\s*(?:(?:Base)?Exception(?:\s+as\s+\w+)?\s*)?:\s*(.*)$/.exec(code);
      if (except) {
        const inline = except[1].trim();
        const next = hunk[index + 1];
        const swallowed =
          inline === "pass" ||
          (inline === "" && next !== undefined && next.code.trim() === "pass" && next.indent > line.indent);
        const commented = line.comment !== "" || (inline === "" && next?.comment);
        if (swallowed && !commented) {
          findings.push(
            createFinding(
              file.filename,
              line,
              {
                severity: "MEDIUM",
                category: FINDING_CATEGORY.errorHandling,
                title: "Exception silently ignored",
                description: "This broad except clause swallows errors with pass.",
                suggestion: "Catch a specific exception and handle or log it.",
              },
              inline === "" ? next : line,
            ),
          );
        }
      }

      const lookup = /(?:\bre\.(?:match|search|fullmatch)|\bos\.environ\.get|\bos\.getenv)\s*\(/.exec(code);
      if (lookup) {
        const close = findClosingParen(code, lookup.index + lookup[0].length - 1);
        const args = close === -1 ? "" : code.slice(lookup.index + lookup[0].length, close);
        const hasDefault = /environ\.get|getenv/.test(lookup[0]) && args.includes(",");
        if (close !== -1 && !hasDefault && /^(?:\.\w|\[)/.test(code.slice(close + 1))) {
          findings.push(
            createFinding(file.filename, line, {
              severity: "MEDIUM",
              category: FINDING_CATEGORY.nullSafety,
              title: "Potential access on a None result",
              description: `\`${lookup[0].replace(/\s*\($/, "")}(...)\` can return None, and its result is used immediately.`,
              suggestion: "Check the result for None before accessing it.",
            }),
          );
        }
      }

      if (/\b(?:is|is not)\s+(?:-?\d+|["'])/.test(code)) {
        findings.push(
          createFinding(file.filename, line, {
            severity: "MEDIUM",
            category: FINDING_CATEGORY.correctness,
            title: "Identity comparison with a literal",
            description: "`is` compares object identity, so comparing with a literal can give unexpected results.",
            suggestion: "Use == or != to compare values.",
          }),
        );
      }
    });
  }
}
