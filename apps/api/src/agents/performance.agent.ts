import type { AgentFinding, AgentInput, AgentResult } from "@reviewpilot/shared";
import { buildAgentResult, type Agent } from "./agent.js";
import {
  createFinding,
  FINDING_CATEGORY,
  findClosingParen,
  getSourceFiles,
  snippet,
  type SourceFile,
  type SourceHunk,
  type SourceLine,
} from "./diff.js";

const SMALL_BOUND = 10;

type Loop = {
  line: SourceLine;
  // Whether the loop is known to run only a handful of times.
  bounded: boolean;
  retry: boolean;
  // For nesting reports when the outer loop is new and the inner one is unchanged.
  reported: boolean;
};

type LoopScope = Loop & { kind: "brace" | "paren" | "statement"; depth: number };

const JS_IO =
  /(?<![\w$.])(?:fetch|axios(?:\.(?:get|post|put|patch|delete|request))?|got(?:\.\w+)?|ky(?:\.\w+)?)\s*\(|\b(?:prisma|db|tx|trx|pool|knex|sequelize|mongoose|supabase)\b[\w$.]*\.(?:query|execute|raw|find\w*|create\w*|update\w*|upsert|delete\w*|insert\w*|count|aggregate|groupBy|select|save|\$queryRaw\w*|\$executeRaw\w*)\s*[(`]|\b\w*(?:[Rr]epository|[Rr]epo|[Mm]odel|[Cc]ollection|[Dd]ao)\.(?:find\w*|create\w*|update\w*|upsert|delete\w*|insert\w*|count|save|query)\s*\(|\b(?:api|apiClient|http|httpClient)\.(?:get|post|put|patch|delete|request|fetch)\s*\(/;
const PY_IO =
  /\b(?:requests|httpx|session)\.(?:get|post|put|patch|delete|request|query|execute|scalar|scalars)\s*\(|\bcursor\.(?:execute|executemany)\s*\(|\b\w+\.objects\.(?:get|filter|create|update|all|count|exists)\s*\(/;

const ITERATORS = /\.(?:forEach|map|filter|reduce|reduceRight|some|every|find|findIndex|findLast|flatMap)\s*\(/y;
const LOOP_KEYWORD = /(?:for(?:\s+await)?|while)\s*\(/y;

const isRetryLoop = (header: string): boolean => /retr|attempt|poll|backoff|tries/i.test(header);

const isBoundedJsLoop = (header: string): boolean => {
  const bound = /<=?\s*(\d+)\s*[;)]?/.exec(header);
  return bound !== null && Number(bound[1]) <= SMALL_BOUND;
};

const isSmallLiteralReceiver = (code: string, dot: number): boolean => {
  const before = code.slice(0, dot).trimEnd();
  if (!before.endsWith("]")) return false;
  const open = before.lastIndexOf("[");
  if (open === -1) return false;
  const items = before.slice(open + 1, -1);
  return !items.includes("...") && items.split(",").length <= SMALL_BOUND;
};

export class PerformanceAgent implements Agent {
  readonly name = "performance" as const;

  async run(input: AgentInput): Promise<AgentResult> {
    const startedAt = new Date();
    const findings: AgentFinding[] = [];

    for (const file of getSourceFiles(input)) {
      if (file.isTest) continue;
      for (const hunk of file.hunks) {
        if (file.language === "js") this.scanJs(file, hunk, findings);
        else this.scanPython(file, hunk, findings);
        this.checkRepeatedCalls(file, hunk, findings);
      }
    }
    return buildAgentResult(this.name, findings, startedAt);
  }

  private enterLoop(file: SourceFile, stack: Loop[], loop: Loop, findings: AgentFinding[]): void {
    const outer = stack.filter((candidate) => !candidate.bounded && !candidate.retry);
    if (loop.bounded || loop.retry || outer.length === 0) return;

    const parent = outer[outer.length - 1];
    const anchor = loop.line.added ? loop.line : parent.line.added && !parent.reported ? parent.line : null;
    if (!anchor) return;
    parent.reported = true;
    loop.reported = true;

    const depth = outer.length + 1;
    findings.push(
      createFinding(file.filename, anchor, {
        severity: depth >= 3 ? "MEDIUM" : "LOW",
        category: FINDING_CATEGORY.complexity,
        title: "Nested loop",
        description: `This introduces ${depth} levels of nested iteration (lines ${parent.line.lineNumber} and ${loop.line.lineNumber}), which can grow quickly with input size.`,
        suggestion: "Consider indexing one collection in a Map or Set, or restructuring the iteration.",
      }),
    );
  }

  private checkLoopBody(file: SourceFile, line: SourceLine, body: string, loop: Loop, findings: AgentFinding[]): void {
    if (!line.added || loop.retry) return;

    const io = (file.language === "js" ? JS_IO : PY_IO).exec(body);
    if (io && !loop.bounded) {
      const call = io[0].replace(/\s*[(`]$/, "");
      findings.push(
        createFinding(file.filename, line, {
          severity: "MEDIUM",
          category: FINDING_CATEGORY.io,
          title: "Database or API call inside a loop",
          description: `\`${snippet(call)}\` runs on every iteration of the loop on line ${loop.line.lineNumber}, which may cause an N+1 pattern.`,
          suggestion: "Batch the work into a single query or request, or cache repeated results.",
        }),
      );
      return;
    }

    if (file.language === "js") {
      const sync = /\b(?:readFileSync|writeFileSync|appendFileSync|readdirSync|execSync|execFileSync)\s*\(/.exec(body);
      if (sync) {
        findings.push(
          createFinding(file.filename, line, {
            severity: "LOW",
            category: FINDING_CATEGORY.io,
            title: "Blocking I/O inside a loop",
            description: `\`${sync[0].replace(/\s*\($/, "")}\` blocks the event loop on every iteration.`,
            suggestion: "Use the asynchronous variant or move the work outside the loop.",
          }),
        );
        return;
      }

      if (!loop.bounded) {
        const search = /(?<![\w$.])([A-Za-z_$][\w$]*)\.(includes|indexOf)\s*\(/.exec(body);
        if (search && /(?:s|list|List|array|Array|ids|Ids|items|Items)$/.test(search[1]) && !/^(?:this|class|status|address|process|message|text|str|string|url|path|name)$/.test(search[1])) {
          findings.push(
            createFinding(file.filename, line, {
              severity: "LOW",
              category: FINDING_CATEGORY.complexity,
              title: "Linear search inside a loop",
              description: `\`${snippet(search[1])}.${search[2]}\` scans the collection on every iteration.`,
              suggestion: "If this is an array, convert it to a Set before the loop for constant-time lookups.",
            }),
          );
        }
      }
    }
  }

  private scanJs(file: SourceFile, hunk: SourceHunk, findings: AgentFinding[]): void {
    const stack: LoopScope[] = [];
    let brace = 0;
    let paren = 0;
    // A loop header whose body has not started yet.
    let pending: Loop | null = null;
    let headerParen: { loop: Loop; depth: number } | null = null;

    for (const line of hunk) {
      const { code } = line;
      let bodyStart = 0;
      let checked = false;

      const checkBody = (end: number) => {
        const loop = stack[stack.length - 1];
        if (loop && !checked && end > bodyStart) {
          const before = findings.length;
          this.checkLoopBody(file, line, code.slice(bodyStart, end), loop, findings);
          checked = findings.length > before;
        }
        bodyStart = end;
      };

      for (let i = 0; i < code.length; i++) {
        const ch = code[i];

        if (pending && !/\s/.test(ch)) {
          const loop: Loop = pending;
          pending = null;
          if (ch === "{") {
            brace++;
            stack.push({ ...loop, kind: "brace", depth: brace });
            bodyStart = i + 1;
            continue;
          }
          stack.push({ ...loop, kind: "statement", depth: brace });
          bodyStart = i;
        }

        if (!headerParen && (i === 0 || !/[\w$.]/.test(code[i - 1]))) {
          LOOP_KEYWORD.lastIndex = i;
          const keyword = LOOP_KEYWORD.exec(code);
          if (keyword && !(keyword[0].startsWith("while") && /^\s*\}\s*while\s*\(.*\)\s*;?\s*$/.test(code))) {
            checkBody(i);
            const open = i + keyword[0].length - 1;
            const close = findClosingParen(code, open);
            const header = code.slice(open + 1, close === -1 ? code.length : close);
            paren++;
            headerParen = {
              depth: paren,
              loop: { line, bounded: isBoundedJsLoop(header), retry: isRetryLoop(header), reported: false },
            };
            i = open;
            bodyStart = i + 1;
            continue;
          }
        }

        if (ch === "." && !headerParen) {
          ITERATORS.lastIndex = i;
          const iterator = ITERATORS.exec(code);
          if (iterator) {
            const open = i + iterator[0].length - 1;
            const rest = code.slice(open + 1);
            // Only callbacks iterate; skip e.g. router or repo calls with plain arguments.
            const isCallback = /^\s*(?:async\s+)?(?:\(|function\b|[A-Za-z_$][\w$]*\s*=>)/.test(rest) || rest.trim() === "";
            const receiver = code.slice(0, i);
            if (isCallback && !/(?:repo|repository|model|db|prisma\.\w+|collection)$/i.test(receiver)) {
              checkBody(i);
              const loop: Loop = {
                line,
                bounded: isSmallLiteralReceiver(code, i),
                retry: false,
                reported: false,
              };
              this.enterLoop(file, stack, loop, findings);
              paren++;
              stack.push({ ...loop, kind: "paren", depth: paren });
              i = open;
              bodyStart = i + 1;
              continue;
            }
          }
        }

        if (ch === "(") paren++;
        else if (ch === ")") {
          if (headerParen && headerParen.depth === paren) {
            const { loop } = headerParen;
            headerParen = null;
            this.enterLoop(file, stack, loop, findings);
            pending = loop;
            bodyStart = i + 1;
          } else if (stack[stack.length - 1]?.kind === "paren" && stack[stack.length - 1].depth === paren) {
            checkBody(i);
            stack.pop();
            bodyStart = i + 1;
          }
          paren--;
        } else if (ch === "{") brace++;
        else if (ch === "}") {
          if (stack[stack.length - 1]?.kind === "brace" && stack[stack.length - 1].depth === brace) {
            checkBody(i);
            stack.pop();
            bodyStart = i + 1;
          }
          brace--;
        } else if (ch === ";" && stack[stack.length - 1]?.kind === "statement") {
          checkBody(i);
          stack.pop();
          bodyStart = i + 1;
        }
      }

      if (!headerParen) checkBody(code.length);
      if (stack[stack.length - 1]?.kind === "statement" && code.trim() !== "") stack.pop();
    }
  }

  private scanPython(file: SourceFile, hunk: SourceHunk, findings: AgentFinding[]): void {
    const stack: (Loop & { indent: number })[] = [];

    for (const line of hunk) {
      const { code } = line;
      if (code.trim() === "") continue;
      while (stack.length > 0 && line.indent <= stack[stack.length - 1].indent) stack.pop();

      const header = /^\s*(?:async\s+)?(for|while)\s+(.+):\s*$/.exec(code);
      if (header) {
        const range = /\brange\(\s*(\d+)\s*\)/.exec(header[2]);
        const loop = {
          line,
          bounded: range !== null && Number(range[1]) <= SMALL_BOUND,
          retry: isRetryLoop(header[2]),
          reported: false,
          indent: line.indent,
        };
        this.enterLoop(file, stack, loop, findings);
        stack.push(loop);
        continue;
      }

      const loop = stack[stack.length - 1];
      if (loop) this.checkLoopBody(file, line, code, loop, findings);
    }
  }

  private checkRepeatedCalls(file: SourceFile, hunk: SourceHunk, findings: AgentFinding[]): void {
    const io = file.language === "js" ? JS_IO : PY_IO;
    const seen = new Map<string, SourceLine>();

    for (const line of hunk) {
      const { code } = line;
      // Calls in different branches or blocks are not necessarily repeated.
      if (/[{}]|\b(?:if|else|elif|switch|case|try|catch|except|return|function|def)\b|=>/.test(code)) {
        seen.clear();
        continue;
      }
      const match = io.exec(code);
      if (!match) {
        for (const key of seen.keys()) {
          const assigned = /^\s*(?:(?:const|let|var)\s+)?([A-Za-z_$][\w$]*)\s*=(?!=)/.exec(code);
          if (assigned && new RegExp(`\\b${assigned[1].replace(/\$/g, "\\$")}\\b`).test(key)) seen.delete(key);
        }
        continue;
      }
      const open = match.index + match[0].length - 1;
      const close = code[open] === "(" ? findClosingParen(code, open) : -1;
      if (close === -1) continue;
      const call = line.uncommented.slice(match.index, close + 1).replace(/\s+/g, "");
      if (/create|insert|update|upsert|delete|post|put|patch|save/i.test(match[0])) continue;

      const previous = seen.get(call);
      if (previous && line.added) {
        findings.push(
          createFinding(file.filename, line, {
            severity: "LOW",
            category: FINDING_CATEGORY.io,
            title: "Repeated identical database or API call",
            description: `\`${snippet(call)}\` was already called with the same arguments on line ${previous.lineNumber}.`,
            suggestion: "Store the first result and reuse it.",
          }),
        );
      }
      seen.set(call, line);
    }
  }
}
