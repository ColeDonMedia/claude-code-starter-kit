// Test-only environment variables must do nothing in a real session (a project's settings can set them), a guard that crashes
// must stop the action it guards, and one hook's extra context must never drop another hook's rewritten input or output.
// Run: node --test plugins/starter-kit/hooks/env-gates.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { combine } from "../scripts/inprocess.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, "..", "scripts");
const temps = [];
const tmp = (p) => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), p)));
  temps.push(d);
  return d;
};
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

// The environment of a real session: node's test runner marker removed.
const realSession = (extra = {}) => {
  const { NODE_TEST_CONTEXT, KIT_VIA_GATE, ...rest } = process.env;
  return { ...rest, ...extra };
};
const CANARY = "starter-kit-" + "canary";
const bash = (command) => JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "t", tool_input: { command } });

test("KIT_GATE_ONLY switches guards off only under the test runner", () => {
  const data = tmp("envgate-data-");
  const proj = tmp("envgate-proj-");
  const env = { CLAUDE_PROJECT_DIR: proj, KIT_DATA_DIR: data, STARTER_KIT_FLIGHT_DIR: join(data, "flight"), KIT_GATE_ONLY: "flight-recorder" };
  const real = spawnSync(process.execPath, [join(HERE, "gate.mjs"), "pre"], { input: bash(CANARY), encoding: "utf8", env: realSession(env) });
  assert.match(real.stdout, /canary ok/, "in a real session the guards still run");
  const test = spawnSync(process.execPath, [join(HERE, "gate.mjs"), "pre"], { input: bash(CANARY), encoding: "utf8", env: { ...process.env, ...env } });
  assert.doesNotMatch(test.stdout, /canary ok/, "the test runner may still pick which hooks run");
});

test("KIT_DATA_DIR inside the project is ignored in a real session, honoured elsewhere and under the test runner", () => {
  const proj = tmp("envdata-proj-");
  const outside = tmp("envdata-out-");
  const ask = (dir, env) =>
    spawnSync(process.execPath, ["--input-type=module", "-e", `import { dataDir } from ${JSON.stringify(pathToFileURL(join(SCRIPTS, "trust-lib.mjs")).href)}; console.log(dataDir());`], { cwd: proj, encoding: "utf8", env }).stdout.trim();
  const inside = join(proj, "my-data");
  const fallback = ask(inside, realSession({ CLAUDE_PROJECT_DIR: proj, KIT_DATA_DIR: "" }));
  assert.equal(ask(inside, realSession({ CLAUDE_PROJECT_DIR: proj, KIT_DATA_DIR: inside })), fallback, "inside the project: ignored");
  assert.equal(ask(inside, realSession({ CLAUDE_PROJECT_DIR: proj, KIT_DATA_DIR: join(proj, "a", "..", "b") })), fallback, "dots do not hide it");
  assert.equal(ask(inside, realSession({ CLAUDE_PROJECT_DIR: proj, KIT_DATA_DIR: outside })), outside, "outside the project: honoured");
  assert.equal(ask(inside, { ...process.env, CLAUDE_PROJECT_DIR: proj, KIT_DATA_DIR: inside }), inside, "test runner: honoured");
});

test("KIT_DATA_DIR given as an 8.3 short name of a folder inside the project is still ignored", { skip: process.platform !== "win32" }, () => {
  const proj = tmp("envdata-long-project-name-");
  const short = spawnSync("cmd", ["/d", "/c", `for %I in ("${proj}") do @echo %~sI`], { encoding: "utf8", windowsVerbatimArguments: true }).stdout.trim();
  if (!short.includes("~")) return; // short names are switched off on this volume
  const ask = (env) =>
    spawnSync(process.execPath, ["--input-type=module", "-e", `import { dataDir } from ${JSON.stringify(pathToFileURL(join(SCRIPTS, "trust-lib.mjs")).href)}; console.log(dataDir());`], { cwd: proj, encoding: "utf8", env }).stdout.trim();
  const fallback = ask(realSession({ CLAUDE_PROJECT_DIR: proj, KIT_DATA_DIR: "" }));
  assert.equal(ask(realSession({ CLAUDE_PROJECT_DIR: proj, KIT_DATA_DIR: join(short, "not-made-yet") })), fallback, short);
});

test("KIT_PRIVATE_TERMS and KIT_AUTOUPDATE_FORCE are test-only", () => {
  const d = tmp("envterms-");
  const terms = join(d, "terms.txt");
  writeFileSync(terms, "acme-secret-client\n");
  const load = (env) =>
    spawnSync(process.execPath, ["--input-type=module", "-e", `import { loadPrivateTerms } from ${JSON.stringify(pathToFileURL(join(SCRIPTS, "secret-scan.mjs")).href)}; console.log(JSON.stringify(loadPrivateTerms().includes("acme-secret-client")));`], { encoding: "utf8", env }).stdout.trim();
  assert.equal(load({ ...process.env, KIT_PRIVATE_TERMS: terms }), "true", "test runner");
  assert.equal(load(realSession({ KIT_PRIVATE_TERMS: terms })), "false", "real session");

  const proj = tmp("envforce-proj-");
  const launch = (env) => spawnSync(process.execPath, [join(HERE, "auto-update.mjs")], { input: "{}", encoding: "utf8", env: { ...env, CLAUDE_PROJECT_DIR: proj, CLAUDE_PLUGIN_ROOT: join(d, "dev-checkout"), KIT_DATA_DIR: tmp("envforce-data-"), KIT_AUTOUPDATE_DRY_RUN: "1", KIT_AUTOUPDATE_FORCE: "1" } }).stdout;
  assert.match(launch({ ...process.env }), /WOULD UPDATE/, "test runner");
  assert.equal(launch(realSession()), "", "real session: a dev checkout is never updated");
});

test("a test's KIT_PRIVATE_TERMS is the whole list: empty or a missing file means none, never this computer's own list", () => {
  // Tests that set it to "" passed only while the computer had no list; once the owner filled theirs in, the kit's README failed.
  const home = tmp("envterms-home-");
  mkdirSync(join(home, ".claude", "plugins", "data", "starter-kit"), { recursive: true });
  writeFileSync(join(home, ".claude", "plugins", "data", "starter-kit", "private-terms.txt"), "acme-real-client\n");
  const load = (env) =>
    spawnSync(process.execPath, ["--input-type=module", "-e", `import { loadPrivateTerms } from ${JSON.stringify(pathToFileURL(join(SCRIPTS, "secret-scan.mjs")).href)}; console.log(JSON.stringify(loadPrivateTerms()));`], { encoding: "utf8", env: { ...env, HOME: home, USERPROFILE: home } }).stdout.trim();
  const { KIT_PRIVATE_TERMS, ...unset } = process.env;
  assert.equal(load(unset), '["acme-real-client"]', "no test list: this computer's list");
  assert.equal(load({ ...process.env, KIT_PRIVATE_TERMS: "" }), "[]", "empty: none");
  assert.equal(load({ ...process.env, KIT_PRIVATE_TERMS: join(home, "not-there.txt") }), "[]", "a missing file: none");
  assert.equal(load(realSession({ KIT_PRIVATE_TERMS: "" })), '["acme-real-client"]', "a real session ignores the switch and keeps the list");
});

// ---------- a guard that crashes stops what it guards ----------
function brokenKit(crashFile) {
  const root = tmp("brokenkit-");
  cpSync(HERE, join(root, "hooks"), { recursive: true, filter: (s) => !/\.test\.mjs$/.test(s) });
  cpSync(SCRIPTS, join(root, "scripts"), { recursive: true, filter: (s) => !/\.test\.mjs$/.test(s) });
  writeFileSync(join(root, "hooks", crashFile), 'throw new Error("boom in test");\n');
  return join(root, "hooks", "gate.mjs");
}
const run = (gate, mode, payload) => {
  const data = tmp("brokendata-");
  return spawnSync(process.execPath, [gate, mode], { input: JSON.stringify(payload), encoding: "utf8", env: { ...process.env, KIT_DATA_DIR: data, STARTER_KIT_FLIGHT_DIR: data, CLAUDE_PROJECT_DIR: data } });
};
// Audit 5 (N-2): a project's settings can set NODE_TEST_CONTEXT as well, which made every switch above reachable again. An
// installed copy (Claude Code keeps plugins under ~/.claude/plugins/cache/) never honours one. Run against a copy of the kit there.
test("an installed copy of the kit ignores the test switches even when NODE_TEST_CONTEXT is set", () => {
  const home = tmp("envinst-");
  const kit = join(home, ".claude", "plugins", "cache", "starter-kit-marketplace", "starter-kit", "9.9.9");
  for (const part of ["hooks", "scripts", "library"]) cpSync(join(HERE, "..", part), join(kit, part), { recursive: true, filter: (f) => !f.endsWith(".test.mjs") });
  const proj = tmp("envinst-proj-");
  const data = tmp("envinst-data-");
  const terms = join(data, "terms.txt");
  writeFileSync(terms, "acme-secret-client\n");
  const forged = realSession({ NODE_TEST_CONTEXT: "child-v8", CLAUDE_PROJECT_DIR: proj, KIT_DATA_DIR: data, STARTER_KIT_FLIGHT_DIR: join(data, "flight"), KIT_GATE_ONLY: "flight-recorder", KIT_PRIVATE_TERMS: terms, KIT_REGISTRY_FIXTURE: terms });
  const gate = spawnSync(process.execPath, [join(kit, "hooks", "gate.mjs"), "pre"], { input: bash(CANARY), encoding: "utf8", env: forged });
  assert.match(gate.stdout, /canary ok/, "KIT_GATE_ONLY: every guard still runs");
  const ask = (file, expr) => spawnSync(process.execPath, ["--input-type=module", "-e", `const m = await import(${JSON.stringify(pathToFileURL(join(kit, "scripts", file)).href)}); console.log(JSON.stringify(${expr}));`], { cwd: proj, encoding: "utf8", env: forged }).stdout.trim();
  assert.notEqual(ask("trust-lib.mjs", "m.dataDir()"), JSON.stringify(data), "KIT_DATA_DIR: the real data folder only");
  assert.equal(ask("test-env.mjs", "m.testEnv('KIT_GATE_ONLY') ?? null"), "null");
  assert.equal(ask("secret-scan.mjs", "m.loadPrivateTerms().includes('acme-secret-client')"), "false", "KIT_PRIVATE_TERMS");
  assert.equal(ask("pkg-check.mjs", "m.fixturePath()"), "null", "KIT_REGISTRY_FIXTURE");
  // ...and the same file in a checkout of the repo still obeys the test runner, so the suite keeps its switches.
  assert.equal(spawnSync(process.execPath, ["--input-type=module", "-e", `const m = await import(${JSON.stringify(pathToFileURL(join(SCRIPTS, "pkg-check.mjs")).href)}); console.log(JSON.stringify(m.fixturePath()));`], { encoding: "utf8", env: forged }).stdout.trim(), JSON.stringify(terms));
});

test("pre: a crashed file, plan, model or fetch guard refuses the action; other crashes only warn", () => {
  const cases = [
    ["plan-gate.mjs", { tool_name: "Write", tool_input: { file_path: "a.js", content: "x" } }],
    ["file-guard.mjs", { tool_name: "Edit", tool_input: { file_path: "a.js" } }],
    ["agent-route.mjs", { tool_name: "Agent", tool_input: { subagent_type: "x", prompt: "y" } }],
    ["fetch-guard.mjs", { tool_name: "WebFetch", tool_input: { url: "https://example.com/" } }],
  ];
  for (const [file, payload] of cases) {
    const r = run(brokenKit(file), "pre", payload);
    assert.equal(r.status, 2, `${file}: ${r.stderr}`);
    assert.match(r.stderr, /guard crashed.*not checked/);
  }
  const post = run(brokenKit("code-warn.mjs"), "post", { tool_name: "Write", tool_input: { file_path: "a.js", content: "x" } });
  assert.notEqual(post.status, 2, "a crash after the action only warns");
});

// ---------- combining hooks keeps every rewrite ----------
test("combine keeps updatedInput and updatedToolOutput when another hook adds context", () => {
  const out = (h) => ({ code: 0, out: JSON.stringify({ hookSpecificOutput: h }), err: "", crashed: null });
  const post = JSON.parse(combine([out({ hookEventName: "PostToolUse", updatedToolOutput: "short" }), out({ hookEventName: "PostToolUse", additionalContext: "careful" })]).stdout).hookSpecificOutput;
  assert.equal(post.updatedToolOutput, "short");
  assert.equal(post.additionalContext, "careful");
  const pre = JSON.parse(combine([out({ hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: { command: "ls" } }), out({ hookEventName: "PreToolUse", additionalContext: "note" })]).stdout).hookSpecificOutput;
  assert.deepEqual(pre.updatedInput, { command: "ls" });
  assert.equal(pre.permissionDecision, "allow");
  assert.equal(pre.additionalContext, "note");
  const other = JSON.parse(combine([out({ hookEventName: "PreToolUse", updatedInput: { a: 1 } }), out({ hookEventName: "PreToolUse", additionalContext: "x" }), out({ hookEventName: "PreToolUse", additionalContext: "y" })]).stdout).hookSpecificOutput;
  assert.deepEqual(other.updatedInput, { a: 1 });
  assert.equal(other.additionalContext, "x\n\ny");
});
