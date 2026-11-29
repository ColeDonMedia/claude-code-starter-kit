// Tests for builder-check.mjs: the one command the builder runs before it reports. It must run every check behind it, pass
// their lines through, end with one line that says what to do, and keep the builder's own instructions from naming each check.
// Run: node --test plugins/starter-kit/scripts/builder-check.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKS, commands } from "./builder-check.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "builder-check.mjs");
const temps = [];
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

function repo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "bcheck-")));
  temps.push(dir);
  const g = (...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: dir, encoding: "utf8" });
  const put = (rel, text) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  put("src/app.js", 'import { total } from "./money.js";\nexport const run = () => total([1, 2]);\n');
  put("src/money.js", "// Money sums.\nexport const total = (xs) => xs.reduce((a, b) => a + b, 0);\n");
  put("package.json", JSON.stringify({ name: "x", dependencies: {} }, null, 2));
  g("init", "-q", "-b", "main");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  const base = g("rev-parse", "HEAD").stdout.trim();
  const cli = (...extra) => spawnSync(process.execPath, [CLI, "--project", dir, "--base", base, ...extra], { encoding: "utf8" });
  return { dir, put, g, base, cli };
}
const lastLine = (out) => out.trim().split("\n").at(-1);

test("a clean change runs every check and ends with one OK line", () => {
  const r = repo();
  r.put("src/tax.js", "// Tax on a total.\nexport const tax = (n) => Math.round(n * 0.2);\n");
  r.put("src/app.js", 'import { total } from "./money.js";\nimport { tax } from "./tax.js";\nexport const run = () => tax(total([1, 2]));\n');
  const out = r.cli();
  assert.equal(out.status, 0, out.stdout + out.stderr);
  for (const c of CHECKS) assert.match(out.stdout, new RegExp(`^== ${c.name} `, "m"), `${c.name} did not run`);
  assert.match(out.stdout, /^WEIGHT: /m, "the lean check's own lines come through");
  assert.match(out.stdout, /LEAN OK/);
  assert.match(out.stdout, /no test was deleted/);
  assert.match(lastLine(out.stdout), /^BUILDER CHECK OK: /);
  assert.match(lastLine(out.stdout), /WEIGHT line in your report/);
});

test("something left behind blocks, and the last line says what to do", () => {
  const r = repo();
  r.put("src/app.js", 'import { total } from "./money.js";\ndebugger;\nexport const run = () => total([1, 2]);\n');
  const out = r.cli();
  assert.equal(out.status, 1, out.stdout + out.stderr);
  assert.match(out.stdout, /^BLOCKING /m);
  assert.match(lastLine(out.stdout), /^BUILDER CHECK: Fix every BLOCKING, DUPLICATE, NO TEST, NOT USED and STALE line, then run this again\./);
  assert.doesNotMatch(lastLine(out.stdout), /BUILDER CHECK OK/);
});

test("a CHECK line does not block, and the last line says to open it", () => {
  const r = repo();
  r.put("src/app.js", 'import { total } from "./money.js";\n// TODO: tidy this\nexport const run = () => total([1, 2]);\n');
  const out = r.cli();
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /^CHECK /m);
  assert.match(lastLine(out.stdout), /^BUILDER CHECK OK: .*Open every CHECK line: fix it, or say in your report why it stays\./);
});

test("the red commit reaches the test guard, and every check gets the base", () => {
  const withRed = commands("/p", { base: "abc", red: "def" });
  assert.deepEqual(withRed.map((c) => c.name), CHECKS.map((c) => c.name));
  for (const c of withRed) assert.deepEqual(c.argv.slice(1, 5), ["--project", "/p", "--base", "abc"], c.name);
  assert.deepEqual(withRed.find((c) => c.name === "test-guard").argv.slice(-2), ["--red", "def"]);
  for (const c of commands("/p", { base: "abc" })) assert.ok(!c.argv.includes("--red"), c.name);
  for (const want of ["lean-check", "test-guard", "dup-check"]) assert.ok(CHECKS.some((c) => c.name === want), `${want} is not behind builder-check`);
});

test("a check that cannot read the change is reported, never passed over", () => {
  const r = repo();
  const out = spawnSync(process.execPath, [CLI, "--project", r.dir, "--base", "no-such-commit"], { encoding: "utf8" });
  assert.equal(out.status, 2, out.stdout + out.stderr);
  assert.match(lastLine(out.stdout), /^BUILDER CHECK: could not run /);
  const bare = spawnSync(process.execPath, [CLI, "--project", r.dir], { encoding: "utf8" });
  assert.equal(bare.status, 2);
  assert.match(bare.stdout, /Use: node builder-check\.mjs/);
});

// The builder's own instructions are read for every item. A check costs them no words: it joins CHECKS above, and its output
// says what to do. The repo's CLAUDE.md says where every other kind of rule goes.
test("the builder names the one command, not each check, and the rule for new builder rules is written down", () => {
  const read = (f) => readFileSync(join(HERE, "..", f), "utf8");
  const impl = read("agents/implementer.md");
  assert.match(impl, /builder-check\.mjs" --project \. --base <MAIN> --red <RED COMMIT>/);
  for (const c of CHECKS) assert.doesNotMatch(impl, new RegExp(`${c.name}\\.mjs" --project \\. --base`), `${c.name} is behind builder-check: don't name it in the builder's instructions too`);
  const named = new Set([...impl.matchAll(/scripts\/([a-z-]+)\.mjs/g)].map((m) => m[1]));
  assert.ok(named.size <= 7, `the builder's instructions name ${named.size} scripts (${[...named].join(", ")}): a new check joins builder-check.mjs, an area's script goes in its rule sheet`);
  assert.match(read("rules/security.md"), /access-check\.mjs" --project \./, "the access check is run from the security sheet, which is read before any database work");
  assert.match(read("agents/reviewer.md"), /lean-check\.mjs" --project \. --base <MAIN>/, "the reviewer still runs each check itself");
  const repoRules = readFileSync(join(HERE, "..", "..", "..", "CLAUDE.md"), "utf8");
  assert.match(repoRules, /BUILDER RULE/);
  for (const place of ["builder-check.mjs", "rule sheet", "pattern card", "context-pack.mjs"]) assert.ok(repoRules.includes(place), `the builder rule does not name: ${place}`);
});
