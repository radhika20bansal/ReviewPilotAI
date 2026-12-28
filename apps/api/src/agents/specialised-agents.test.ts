import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgentFinding, AgentInput } from "@reviewpilot/shared";
import type { Agent } from "./agent.js";
import { agentResultSchema } from "./agent.schema.js";
import { BugDetectionAgent } from "./bug-detection.agent.js";
import { CodeQualityAgent } from "./code-quality.agent.js";
import { detectLanguage, parsePatch } from "./diff.js";
import { PerformanceAgent } from "./performance.agent.js";
import { SecurityAgent } from "./security.agent.js";

const baseInput: AgentInput = {
  repository: { fullName: "acme/widgets", owner: "acme", name: "widgets", defaultBranch: "main", language: "TypeScript" },
  pullRequest: {
    number: 7,
    title: "Update widgets",
    body: null,
    baseRef: "main",
    headRef: "feature",
    baseSha: "a".repeat(40),
    headSha: "b".repeat(40),
  },
  files: [],
};

const withPatch = (patch: string | null, filename = "src/app.ts", status: "modified" | "removed" = "modified"): AgentInput => ({
  ...baseInput,
  files: [{ filename, previousFilename: null, status, additions: 1, deletions: 0, patch }],
});

const addedPatch = (lines: string[], start = 1): string =>
  [`@@ -${start},0 +${start},${lines.length} @@`, ...lines.map((line) => `+${line}`)].join("\n");

const review = async (agent: Agent, input: AgentInput): Promise<AgentFinding[]> => {
  const result = await agent.run(input);
  assert.equal(agentResultSchema.safeParse(result).success, true);
  assert.equal(result.agentName, agent.name);
  for (const finding of result.findings) {
    const file = input.files.find((candidate) => candidate.filename === finding.filePath);
    assert.ok(file?.patch, "finding references a changed file");
    const added = new Set(parsePatch(file.patch).flat().filter((l) => l.added).map((l) => l.lineNumber));
    assert.ok(added.has(finding.startLine ?? -1), `startLine ${finding.startLine} is an added line`);
    assert.ok(added.has(finding.endLine ?? -1), `endLine ${finding.endLine} is an added line`);
    for (let line = finding.startLine!; line < finding.endLine!; line++) {
      assert.ok(added.has(line), `line ${line} in "${finding.title}" is an added line`);
    }
  }
  return result.findings;
};

const scan = (agent: Agent, lines: string | string[], filename?: string) =>
  review(agent, withPatch(addedPatch(Array.isArray(lines) ? lines : [lines]), filename));

const titles = (findings: AgentFinding[]) => findings.map((f) => f.title);

const bug = new BugDetectionAgent();
const security = new SecurityAgent();
const performance = new PerformanceAgent();
const quality = new CodeQualityAgent();

describe("parsePatch", () => {
  it("numbers new-file lines across hunks and skips deletions", () => {
    const hunks = parsePatch(
      ["@@ -1,2 +1,2 @@", " a", "-b", "+c", "\\ No newline at end of file", "@@ -20 +30,2 @@", " d", "+e", ""].join("\r\n"),
    );
    assert.deepEqual(
      hunks.flat().map((l) => [l.lineNumber, l.text, l.added]),
      [
        [1, "a", false],
        [2, "c", true],
        [30, "d", false],
        [31, "e", true],
      ],
    );
  });
});

describe("all specialised agents", () => {
  const suspicious = [
    "const apiKey = \"Zx81kLm29QpR\";",
    "if (value === NaN) {}",
    "for (const a of items) {",
    "  for (const b of others) {",
    "    await fetch(b.url);",
    "  }",
    "}",
    "// TODO: clean up",
    "console.log(a);",
  ];

  for (const agent of [bug, security, performance, quality]) {
    it(`${agent.name} ignores unchanged and deleted lines`, async () => {
      const context = [`@@ -1,${suspicious.length} +1,${suspicious.length + 1} @@`, ...suspicious.map((l) => ` ${l}`), "+const ok = 1;"];
      const deleted = [`@@ -1,${suspicious.length} +1,1 @@`, ...suspicious.map((l) => `-${l}`), "+const ok = 1;"];
      assert.deepEqual(await review(agent, withPatch(context.join("\n"))), []);
      assert.deepEqual(await review(agent, withPatch(deleted.join("\n"))), []);
    });

    it(`${agent.name} handles missing patches and non-code files`, async () => {
      assert.deepEqual(await review(agent, withPatch(null)), []);
      assert.deepEqual(await scan(agent, suspicious, "README.md"), []);
      assert.deepEqual(await scan(agent, suspicious, "dist/app.js"), []);
      assert.deepEqual(await review(agent, withPatch(addedPatch(suspicious), "src/app.ts", "removed")), []);
    });

    it(`${agent.name} reports accurate file paths and line numbers`, async () => {
      const patch = ["@@ -40,2 +50,12 @@", " const before = 0;", "-const old = 0;", ...suspicious.map((l) => `+${l}`), " const after = 0;"].join("\n");
      const findings = await review(agent, withPatch(patch, "lib/feature.ts"));
      assert.ok(findings.length > 0);
      for (const finding of findings) {
        assert.equal(finding.filePath, "lib/feature.ts");
        assert.ok(finding.startLine! >= 51 && finding.startLine! <= 50 + suspicious.length);
      }
    });
  }
});

describe("BugDetectionAgent", () => {
  it("flags immediate dereference of a nullable result", async () => {
    const [finding] = await scan(bug, "const name = users.find((u) => u.id === id).name;");
    assert.equal(finding.category, "null-safety");
    assert.equal(finding.severity, "MEDIUM");
    assert.match(finding.title, /Potential/);
  });

  it("flags an unchecked nullable variable assigned in context", async () => {
    const patch = ["@@ -10,1 +10,2 @@", " const user = users.find((u) => u.id === id);", "+return user.name;"].join("\n");
    const findings = await review(bug, withPatch(patch));
    assert.deepEqual(findings.map((f) => [f.title, f.startLine]), [["Potential use of an unchecked nullable value", 11]]);
  });

  it("flags inconsistent optional chaining and env access", async () => {
    assert.deepEqual(titles(await scan(bug, "const n = user?.name ?? user.email;")), ["Inconsistent optional chaining"]);
    assert.deepEqual(titles(await scan(bug, "const hosts = process.env.HOSTS.split(',');")), [
      "Potential access on an unset environment variable",
    ]);
  });

  it("flags suspicious error handling", async () => {
    const findings = await scan(bug, ["try {", "  run();", "} catch (error) {", "}"]);
    assert.deepEqual(findings.map((f) => [f.title, f.startLine, f.endLine]), [["Empty catch block", 3, 4]]);
    assert.deepEqual(titles(await scan(bug, "save().catch(() => {});")), ["Promise rejection silently ignored"]);
    assert.deepEqual(titles(await scan(bug, 'throw "failed";')), ["String thrown instead of an Error"]);
  });

  it("flags obvious correctness bugs", async () => {
    const cases: [string, string][] = [
      ["if (count === NaN) return;", "Comparison with NaN"],
      ["if (left === left) return;", "Value compared with itself"],
      ["total = total;", "Variable assigned to itself"],
      ["if (ready = true) start();", "Assignment inside a condition"],
      ['if (typeof value === "strng") return;', "Invalid typeof comparison"],
      ["if (items.length < 0) return;", "Impossible length check"],
      ["items.forEach(async (item) => save(item));", "Async callback passed to forEach"],
    ];
    for (const [code, title] of cases) assert.deepEqual(titles(await scan(bug, code)), [title], code);
  });

  it("supports Python", async () => {
    const findings = await scan(bug, ["try:", "    run()", "except Exception:", "    pass"], "app/main.py");
    assert.deepEqual(titles(findings), ["Exception silently ignored"]);
  });

  it("does not flag safe code", async () => {
    const safe = [
      "const name = users.find((u) => u.id === id)?.name;",
      "const forced = users.find((u) => u.id === id)!.name;",
      "const user = users.find((u) => u.id === id);",
      "if (!user) return;",
      "return user.name;",
      "try { run(); } catch (error) { logger.error(error); }",
      "save().catch((error) => report(error));",
      "if (Number.isNaN(count)) return;",
      'if (typeof value === "string") return;',
      "if (ready === true) start();",
      "if ((match = pattern.exec(text))) use(match);",
    ];
    assert.deepEqual(await scan(bug, safe), []);
  });

  it("avoids false positives", async () => {
    const cases: (string | string[])[] = [
      "// if (x === NaN) return;",
      'const text = "if (x === NaN) throw";',
      "const pattern = /x === NaN/;",
      "try { run(); } catch { /* best effort */ }",
      ["try {", "  run();", "} catch {", "  // Cache misses are expected.", "}"],
      "if (offset + left === left) return;",
      "const rows = await userRepository.find({ where }).length;",
      "const user = await prisma.user.findUnique({ where: { id } });",
      ["const user = users.find(byId);", "if (user && user.name) return;"],
      "const n = user?.name ?? other.email;",
    ];
    for (const code of cases) assert.deepEqual(await scan(bug, code), [], String(code));
  });

  it("ignores intentional assignments inside conditions", async () => {
    const intentional = [
      ["while (match = regex.exec(text)) {", "  use(match);", "}"],
      ["while (node = node.next) {", "  visit();", "}"],
      ["if (current = candidate) {", "  render(current);", "}"],
      ["// eslint-disable-next-line no-cond-assign", "if (flag = true) run();"],
    ];
    for (const code of intentional) assert.deepEqual(await scan(bug, code), [], code.join(" "));

    const accidental = await scan(bug, ["if (a = b) {", "  run();", "}", "log(a);"]);
    assert.deepEqual(titles(accidental), ["Assignment inside a condition"]);
  });

  it("respects the eight-line null-check window", async () => {
    const declaration = "const user = users.find((u) => u.id === id);";
    const filler = (count: number) => Array.from({ length: count }, (_, i) => `step(${i});`);

    const edge = await scan(bug, [declaration, ...filler(7), "return user.name;"]);
    assert.deepEqual(edge.map((f) => [f.title, f.startLine]), [["Potential use of an unchecked nullable value", 9]]);
    assert.deepEqual(await scan(bug, [declaration, ...filler(8), "return user.name;"]), []);
    assert.deepEqual(await scan(bug, [declaration, "if (!user) return;", ...filler(10), "return user.name;"]), []);
    assert.deepEqual(
      await scan(bug, ["if (!process.env.HOSTS) throw new Error('missing');", ...filler(12), "process.env.HOSTS.split(',');"]),
      [],
    );
  });

  it("detects multiline empty catch blocks within each hunk on added lines only", async () => {
    const patch = [
      "@@ -5,2 +5,4 @@",
      " try { run();",
      "+} catch (error) {",
      " ",
      "+}",
      "@@ -20,1 +22,2 @@",
      " try { a();",
      "+} catch {",
      "@@ -40,0 +43,1 @@",
      "+}",
      "@@ -50,2 +54,3 @@",
      " try { b();",
      "+} catch (e) {",
      "-  report(e);",
      "+}",
    ].join("\n");
    const findings = await review(bug, withPatch(patch));
    assert.deepEqual(
      findings.map((f) => [f.title, f.startLine, f.endLine]),
      [
        ["Empty catch block", 6, 6],
        ["Empty catch block", 55, 56],
      ],
    );
  });
});

describe("SecurityAgent", () => {
  it("flags known credential formats without echoing them", async () => {
    const key = "AKIA" + "Q3ZT7LMN2BVC9XKD";
    const [finding] = await scan(security, `const accessKeyId = "${key}";`);
    assert.equal(finding.severity, "CRITICAL");
    assert.equal(finding.category, "secrets");
    assert.ok(!JSON.stringify(finding).includes(key));
  });

  it("flags generic hardcoded secrets in code and config", async () => {
    assert.deepEqual(titles(await scan(security, 'const dbPassword = "h7Gq29LmXz";')), ["Possible hardcoded secret"]);
    assert.deepEqual(titles(await scan(security, "API_KEY=q8Zr2LmN7vTx", ".env")), ["Possible hardcoded secret"]);
  });

  it("flags potential SQL injection", async () => {
    const [dynamic] = await scan(security, "db.query(`SELECT * FROM users WHERE id = ${id}`);");
    assert.equal(dynamic.category, "injection");
    assert.equal(dynamic.severity, "MEDIUM");

    const [tainted] = await scan(security, ["const id = req.params.id;", 'db.query("SELECT * FROM users WHERE id = " + id);']);
    assert.equal(tainted.severity, "HIGH");
    assert.equal(tainted.startLine, 2);

    const [python] = await scan(security, 'cursor.execute(f"DELETE FROM users WHERE id = {user_id}")', "app/db.py");
    assert.equal(python.category, "injection");
  });

  it("flags unsafe input handling", async () => {
    const [shell] = await scan(security, "execSync(`convert ${req.query.file}`);");
    assert.equal(shell.severity, "HIGH");
    assert.deepEqual(titles(await scan(security, "eval(expression);")), ["Dynamic value passed to eval"]);
    assert.deepEqual(titles(await scan(security, "el.innerHTML = req.body.html;")), ["Request input passed to innerHTML"]);
    assert.deepEqual(titles(await scan(security, "res.redirect(req.query.next);")), ["Request input passed to a redirect"]);
    assert.deepEqual(titles(await scan(security, "data = yaml.load(stream)", "app/config.py")), ["Unsafe YAML loading"]);
  });

  it("does not flag safe code", async () => {
    const safe = [
      "const password = process.env.DB_PASSWORD;",
      'db.query("SELECT * FROM users WHERE id = $1", [id]);',
      'el.innerHTML = "<b>Done</b>";',
      'execSync("git status");',
      'res.redirect("/login");',
    ];
    assert.deepEqual(await scan(security, safe), []);
    assert.deepEqual(await scan(security, 'cursor.execute("SELECT * FROM users WHERE id = %s", (user_id,))', "app/db.py"), []);
  });

  it("avoids false positives", async () => {
    const cases = [
      'const password = "changeme123";',
      'const apiKey = "your_api_key_1";',
      'const token = "access_token";',
      'const secret = "JWT_SECRET";',
      'const pageToken = "a8f3k29dlq";',
      'const passwordLabel = "Password1";',
      '// const password = "h7Gq29LmXz";',
      "const rows = await prisma.$queryRaw`SELECT * FROM users WHERE id = ${id}`;",
      "db.query(`SELECT * FROM ${TABLE_NAME}`);",
      "const hint = `Select a file from ${folder}`;",
      "el.innerHTML = template;",
      "el.innerHTML = sanitize(req.body.html);",
      "const m = regex.exec(input + suffix);",
      ["const id = Number(req.params.id);", "readFile(id);"],
    ];
    for (const code of cases) assert.deepEqual(await scan(security, code), [], String(code));
    assert.deepEqual(await scan(security, 'const password = "h7Gq29LmXz";', "src/auth.test.ts"), []);
    assert.deepEqual(await scan(security, "API_KEY=q8Zr2LmN7vTx", ".env.example"), []);
  });

  it("runs the JavaScript checks on JS, JSX, TS and TSX files", async () => {
    for (const ext of ["js", "jsx", "ts", "tsx", "mjs", "cjs", "mts", "cts"]) {
      const filename = `src/view.${ext}`;
      assert.equal(detectLanguage(filename), "js", filename);
      const findings = await scan(security, "const agent = { rejectUnauthorized: false };", filename);
      assert.deepEqual(titles(findings), ["TLS certificate verification disabled"], filename);
    }
  });

  it("flags known secret formats and ignores placeholders", async () => {
    const secrets: [string, string][] = [
      ["ghp_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8", "Hardcoded GitHub token"],
      ["xoxb-" + "1234567890-abcdef", "Hardcoded Slack token"],
      ["sk_live_" + "a1B2c3D4e5F6g7H8", "Hardcoded Stripe live key"],
      ["AIza" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R", "Hardcoded Google API key"],
      ["-----BEGIN " + "RSA PRIVATE KEY-----", "Hardcoded private key"],
    ];
    for (const [value, title] of secrets) {
      assert.deepEqual(titles(await scan(security, `const value = "${value}";`)), [title], title);
    }

    const placeholders = [
      `const accessKeyId = "${"AKIA" + "IOSFODNN7EXAMPLE"}";`,
      'const password = "placeholder1";',
      'const clientSecret = "<client-secret-1>";',
      "const apiKey = `${process.env.API_KEY}`;",
      'const token = "dummy-token-123";',
    ];
    for (const code of placeholders) assert.deepEqual(await scan(security, code), [], code);
  });

  it("separates parameterised SQL from unsafe interpolation", async () => {
    const safe = [
      'db.query("SELECT * FROM users WHERE id = $1", [req.params.id]);',
      'db.execute("UPDATE users SET name = ? WHERE id = ?", [name, id]);',
      "await prisma.$executeRaw`DELETE FROM users WHERE id = ${req.params.id}`;",
      "await prisma.$queryRaw<User[]>`SELECT * FROM users WHERE id = ${id}`;",
      "const q = Prisma.sql`SELECT * FROM users WHERE id = ${id}`;",
    ];
    for (const code of safe) assert.deepEqual(await scan(security, code), [], code);

    const unsafe = [
      "db.query(`SELECT * FROM users WHERE id = ${id}`);",
      "const q = sql`SELECT * FROM users WHERE id = ${id}`;",
      "const q = query`SELECT * FROM users WHERE id = ${id}`;",
      "await prisma.$queryRawUnsafe(`select * from users where id = ${id}`);",
      "await prisma.$queryRaw`SELECT * FROM users WHERE ${Prisma.raw(filter)}`;",
    ];
    for (const code of unsafe) assert.deepEqual(titles(await scan(security, code)), ["Potential SQL injection"], code);

    const python = 'cursor.execute("SELECT * FROM users WHERE id = {}".format(user_id))';
    assert.deepEqual(titles(await scan(security, python, "app/db.py")), ["Potential SQL injection"]);
  });

  it("follows request input through one assignment only", async () => {
    const [direct] = await scan(security, ["const { id } = req.params;", "db.query(`SELECT * FROM users WHERE id = ${id}`);"]);
    assert.equal(direct.severity, "HIGH");

    // Limitation: multi-step propagation is not tracked, so this stays a lower-severity potential issue.
    const [chained] = await scan(security, [
      "const input = req.params.id;",
      "const id = input;",
      "db.query(`SELECT * FROM users WHERE id = ${id}`);",
    ]);
    assert.equal(chained.severity, "MEDIUM");
    assert.equal(chained.title, "Potential SQL injection");
  });

  it("flags command injection", async () => {
    const [js] = await scan(security, 'execSync("ping " + req.query.host);');
    assert.deepEqual([js.title, js.severity], ["Request input passed to a shell command", "HIGH"]);
    assert.deepEqual(titles(await scan(security, "execSync(req.body.command);")), ["Request input passed to a shell command"]);
    assert.deepEqual(titles(await scan(security, 'os.system("ping " + host)', "app/net.py")), [
      "Dynamic value passed to a shell command",
    ]);
    assert.deepEqual(await scan(security, 'subprocess.run(["ping", host])', "app/net.py"), []);
  });

  it("flags unsafe HTML sinks but not textContent", async () => {
    assert.deepEqual(titles(await scan(security, ["const html = req.body.html;", "el.innerHTML = html;"])), [
      "Request input passed to innerHTML",
    ]);
    const [jsx] = await scan(security, "<div dangerouslySetInnerHTML={{ __html: content }} />", "src/View.tsx");
    assert.deepEqual([jsx.title, jsx.severity], ["Dynamic value passed to dangerouslySetInnerHTML", "LOW"]);
    assert.deepEqual(await scan(security, "el.textContent = req.body.text;"), []);
    assert.deepEqual(await scan(security, "if (el.innerHTML === req.body.html) return;"), []);
  });

  it("flags disabled TLS verification and unsafe deserialization", async () => {
    assert.deepEqual(titles(await scan(security, "requests.get(url, verify=False)", "app/http.py")), [
      "TLS certificate verification disabled",
    ]);
    assert.deepEqual(titles(await scan(security, "data = pickle.loads(request.body)", "app/views.py")), [
      "Request input passed to pickle",
    ]);
    assert.deepEqual(titles(await scan(security, "const obj = serialize.unserialize(req.body.data);")), [
      "Request input passed to unserialize",
    ]);
    assert.deepEqual(await scan(security, "data = yaml.load(stream, Loader=yaml.SafeLoader)", "app/config.py"), []);
    assert.deepEqual(await scan(security, "const obj = JSON.parse(req.body.data);"), []);
  });

  it("reports only added lines in source and config files", async () => {
    const patch = [
      "@@ -10,3 +10,4 @@",
      " const options = { rejectUnauthorized: false };",
      "-eval(req.body.code);",
      " const id = req.params.id;",
      "+db.query(`SELECT * FROM users WHERE id = ${id}`);",
    ].join("\n");
    const findings = await review(security, withPatch(patch));
    assert.deepEqual(findings.map((f) => [f.title, f.startLine, f.endLine]), [["SQL query built from request input", 12, 12]]);

    const config = ["@@ -3,2 +3,2 @@", " API_KEY=q8Zr2LmN7vTx", "-DB_PASSWORD=h7Gq29LmXz", "+PORT=3000"].join("\n");
    assert.deepEqual(await review(security, withPatch(config, ".env")), []);
  });
});

describe("PerformanceAgent", () => {
  it("flags nested loops", async () => {
    const findings = await scan(performance, ["for (const a of left) {", "  for (const b of right) {", "    compare(a, b);", "  }", "}"]);
    assert.deepEqual(findings.map((f) => [f.title, f.startLine, f.category]), [["Nested loop", 2, "complexity"]]);
    assert.deepEqual(titles(await scan(performance, "const r = rows.map((row) => cols.map((c) => row[c]));")), ["Nested loop"]);
  });

  it("anchors on the added outer loop when the inner loop is unchanged", async () => {
    const patch = ["@@ -5,3 +5,4 @@", "+for (const a of left) {", " for (const b of right) {", "   use(b);", " }", "+}"].join("\n");
    const findings = await review(performance, withPatch(patch));
    assert.deepEqual(findings.map((f) => f.startLine), [5]);
  });

  it("flags database and API calls inside loops", async () => {
    const findings = await scan(performance, ["for (const id of ids) {", "  await prisma.user.findUnique({ where: { id } });", "}"]);
    assert.deepEqual(findings.map((f) => [f.title, f.startLine]), [["Database or API call inside a loop", 2]]);
    assert.deepEqual(titles(await scan(performance, "await Promise.all(urls.map((url) => fetch(url)));")), [
      "Database or API call inside a loop",
    ]);
    assert.deepEqual(titles(await scan(performance, ["for uid in ids:", "    User.objects.get(id=uid)"], "app/views.py")), [
      "Database or API call inside a loop",
    ]);
  });

  it("flags repeated calls and linear searches", async () => {
    const repeated = await scan(performance, ["const a = await db.query(sql, [id]);", "const b = await db.query(sql, [id]);"]);
    assert.deepEqual(repeated.map((f) => [f.title, f.startLine]), [["Repeated identical database or API call", 2]]);
    const search = await scan(performance, ["for (const item of items) {", "  if (allowedIds.includes(item.id)) keep(item);", "}"]);
    assert.deepEqual(titles(search), ["Linear search inside a loop"]);
  });

  it("does not flag efficient code", async () => {
    const code = [
      "const users = await prisma.user.findMany({ where: { id: { in: ids } } });",
      "for (const user of users) {",
      "  render(user);",
      "}",
      "for (const other of others) {",
      "  render(other);",
      "}",
      "const names = users.filter((u) => u.active).map((u) => u.name);",
    ];
    assert.deepEqual(await scan(performance, code), []);
  });

  it("avoids false positives", async () => {
    const cases = [
      ["for (const row of rows) {", "  for (let i = 0; i < 3; i++) {", "    tick(i);", "  }", "}"],
      ["for (let attempt = 0; attempt < max; attempt++) {", "  await fetch(url);", "}"],
      ["for (const user of await prisma.user.findMany()) {", "  render(user);", "}"],
      ["// for (const a of b) { for (const c of d) { fetch(x) } }"],
      ["for (const line of lines) {", '  if (text.includes("x")) keep(line);', "}"],
      ["if (a) {", "  await fetch(url);", "} else {", "  await fetch(url);", "}"],
      ["for (const item of items) {", "  cache.get(item);", "}"],
    ];
    for (const code of cases) assert.deepEqual(await scan(performance, code), [], code.join(" "));
  });
});

describe("CodeQualityAgent", () => {
  it("distinguishes TODO and FIXME markers", async () => {
    const findings = await scan(quality, ["// TODO: add eviction", "const x = 1; // FIXME handle misses"]);
    assert.deepEqual(
      findings.map((f) => [f.title, f.severity, f.startLine]),
      [
        ["Unresolved TODO introduced", "INFO", 1],
        ["Unresolved FIXME introduced", "LOW", 2],
      ],
    );
    assert.ok(findings.every((f) => f.category === "maintainability"));
  });

  it("flags maintainability issues", async () => {
    const cases: [string, string][] = [
      ["console.log(user);", "Debug logging left in code"],
      ["debugger;", "debugger statement left in code"],
      ["const data: any = load();", "Explicit any type"],
      ["var count = 0;", "var declaration"],
      ["// @ts-ignore", "@ts-ignore suppresses type errors"],
      ["function build(a, b, c, d, e, f) {", "Too many function parameters"],
    ];
    for (const [code, title] of cases) assert.deepEqual(titles(await scan(quality, code)), [title], code);
  });

  it("flags deeply nested control flow", async () => {
    const findings = await scan(quality, ["if (a) {", "if (b) {", "if (c) {", "if (d) {", "if (e) {", "}", "}", "}", "}", "}"]);
    assert.deepEqual(findings.map((f) => [f.title, f.startLine]), [["Deeply nested control flow", 5]]);
  });

  it("does not flag clean code", async () => {
    assert.deepEqual(await scan(quality, ["const count = 0;", "logger.info('ready');", "function build(a: string, b: Map<string, number>) {", "}"]), []);
  });

  it("avoids false positives", async () => {
    const cases = [
      'const label = "TODO";',
      "const TODO = 1;",
      "// TODO(#123): tracked elsewhere",
      "// FIXME ABC-42 follow up",
      'const snippetText = "console.log(x)";',
      "// console.log(x);",
      'const choice = flag ? "x" : anything;',
      "const url = 'https://example.com/TODO';",
    ];
    for (const code of cases) assert.deepEqual(await scan(quality, code), [], code);
    assert.deepEqual(await scan(quality, "console.log('seeding');", "scripts/seed.ts"), []);
    assert.deepEqual(await scan(quality, "const data: any = {};", "src/app.test.ts"), []);
  });
});
