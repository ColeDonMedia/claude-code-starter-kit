// prereview.mjs: the script-first gate before any review agent. Run: node --test plugins/starter-kit/scripts/prereview.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { plan, agentsFor, prereview } from "./prereview.mjs";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "prereview.mjs");
const git = (cwd, ...a) => spawnSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" });

function repo() {
  const d = mkdtempSync(join(tmpdir(), "prereview-"));
  git(d, "init", "-q", "-b", "main");
  mkdirSync(join(d, "src"));
  mkdirSync(join(d, "tests"));
  writeFileSync(join(d, "src", "sum.js"), "export const sum = (a, b) => a + b;\n");
  writeFileSync(join(d, "tests", "sum.test.js"),
    'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { sum } from "../src/sum.js";\n' +
    'test("adds", () => { assert.equal(sum(1, 2), 3); });\ntest("adds zero", () => { assert.equal(sum(0, 0), 0); });\n');
  git(d, "add", "-A");
  git(d, "commit", "-q", "-m", "base");
  git(d, "checkout", "-q", "-b", "feat");
  return d;
}
const run = (d, ...extra) => spawnSync(process.execPath, [CLI, "--project", d, "--base", "main", ...extra], { encoding: "utf8" });

test("plan: only the checks the changed files call for", () => {
  const names = (files) => plan(files).map((c) => c.name);
  assert.deepEqual(names(["README.md"]).sort(), ["lean", "secrets", "tests-guard"].sort());
  assert.ok(names(["src/a.js"]).includes("api"));
  assert.ok(!names(["src/a.js"]).includes("ui"));
  assert.ok(names(["web/App.tsx"]).includes("ui") && names(["web/App.tsx"]).includes("a11y"));
  assert.ok(names(["db/migrations/001.sql"]).includes("migrations"));
});

test("agentsFor: reviewer and challenger always; ui and security reviewers only when the files call for them", () => {
  assert.deepEqual(agentsFor(["src/sum.js"]), ["reviewer", "challenger"]);
  assert.ok(agentsFor(["web/App.tsx"]).includes("ui-reviewer"));
  assert.ok(agentsFor(["src/auth/login.js"]).includes("security-reviewer"));
});

test("a weakened test stops the run before any agent is launched", () => {
  const d = repo();
  try {
    writeFileSync(join(d, "tests", "sum.test.js"),
      'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { sum } from "../src/sum.js";\n' +
      'test("adds", () => { assert.equal(sum(1, 2), 3); });\n');
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "make it pass");
    const r = run(d);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /STOP/);
    assert.match(r.stdout, /tests-guard/);
    assert.doesNotMatch(r.stdout, /Launch:/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("a clean change passes and names the agents to launch and what the scripts already settled", () => {
  const d = repo();
  try {
    writeFileSync(join(d, "src", "mul.js"), "export const mul = (a, b) => a * b;\n");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "add mul");
    const r = run(d);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /Launch: reviewer, challenger/);
    assert.match(r.stdout, /Settled by scripts/);
    const j = JSON.parse(run(d, "--json").stdout);
    assert.equal(j.blocking.length, 0);
    assert.deepEqual(j.launch, ["reviewer", "challenger"]);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test("bad usage exits 2", () => {
  assert.equal(spawnSync(process.execPath, [CLI], { encoding: "utf8" }).status, 2);
});

test("with --test, the mutation results go to the challenger: a line no test checks is listed, and it never blocks", () => {
  const d = repo();
  const wt = mkdtempSync(join(tmpdir(), "prereview-wt-"));
  try {
    git(d, "checkout", "-q", "main");
    rmSync(wt, { recursive: true, force: true });
    git(d, "worktree", "add", "-q", "-b", "feat2", wt, "main");
    writeFileSync(join(wt, "src", "sub.js"), "export const sub = (a, b) => a - b;\n");
    git(wt, "add", "-A");
    git(wt, "commit", "-q", "-m", "add sub, untested");
    const r = spawnSync(process.execPath, [CLI, "--project", wt, "--base", "main", "--test", "node --test tests/sum.test.js", "--json"], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const j = JSON.parse(r.stdout);
    assert.ok(j.mutation.survived.length >= 1, JSON.stringify(j.mutation));
    assert.equal(j.mutation.survived[0].file, "src/sub.js");
    const t = spawnSync(process.execPath, [CLI, "--project", wt, "--base", "main", "--test", "node --test tests/sum.test.js"], { encoding: "utf8" });
    assert.match(t.stdout, /MISSED src\/sub\.js/);
    assert.match(t.stdout, /challenger/i);
    assert.equal(JSON.parse(run(d, "--json").stdout).mutation, undefined);
  } finally {
    git(d, "worktree", "remove", "--force", wt);
    rmSync(d, { recursive: true, force: true });
    rmSync(wt, { recursive: true, force: true });
  }
});

// ---------- audit of 2.47.0 ----------
test("a check script that crashed is reported as could not run, with its error; it is not a block", () => {
  const d = repo();
  const scripts = mkdtempSync(join(tmpdir(), "prereview-scripts-"));
  try {
    writeFileSync(join(d, "NOTES.md"), "notes\n");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "docs");
    // for a docs-only change prereview runs three checks: one crashes, one really blocks, one passes
    writeFileSync(join(scripts, "test-guard.mjs"), 'throw new Error("the helper broke");\n');
    writeFileSync(join(scripts, "lean-check.mjs"), 'console.log("BLOCKING a leftover debugger");\nprocess.exitCode = 1;\n');
    writeFileSync(join(scripts, "secret-scan.mjs"), "console.log('clean');\n");
    const r = prereview(d, "main", { dir: scripts });
    const by = Object.fromEntries(r.results.map((c) => [c.name, c]));
    assert.equal(by["tests-guard"].status, "could not run");
    assert.ok(by["tests-guard"].detail.some((l) => /the helper broke/.test(l)), by["tests-guard"].detail.join("|"));
    assert.equal(by.lean.status, "blocking", "a real result still blocks");
    assert.deepEqual(r.blocking, ["lean"], "a crash is not a block");
    assert.deepEqual(r.unmeasured, ["tests-guard"], "and it is not silently passed either");
  } finally {
    rmSync(d, { recursive: true, force: true });
    rmSync(scripts, { recursive: true, force: true });
  }
});
