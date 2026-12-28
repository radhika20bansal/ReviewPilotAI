import type { AgentFinding, AgentInput, AgentResult, FindingSeverity } from "@reviewpilot/shared";
import { buildAgentResult, type Agent } from "./agent.js";
import {
  createFinding,
  detectLanguage,
  escapeRegExp,
  FINDING_CATEGORY,
  findClosingParen,
  getSourceFiles,
  isIgnoredPath,
  isTestPath,
  parsePatch,
  snippet,
  type FindingDetails,
  type SourceFile,
  type SourceHunk,
  type SourceLine,
} from "./diff.js";

const KNOWN_SECRETS: { label: string; pattern: RegExp }[] = [
  { label: "AWS access key", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { label: "GitHub token", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/ },
  { label: "Slack token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { label: "Stripe live key", pattern: /\b[sr]k_live_[A-Za-z0-9]{16,}\b/ },
  { label: "Google API key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { label: "private key", pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/ },
];

const SECRET_NAME = /(?:password|passwd|pwd|secret|api_?key|apikey|access_?key|auth_?token|access_?token|private_?key|client_?secret|token)$/i;
const NON_SECRET_NAME = /^(?:csrf|xsrf|next|page|cursor|cancel|cancellation|placeholder|label|field|input|form|public|publishable|type|name|env|sync|continuation|idempotency)_?(?:token|key|password|secret|api_?key)$/i;
const PLACEHOLDER =
  /example|sample|dummy|placeholder|change_?me|replace|redacted|your[_-]|xxxx|\*\*\*|<[^>]*>|\$\{|\{\{|%s|process\.env|os\.environ|fake|mock|test|todo|secret_here|insert|default|none|null|undefined/i;

const CONFIG_FILE = /(?:^|\/)\.env(?:\.[\w-]+)?$|\.(?:ya?ml|json|toml|ini|properties|conf|cfg)$/i;
const IGNORED_CONFIG = /(?:^|\/)(?:package-lock\.json|package\.json|tsconfig[\w.-]*\.json|composer\.lock)$|\.env\.(?:example|sample|template)$|\.(?:example|sample|template)\./i;

const REQUEST_INPUT = /\b(?:req|request|ctx\.request|ctx)\.(?:query|body|params|headers|cookies|args|form|json|GET|POST|values)\b/;
const SQL_STATEMENT =
  /\b(?:SELECT\s+[\w\s,*."`()]+\s+FROM\s+\w|INSERT\s+INTO\s+\w|UPDATE\s+\w+\s+SET\s+\w|DELETE\s+FROM\s+\w|WHERE\s+[\w.]+\s*(?:=|LIKE|IN)\s*)/i;
// Only Prisma's parameterised tags are trusted; other template tags may concatenate strings.
const SAFE_SQL_TAG = /(?:(?<![\w$])\$(?:queryRaw|executeRaw)(?:\s*<[^`=;]*>)?|(?<![\w$])Prisma\.sql)\s*$/;

const looksLikeSecret = (value: string): boolean => {
  if (value.length < 8 || value.length > 200 || /\s/.test(value)) return false;
  if (PLACEHOLDER.test(value)) return false;
  if (/^[A-Z0-9_]+$/.test(value)) return false; // env var or constant name
  if (/^(?:https?:\/\/|\/|\.\/|\.\.\/)/.test(value)) return false;
  if (/^[a-z]+(?:[._:/-][a-z]+)+$/.test(value)) return false; // identifier-like key
  if (/^(.)\1+$/.test(value)) return false;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(value)).length;
  return classes >= 2 && /\d/.test(value);
};

const isSecretName = (name: string): boolean => SECRET_NAME.test(name) && !NON_SECRET_NAME.test(name);

const isConstantExpression = (expression: string): boolean => {
  const value = expression.trim();
  return (
    value === "" ||
    /^\d+(?:\.\d+)?$/.test(value) ||
    /^(?:[A-Z][A-Z0-9_]*\.)*[A-Z][A-Z0-9_]+$/.test(value) ||
    /^(?:Number|parseInt|parseFloat|int|float)\s*\(/.test(value) ||
    /^(?:["'])[^"']*(?:["'])$/.test(value)
  );
};

type StringLiteral = { start: number; end: number; quote: string; body: string };

const stringLiterals = (line: SourceLine): StringLiteral[] => {
  const literals: StringLiteral[] = [];
  const { code } = line;
  for (let i = 0; i < code.length; i++) {
    const quote = code[i];
    if (quote !== '"' && quote !== "'" && quote !== "`") continue;
    if (code.startsWith(quote.repeat(3), i)) {
      const end = code.indexOf(quote.repeat(3), i + 3);
      if (end === -1) break;
      literals.push({ start: i, end: end + 2, quote, body: line.text.slice(i + 3, end) });
      i = end + 2;
      continue;
    }
    const end = code.indexOf(quote, i + 1);
    if (end === -1) break;
    literals.push({ start: i, end, quote, body: line.text.slice(i + 1, end) });
    i = end;
  }
  return literals;
};

export class SecurityAgent implements Agent {
  readonly name = "security" as const;

  async run(input: AgentInput): Promise<AgentResult> {
    const startedAt = new Date();
    const findings: AgentFinding[] = [];

    for (const file of getSourceFiles(input)) {
      for (const hunk of file.hunks) {
        hunk.forEach((line, index) => {
          if (!line.added) return;
          this.checkSecret(file.filename, file.isTest, line, findings, false);
          if (file.isTest || line.code.trim() === "") return;
          this.checkSql(file, hunk, index, findings);
          this.checkInputHandling(file, hunk, index, findings);
        });
      }
    }

    for (const file of input.files) {
      if (file.patch === null || file.status === "removed" || detectLanguage(file.filename)) continue;
      if (!CONFIG_FILE.test(file.filename) || IGNORED_CONFIG.test(file.filename) || isIgnoredPath(file.filename)) continue;
      const isTest = isTestPath(file.filename);
      for (const hunk of parsePatch(file.patch)) {
        for (const line of hunk) {
          if (!line.added) continue;
          const source = { ...line, code: line.text, uncommented: line.text, comment: "", indent: 0 };
          this.checkSecret(file.filename, isTest, source, findings, true);
        }
      }
    }

    return buildAgentResult(this.name, findings, startedAt);
  }

  private checkSecret(
    filename: string,
    isTest: boolean,
    line: SourceLine,
    findings: AgentFinding[],
    isConfig: boolean,
  ): void {
    const content = isConfig ? line.text : line.uncommented;
    if (isConfig && /^\s*(?:#|\/\/|;)/.test(content)) return;

    for (const secret of KNOWN_SECRETS) {
      const match = secret.pattern.exec(content);
      if (!match || /EXAMPLE|x{6,}|0{8,}/i.test(match[0])) continue;
      findings.push(
        createFinding(filename, line, {
          severity: isTest ? "MEDIUM" : "CRITICAL",
          category: FINDING_CATEGORY.secrets,
          title: `Hardcoded ${secret.label}`,
          description: `This line appears to contain a hardcoded ${secret.label}.`,
          suggestion: "Remove the credential, rotate it, and load it from an environment variable or secret manager.",
        }),
      );
      return;
    }

    if (isTest) return;

    const quoted = /["']?([A-Za-z_][\w-]*)["']?\s*(?::\s*string\s*)?(?:=|:)\s*(["'`])([^"'`]+)\2/.exec(content);
    const bare = isConfig ? /^\s*(?:export\s+)?([A-Za-z_][\w-]*)\s*[=:]\s*([^\s"'#]+)\s*(?:#.*)?$/.exec(content) : null;
    const name = quoted?.[1] ?? bare?.[1];
    const value = quoted?.[3] ?? bare?.[2];
    if (!name || !value || !isSecretName(name) || !looksLikeSecret(value)) return;
    // Ignore matches that sit inside another string literal.
    if (!isConfig && quoted && !line.code.slice(quoted.index, quoted.index + quoted[0].length).includes(quoted[2])) {
      return;
    }
    if (value.toLowerCase().includes(name.toLowerCase())) return;

    findings.push(
      createFinding(filename, line, {
        severity: "HIGH",
        category: FINDING_CATEGORY.secrets,
        title: "Possible hardcoded secret",
        description: `\`${snippet(name)}\` is assigned a literal value that looks like a credential.`,
        suggestion: "Load credentials from environment variables or a secret manager instead of source code.",
      }),
    );
  }

  // One-hop taint tracking: request input used directly, or through a single variable assigned
  // within the previous 15 lines of the same hunk. Longer chains are not followed.
  private isTainted(hunk: SourceHunk, index: number, expression: string): boolean {
    if (REQUEST_INPUT.test(expression)) return true;
    const identifiers = expression.match(/(?<![\w$.])[A-Za-z_$][\w$]*/g) ?? [];
    for (let i = index - 1; i >= Math.max(0, index - 15); i--) {
      const previous = hunk[i].code;
      if (!REQUEST_INPUT.test(previous)) continue;
      const assignment = /^\s*(?:(?:const|let|var)\s+)?(\{[^}]*\}|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=(?!=)/.exec(previous);
      if (!assignment) continue;
      if (/sanitiz|escape|validat|parse|Number\(|parseInt|int\(/i.test(previous.slice(assignment[0].length))) continue;
      if (identifiers.some((id) => new RegExp(`(?<![\\w$])${escapeRegExp(id)}(?![\\w$])`).test(assignment[1]))) {
        return true;
      }
    }
    return false;
  }

  private checkSql(file: SourceFile, hunk: SourceHunk, index: number, findings: AgentFinding[]): void {
    const line = hunk[index];
    const { code, text } = line;

    for (const literal of stringLiterals(line)) {
      if (!SQL_STATEMENT.test(literal.body)) continue;
      // Require uppercase SQL keywords or an explicit query call to avoid prose matches.
      const uppercase = /\b(?:SELECT|INSERT|UPDATE|DELETE|WHERE)\b/.test(literal.body);
      if (!uppercase && !/(?:\b(?:query|execute|executemany|raw|prepare)|\$(?:query|execute)RawUnsafe)\s*\(/.test(code)) {
        continue;
      }

      const before = code.slice(0, literal.start);
      const after = code.slice(literal.end + 1);
      const dynamic: string[] = [];

      if (file.language === "js") {
        if (literal.quote === "`") {
          const trusted = SAFE_SQL_TAG.test(before);
          for (const match of literal.body.matchAll(/\$\{([^}]+)\}/g)) {
            if (!trusted) {
              dynamic.push(match[1]);
              continue;
            }
            // Prisma.raw() bypasses parameterisation even inside a trusted tag.
            const raw = /^\s*Prisma\.raw\s*\((.*)\)\s*$/.exec(match[1]);
            if (raw) dynamic.push(raw[1]);
          }
          if (trusted && dynamic.length === 0) continue;
        }
        const concatAfter = /^\s*\+\s*([^;,)+]+)/.exec(after);
        if (concatAfter) dynamic.push(concatAfter[1]);
        const concatBefore = /([\w$.\])]+)\s*\+\s*$/.exec(before);
        if (concatBefore) dynamic.push(concatBefore[1]);
      } else {
        if (/(?:^|[^\w])[rR]?[fF][rR]?$/.test(before)) {
          for (const match of literal.body.matchAll(/\{([^}]+)\}/g)) dynamic.push(match[1]);
        }
        const formatted = /^\s*(?:\.format\s*\(([^)]*)\)|%\s*\(?([^)]*)|\+\s*([^),]+))/.exec(after);
        if (formatted) {
          const start = literal.end + 1;
          const raw = text.slice(start, start + formatted[0].length);
          dynamic.push(raw.replace(/^\s*(?:\.format\s*\(|%\s*\(?|\+\s*)/, "").replace(/\)$/, ""));
        }
      }

      const risky = dynamic.filter((expression) => !isConstantExpression(expression));
      if (risky.length === 0) continue;

      const tainted = risky.some((expression) => this.isTainted(hunk, index, expression));
      findings.push(
        createFinding(file.filename, line, {
          severity: tainted ? "HIGH" : "MEDIUM",
          category: FINDING_CATEGORY.injection,
          title: tainted ? "SQL query built from request input" : "Potential SQL injection",
          description: tainted
            ? `Request input (\`${snippet(risky[0])}\`) is inserted directly into a SQL string.`
            : `\`${snippet(risky[0])}\` is inserted directly into a SQL string. This is unsafe if the value can come from users.`,
          suggestion: "Use parameterized queries or bound parameters instead of building SQL with string concatenation.",
        }),
      );
      return;
    }
  }

  private checkInputHandling(file: SourceFile, hunk: SourceHunk, index: number, findings: AgentFinding[]): void {
    const line = hunk[index];
    const { code } = line;
    const add = (details: Omit<FindingDetails, "category"> & { category?: FindingDetails["category"] }) =>
      findings.push(createFinding(file.filename, line, { category: FINDING_CATEGORY.inputHandling, ...details }));

    const argumentOf = (pattern: RegExp): string | null => {
      const match = pattern.exec(code);
      if (!match) return null;
      const open = match.index + match[0].length - 1;
      const close = findClosingParen(code, open);
      return close === -1 ? null : line.uncommented.slice(open + 1, close);
    };

    const dynamicParts = (argument: string): string[] => {
      const value = argument.trim();
      if (value === "" || isConstantExpression(value)) return [];
      if (/^`[^`]*`$/.test(value)) {
        return [...value.matchAll(/\$\{([^}]+)\}/g)].map((m) => m[1]).filter((part) => !isConstantExpression(part));
      }
      if (/^[fF](["']).*\1$/.test(value)) {
        return [...value.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]).filter((part) => !isConstantExpression(part));
      }
      return [value];
    };

    const report = (sink: string, parts: string[], suggestion: string, fallback: FindingSeverity | null) => {
      if (parts.length === 0) return;
      const tainted = parts.some((part) => this.isTainted(hunk, index, part));
      const severity = tainted ? "HIGH" : fallback;
      if (!severity) return;
      add({
        severity,
        title: tainted ? `Request input passed to ${sink}` : `Dynamic value passed to ${sink}`,
        description: tainted
          ? `\`${snippet(parts[0])}\` comes from the request and reaches ${sink} without visible validation.`
          : `${sink} receives a dynamic value (\`${snippet(parts[0])}\`). This may be unsafe if that value is user-controlled.`,
        suggestion,
      });
    };

    if (file.language === "js") {
      const evalArg = argumentOf(/(?<![\w$.])(?:eval|new\s+Function)\s*\(/);
      if (evalArg !== null) {
        report("eval", dynamicParts(evalArg), "Avoid evaluating dynamic code; use a safe parser or an allowlist.", "MEDIUM");
      }

      const execArg = argumentOf(/(?:(?<![\w$.])|\bchild_process\.|\bchildProcess\.)(?:exec|execSync)\s*\(/);
      const shellLike =
        execArg !== null &&
        (/execSync|child_process|childProcess/.test(code) ||
          /child_process|execa/.test(file.hunks.flat().map((l) => l.uncommented).join("\n")) ||
          /^\s*["'`][a-z][\w-]*\s/.test(execArg));
      const directInput = execArg !== null && /^(?:req|request)\.(?:query|body|params)\b[\w$.]*$/.test(execArg.trim());
      if (execArg !== null && shellLike && (directInput || /`[^`]*\$\{|["'`]\s*\+|\+\s*["'`]/.test(execArg))) {
        report(
          "a shell command",
          dynamicParts(execArg),
          "Use execFile or spawn with an argument array, and validate any inputs.",
          "MEDIUM",
        );
      }

      const html = /\.(?:innerHTML|outerHTML)\s*\+?=(?!=)\s*(.+?);?\s*$/.exec(code);
      if (html) {
        const value = line.uncommented.slice(html.index + html[0].indexOf(html[1])).replace(/;\s*$/, "");
        if (!/sanitiz|escape|purify/i.test(value)) {
          report("innerHTML", dynamicParts(value), "Use textContent or sanitize the HTML before inserting it.", null);
        }
      }

      const dangerous = /dangerouslySetInnerHTML\s*=\s*\{\s*\{\s*__html\s*:\s*([^}]+)\}/.exec(code);
      if (dangerous && !/sanitiz|escape|purify/i.test(dangerous[1])) {
        report("dangerouslySetInnerHTML", dynamicParts(dangerous[1]), "Sanitize the HTML before rendering it.", "LOW");
      }

      const redirect = argumentOf(/\b(?:res|response)\.redirect\s*\(/);
      if (redirect !== null) {
        report("a redirect", dynamicParts(redirect), "Allow only relative paths or an allowlist of redirect targets.", null);
      }

      const fileRead = argumentOf(/\b(?:fs(?:\.promises)?\.)?(?:readFile|readFileSync|createReadStream|sendFile)\s*\(/);
      if (fileRead !== null) {
        report("a file read", dynamicParts(fileRead), "Validate the path and keep it inside an allowed directory.", null);
      }

      const unserialize = argumentOf(/(?<![\w$])unserialize\s*\(/);
      if (unserialize !== null) {
        report("unserialize", dynamicParts(unserialize), "Use JSON.parse for untrusted data.", null);
      }

      if (/rejectUnauthorized\s*:\s*false\b/.test(code)) {
        add({
          severity: "MEDIUM",
          title: "TLS certificate verification disabled",
          description: "Setting rejectUnauthorized to false accepts any certificate.",
          suggestion: "Keep certificate verification enabled and configure a trusted CA if needed.",
        });
      }
      return;
    }

    const pyEval = argumentOf(/(?<![\w.])(?:eval|exec)\s*\(/);
    if (pyEval !== null) {
      report("eval", dynamicParts(pyEval), "Avoid evaluating dynamic code; use ast.literal_eval or a safe parser.", "MEDIUM");
    }

    const shell = argumentOf(/\bos\.(?:system|popen)\s*\(/);
    if (shell !== null && /\+|[fF]["']|\.format\(|%/.test(shell)) {
      report("a shell command", dynamicParts(shell), "Use subprocess.run with an argument list and shell=False.", "MEDIUM");
    }

    const subprocess = argumentOf(/\bsubprocess\.(?:run|call|Popen|check_output|check_call)\s*\(/);
    if (subprocess !== null && /shell\s*=\s*True/.test(subprocess)) {
      const command = subprocess.split(",")[0];
      report("a shell command", dynamicParts(command), "Pass an argument list and keep shell=False.", "LOW");
    }

    if (/\bpickle\.loads?\s*\(/.test(code)) {
      const arg = argumentOf(/\bpickle\.loads?\s*\(/) ?? "";
      report("pickle", dynamicParts(arg), "Use a safe serialization format such as JSON for untrusted data.", null);
    }

    if (/\byaml\.load\s*\(/.test(code) && !/Loader\s*=\s*(?:yaml\.)?C?SafeLoader/.test(code)) {
      add({
        severity: "MEDIUM",
        title: "Unsafe YAML loading",
        description: "yaml.load without SafeLoader can construct arbitrary Python objects.",
        suggestion: "Use yaml.safe_load instead.",
      });
    }

    if (/\brequests\.\w+\s*\(.*\bverify\s*=\s*False\b/.test(code)) {
      add({
        severity: "MEDIUM",
        title: "TLS certificate verification disabled",
        description: "verify=False accepts any certificate.",
        suggestion: "Keep certificate verification enabled.",
      });
    }
  }
}
