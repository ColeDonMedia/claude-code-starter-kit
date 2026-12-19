// The "checks passed" record lives in the kit's data folder (a project file can be forged), ship-mark refuses what the stop hook
// refuses, a check that runs too long is killed with everything it started, and the related-tests hook never hands a discovered
// path to a shell. Run: node --test plugins/starter-kit/hooks/state-and-timeouts.test.mjs (and again with KIT_VIA_GATE=1).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hookPath } from "../scripts/test-via-gate.mjs";
import { runLimited } from "../scripts/run-limited.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const VERIFY = hookPath(HERE, "verify-gate.mjs");
const RELATED = hookPath(HERE, "test-related.mjs");
const SHIP_MARK = join(HERE, "..", "scripts", "ship-mark.mjs");
const DATA = realpathSync(mkdtempSync(join(tmpdir(), "state-data-")));
process.env.KIT_DATA_DIR = DATA;
const { trustEntries, entriesOf, projectStateFile } = await import("../scripts/trust-lib.mjs");
const temps = [DATA];
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })));

const g = (dir, ...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: dir, encoding: "utf8" });
function project(files = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "state-proj-")));
  temps.push(dir);
  const put = (rel, text) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
    return join(dir, rel);
  };
  put("CLAUDE.md", "<!-- starter-kit:managed -->\n# x\n");
  put("src/app.js", "export const a = 1;\n");
  for (const [f, t] of Object.entries(files)) put(f, t);
  g(dir, "init", "-q", "-b", "main");
  g(dir, "add", "-A");
  g(dir, "commit", "-q", "-m", "first");
  return { dir, put };
}
const env = (dir, extra = {}) => ({ ...process.env, CLAUDE_PROJECT_DIR: dir, KIT_DATA_DIR: DATA, STARTER_KIT_FLIGHT_DIR: DATA, ...extra });
const shipMark = (dir) => spawnSync(process.execPath, [SHIP_MARK, "--project", dir], { encoding: "utf8", env: env(dir) });
const stop = (dir, extra = {}) => spawnSync(process.execPath, [VERIFY], { input: JSON.stringify({ cwd: dir }), encoding: "utf8", env: env(dir, extra) });
const fingerprintOf = (dir) => createHash("sha256").update(g(dir, "rev-parse", "HEAD").stdout).update(g(dir, "status", "--porcelain").stdout).update(g(dir, "diff", "HEAD").stdout).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FAILING = 'node -e "process.exit(1)"';

// ---------- the record is not in the project ----------
test("ship-mark does not trust a project-local .claude/last-verified (forged file: NOT RECORDED stays NOT RECORDED)", () => {
  const p = project({ ".claude/kit.json": JSON.stringify({ verify: [FAILING] }) });
  g(p.dir, "add", "-A");
  g(p.dir, "commit", "-q", "-m", "kit");
  trustEntries(p.dir, entriesOf({ verify: [FAILING] }));
  p.put(".claude/last-verified", JSON.stringify({ fingerprint: fingerprintOf(p.dir), ok: true }));
  const r = shipMark(p.dir);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /NOT RECORDED/);
  assert.equal(existsSync(join(p.dir, ".claude", "last-verified")), false, "the forged file is removed, not read");
  assert.equal(existsSync(join(p.dir, ".claude", "last-full-scan")), false);
});

test("ship-mark reuses the stop hook's own record from the data folder", () => {
  const p = project({ ".claude/kit.json": JSON.stringify({ verify: [FAILING] }) });
  g(p.dir, "add", "-A");
  g(p.dir, "commit", "-q", "-m", "kit");
  trustEntries(p.dir, entriesOf({ verify: [FAILING] }));
  mkdirSync(dirname(projectStateFile(p.dir, "last-verified")), { recursive: true });
  writeFileSync(projectStateFile(p.dir, "last-verified"), JSON.stringify({ fingerprint: fingerprintOf(p.dir), ok: true }));
  const r = shipMark(p.dir);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /RECORDED/);
});

test("ship-mark refuses new files git does not track (the scan saw code the commit lacks); ignored files and spaced commands pass", () => {
  const spaced = `  ${FAILING} `;
  const p = project({ ".claude/kit.json": JSON.stringify({ verify: [spaced] }), ".gitignore": "scratch.log\n" });
  g(p.dir, "add", "-A");
  g(p.dir, "commit", "-q", "-m", "kit");
  trustEntries(p.dir, entriesOf({ verify: [spaced] }));
  mkdirSync(dirname(projectStateFile(p.dir, "last-verified")), { recursive: true });
  writeFileSync(projectStateFile(p.dir, "last-verified"), JSON.stringify({ fingerprint: fingerprintOf(p.dir), ok: true }));
  p.put("scratch.log", "ignored by .gitignore\n");
  const ok = shipMark(p.dir);
  assert.equal(ok.status, 0, ok.stdout);
  p.put("src/new-feature.js", "export const b = 2;\n");
  const r = shipMark(p.dir);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /NOT RECORDED: .*not saved in git.*src\/new-feature\.js/);
});

test("verify-gate ignores and removes a project-local .claude/last-verified", () => {
  const p = project({ ".claude/kit.json": JSON.stringify({ verify: [FAILING] }) });
  g(p.dir, "add", "-A");
  g(p.dir, "commit", "-q", "-m", "kit");
  trustEntries(p.dir, entriesOf({ verify: [FAILING] }));
  p.put(".claude/last-verified", JSON.stringify({ fingerprint: fingerprintOf(p.dir), ok: true }));
  const r = stop(p.dir);
  assert.equal(r.status, 2, "the forged 'already verified' record must not silence a failing check");
  assert.equal(existsSync(join(p.dir, ".claude", "last-verified")), false);
});

// ---------- ship-mark extras ----------
test("ship-mark refuses to run the project's checks against a database somewhere else", () => {
  const p = project({ ".claude/kit.json": JSON.stringify({ verify: ['node -e "require(\'fs\').writeFileSync(\'ran\',\'x\')"'] }), ".env": "DATABASE_URL=postgres://app:pw@db.prod.example.com:5432/app\n" });
  g(p.dir, "add", "-A");
  g(p.dir, "commit", "-q", "-m", "kit");
  trustEntries(p.dir, entriesOf(JSON.parse(readFileSync(join(p.dir, ".claude", "kit.json"), "utf8"))));
  const r = shipMark(p.dir);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /database that is not on this computer/);
  assert.equal(existsSync(join(p.dir, "ran")), false, "the check must not have run");
});

test("ship-mark with no tag, upstream or origin still checks for deleted tests since the first commit", () => {
  const p = project({ "src/app.test.js": 'import test from "node:test";\ntest("a", () => {});\ntest("b", () => {});\n' });
  rmSync(join(p.dir, "src", "app.test.js"));
  g(p.dir, "commit", "-q", "-am", "drop the tests");
  const r = shipMark(p.dir);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /NOT RECORDED/);
  assert.match(r.stdout, /test/i);
});

// ---------- a check that runs too long ----------
test("runLimited kills the whole process tree on time-out, and passes arguments with no shell", async () => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "limited-")));
  temps.push(d);
  writeFileSync(join(d, "child.js"), `setTimeout(() => require("fs").writeFileSync(${JSON.stringify(join(d, "orphan"))}, "x"), 3000);\n`);
  writeFileSync(join(d, "parent.js"), `require("child_process").spawn(process.execPath, [${JSON.stringify(join(d, "child.js"))}], { stdio: "ignore" });\nsetTimeout(() => {}, 60000);\n`);
  const t0 = Date.now();
  const r = await runLimited(`node "${join(d, "parent.js")}"`, { cwd: d, timeout: 1200 });
  assert.equal(r.timedOut, true);
  assert.ok(r.error);
  assert.ok(Date.now() - t0 < 10000, "returns soon after the limit");
  await sleep(4500);
  assert.equal(existsSync(join(d, "orphan")), false, "the grandchild was killed with its parent");
  const a = await runLimited(process.execPath, { args: ["-e", "console.log(process.argv[1])", "a&b|c"], cwd: d, timeout: 10000 });
  assert.equal(a.stdout.trim(), "a&b|c", "arguments reach the program untouched");
  assert.equal(a.status, 0);
  const bad = await runLimited("definitely-not-a-program-xyz", { args: [], cwd: d, timeout: 5000 });
  assert.ok(bad.error, "a program that cannot start is an error");
});

test("verify-gate: a check that times out is killed with its children, said once, and not run again for the same code", async () => {
  const out = realpathSync(mkdtempSync(join(tmpdir(), "state-out-"))); // outside the project: files in it would change the code's fingerprint
  temps.push(out);
  const p = project({
    "slow.js": `require("fs").appendFileSync(${JSON.stringify(join(out, "runs"))}, "x");\nrequire("child_process").spawn(process.execPath, ["child.js"], { stdio: "ignore" });\nsetTimeout(() => {}, 60000);\n`,
    "child.js": `setTimeout(() => require("fs").writeFileSync(${JSON.stringify(join(out, "orphan"))}, "x"), 4000);\n`,
    ".claude/kit.json": JSON.stringify({ verify: ["node slow.js"] }),
  });
  g(p.dir, "add", "-A");
  g(p.dir, "commit", "-q", "-m", "slow check");
  trustEntries(p.dir, entriesOf({ verify: ["node slow.js"] }));
  const first = stop(p.dir, { KIT_VERIFY_BUDGET_MS: "1500" });
  assert.equal(first.status, 0, "a time-out is not a failure of the code");
  const second = stop(p.dir, { KIT_VERIFY_BUDGET_MS: "1500" });
  assert.equal(second.status, 0, "the same code is not run (and timed out) again");
  assert.equal(readFileSync(join(out, "runs"), "utf8"), "x", "the check ran exactly once");
  assert.equal(JSON.parse(readFileSync(projectStateFile(p.dir, "last-verified"), "utf8")).ok, null);
  await sleep(5000);
  assert.equal(existsSync(join(out, "orphan")), false, "the check's own child process was killed too");
  p.put("src/app.js", "export const a = 2;\n");
  assert.equal(stop(p.dir, { KIT_VERIFY_BUDGET_MS: "1500" }).status, 0);
  assert.equal(readFileSync(join(out, "runs"), "utf8"), "xx", "changed code runs the check again");
});

// ---------- related tests: no shell for the built-in runners ----------
const NO_SHELL_NAME = process.platform === "win32" ? "a&b" : "a'b"; // a character a shell would act on
function related(p, file, { trust = true, cfg = null } = {}) {
  if (cfg) p.put(".claude/kit.json", JSON.stringify(cfg));
  if (trust) trustEntries(p.dir, entriesOf(cfg ?? {}));
  const r = spawnSync(process.execPath, [RELATED], { input: JSON.stringify({ cwd: p.dir, tool_input: { file_path: file } }), encoding: "utf8", env: env(p.dir, { KIT_DRY_RUN: "1" }) });
  return r.stdout.trim();
}
test("related tests: pytest and go are started with an argument list, never a shell, even for an odd file name", () => {
  const p = project();
  const f = p.put(`pkg/${NO_SHELL_NAME}.py`, "x = 1\n");
  p.put(`tests/test_${NO_SHELL_NAME}.py`, "def test_a(): pass\n");
  const out = related(p, f);
  assert.match(out, /CMD: python -m pytest -q /);
  assert.match(out, /SHELL: no/);
  p.put("go.mod", "module x\n");
  const go = related(p, p.put("main.go", "package main\n"));
  assert.match(go, /CMD: go test \./);
  assert.match(go, /SHELL: no/);
});

test("related tests: a custom command never gets a {file} that carries shell syntax; the vitest path is shell-free or refused", () => {
  const p = project({ "package.json": '{"devDependencies":{"vitest":"3"}}' });
  const cfg = { relatedTests: "echo {file}", extensions: [".ts"] };
  assert.match(related(p, p.put("src/ok.ts", "x"), { cfg }), /CMD: echo /);
  assert.equal(related(p, p.put(`src/${NO_SHELL_NAME}.ts`, "x"), { cfg }), "", "shell syntax in {file}");
  const q = project({ "package.json": '{"devDependencies":{"vitest":"3"}}' });
  const v = related(q, q.put(`src/${NO_SHELL_NAME}.ts`, "x"));
  if (process.platform === "win32") assert.equal(v, "", "npx needs a shell on Windows, so such a path is refused");
  else assert.match(v, /SHELL: no/);
  assert.match(related(q, q.put("src/fine.ts", "x")), /vitest related/);
});

test("related tests: a project switch-off of 'auto' counts once the owner approved it", () => {
  const p = project({ "package.json": '{"devDependencies":{"vitest":"3"}}' });
  const f = p.put("src/a.ts", "x");
  assert.match(related(p, f), /vitest related/);
  p.put(".claude/kit.json", JSON.stringify({ auto: false }));
  assert.match(related(p, f, { trust: false }), /vitest related/, "not approved: ignored");
  trustEntries(p.dir, entriesOf({ auto: false }));
  assert.equal(related(p, f, { trust: false }), "", "approved");
});
