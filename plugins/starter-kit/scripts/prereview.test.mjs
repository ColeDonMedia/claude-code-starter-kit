// prereview.mjs: the script-first gate before any review agent. Run: node --test plugins/starter-kit/scripts/prereview.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { plan, agentsFor } from "./prereview.mjs";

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
