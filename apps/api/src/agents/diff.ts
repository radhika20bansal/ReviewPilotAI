import type { AgentFinding, AgentInput, FindingSeverity } from "@reviewpilot/shared";

export type DiffFile = AgentInput["files"][number];

export type DiffLine = {
  lineNumber: number;
  text: string;
  added: boolean;
};

// A contiguous run of new-file lines. Context lines are kept for surrounding context only.
export type DiffHunk = DiffLine[];

export type SourceLine = DiffLine & {
  // Comments and string contents blanked out; offsets match `text`.
  code: string;
  // Comments blanked out, strings kept.
  uncommented: string;
  comment: string;
  indent: number;
};

export type SourceHunk = SourceLine[];

export type Language = "js" | "python";

export type SourceFile = {
  filename: string;
  language: Language;
  isTest: boolean;
  hunks: SourceHunk[];
};

const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export const parsePatch = (patch: string): DiffHunk[] => {
  const hunks: DiffHunk[] = [];
  let current: DiffHunk | null = null;
  let newLine = 0;
  let oldLeft = 0;
  let newLeft = 0;

  const rawLines = patch.split("\n");
  rawLines.forEach((raw, index) => {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const header = HUNK_HEADER.exec(line);
    if (header) {
      current = [];
      hunks.push(current);
      oldLeft = header[1] === undefined ? 1 : Number(header[1]);
      newLine = Number(header[2]);
      newLeft = header[3] === undefined ? 1 : Number(header[3]);
      return;
    }
    if (!current) return;

    const isTrailingBlank = line === "" && index === rawLines.length - 1;
    if (line.startsWith("+")) {
      current.push({ lineNumber: newLine++, text: line.slice(1), added: true });
      newLeft--;
    } else if (line.startsWith("-")) {
      oldLeft--;
    } else if (line.startsWith(" ") || (line === "" && !isTrailingBlank && oldLeft > 0 && newLeft > 0)) {
      current.push({ lineNumber: newLine++, text: line.slice(1), added: false });
      oldLeft--;
      newLeft--;
    } else if (!line.startsWith("\\")) {
      current = null;
    }
  });

  return hunks.filter((hunk) => hunk.some((line) => line.added && line.lineNumber > 0));
};

const JS_EXTENSION = /\.(?:[cm]?[jt]sx?)$/i;
const PYTHON_EXTENSION = /\.py$/i;
const IGNORED_PATH =
  /(?:^|\/)(?:node_modules|dist|build|coverage|vendor|generated|\.next)\/|\.min\.[cm]?js$|\.d\.[cm]?ts$|\.generated\./i;
const TEST_PATH =
  /(?:^|\/)(?:__tests__|__mocks__|tests?|specs?|fixtures?|mocks?|examples?|e2e)\/|\.(?:test|spec|stories|mock)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]+\.py$|_test\.py$/i;

export const isIgnoredPath = (filename: string): boolean => IGNORED_PATH.test(filename);
export const isTestPath = (filename: string): boolean => TEST_PATH.test(filename);

export const detectLanguage = (filename: string): Language | null => {
  if (JS_EXTENSION.test(filename)) return "js";
  if (PYTHON_EXTENSION.test(filename)) return "python";
  return null;
};

const blank = (chars: string[], from: number, to: number) => {
  for (let i = from; i < to; i++) chars[i] = " ";
};

const REGEX_PREFIX = /(?:^|[=(,:;!&|?{[+\-*%~^]|\breturn|\btypeof)\s*$/;

export const lexHunk = (hunk: DiffHunk, language: Language): SourceHunk => {
  const first = hunk.find((line) => line.text.trim() !== "")?.text.trim() ?? "";
  let inBlockComment = language === "js" && /^\*(?:\s|\/|$)/.test(first);
  let openQuote: string | null = null;
  // Brace depth of each open `${...}` interpolation inside a template literal.
  const interpolations: number[] = [];
  let braceDepth = 0;

  return hunk.map((line) => {
    const { text } = line;
    const code = text.split("");
    const uncommented = text.split("");
    const comments: string[] = [];
    let i = 0;

    while (i < text.length) {
      if (inBlockComment) {
        const end = text.indexOf("*/", i);
        const stop = end === -1 ? text.length : end + 2;
        comments.push(text.slice(i, end === -1 ? text.length : end));
        blank(code, i, stop);
        blank(uncommented, i, stop);
        inBlockComment = end === -1;
        i = stop;
        continue;
      }

      if (openQuote) {
        if (text[i] === "\\") {
          blank(code, i, Math.min(i + 2, text.length));
          i += 2;
          continue;
        }
        if (openQuote === "`" && text.startsWith("${", i)) {
          interpolations.push(braceDepth);
          braceDepth++;
          openQuote = null;
          i += 2;
          continue;
        }
        if (text.startsWith(openQuote, i)) {
          i += openQuote.length;
          openQuote = null;
          continue;
        }
        code[i] = " ";
        i++;
        continue;
      }

      const ch = text[i];

      if ((language === "js" && text.startsWith("//", i)) || (language === "python" && ch === "#")) {
        comments.push(text.slice(i + (language === "js" ? 2 : 1)));
        blank(code, i, text.length);
        blank(uncommented, i, text.length);
        break;
      }
      if (language === "js" && text.startsWith("/*", i)) {
        blank(code, i, i + 2);
        blank(uncommented, i, i + 2);
        inBlockComment = true;
        i += 2;
        continue;
      }

      if (ch === '"' || ch === "'" || (language === "js" && ch === "`")) {
        const triple = ch.repeat(3);
        openQuote = language === "python" && text.startsWith(triple, i) ? triple : ch;
        i += openQuote.length;
        continue;
      }

      if (language === "js" && ch === "/" && canStartRegex(code, i)) {
        const end = findRegexEnd(text, i);
        if (end !== -1) {
          blank(code, i + 1, end);
          i = end + 1;
          continue;
        }
      }

      if (ch === "{") braceDepth++;
      if (ch === "}") {
        braceDepth--;
        if (interpolations.length > 0 && interpolations[interpolations.length - 1] === braceDepth) {
          interpolations.pop();
          openQuote = "`";
        }
      }
      i++;
    }

    // Single-line quotes cannot span lines; recover from stray quotes (e.g. JSX text).
    if (openQuote === '"' || openQuote === "'") openQuote = null;

    const leading = /^[ \t]*/.exec(text)?.[0] ?? "";
    return {
      ...line,
      code: code.join(""),
      uncommented: uncommented.join(""),
      comment: comments.join(" ").trim(),
      indent: leading.replace(/\t/g, "    ").length,
    };
  });
};

const canStartRegex = (code: string[], index: number): boolean => {
  let end = index;
  while (end > 0 && code[end - 1] === " ") end--;
  if (end === 0) return true;
  return REGEX_PREFIX.test(code.slice(Math.max(0, end - 8), end).join(""));
};

const findRegexEnd = (text: string, start: number): number => {
  let inClass = false;
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\") i++;
    else if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    else if (ch === "/" && !inClass) return i > start + 1 ? i : -1;
  }
  return -1;
};

export const getSourceFiles = (input: AgentInput): SourceFile[] =>
  input.files.flatMap((file) => {
    if (file.patch === null || file.status === "removed" || isIgnoredPath(file.filename)) return [];
    const language = detectLanguage(file.filename);
    if (!language) return [];
    const hunks = parsePatch(file.patch).map((hunk) => lexHunk(hunk, language));
    if (hunks.length === 0) return [];
    return [{ filename: file.filename, language, isTest: isTestPath(file.filename), hunks }];
  });

export const FINDING_CATEGORY = {
  nullSafety: "null-safety",
  errorHandling: "error-handling",
  correctness: "correctness",
  secrets: "secrets",
  injection: "injection",
  inputHandling: "input-handling",
  complexity: "complexity",
  io: "io",
  maintainability: "maintainability",
} as const;

export type FindingCategory = (typeof FINDING_CATEGORY)[keyof typeof FINDING_CATEGORY];

export type FindingDetails = {
  severity: FindingSeverity;
  category: FindingCategory;
  title: string;
  description: string;
  suggestion: string;
};

export const snippet = (value: string, max = 60): string => {
  const trimmed = value.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
};

export const createFinding = (
  filePath: string,
  line: DiffLine,
  details: FindingDetails,
  end: DiffLine = line,
): AgentFinding => ({
  ...details,
  filePath,
  startLine: line.lineNumber,
  endLine: end.added && end.lineNumber >= line.lineNumber ? end.lineNumber : line.lineNumber,
});

export const findClosingParen = (code: string, open: number): number => {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "(") depth++;
    else if (code[i] === ")" && --depth === 0) return i;
  }
  return -1;
};

export const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
