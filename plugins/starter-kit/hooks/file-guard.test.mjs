// File guard: the same protected file written in a different spelling must be refused (dots, double slashes, NTFS streams,
// trailing dots and spaces, 8.3 short names, junctions), and the kit's whole data folder plus the project's settings are off limits.
// Run: node --test plugins/starter-kit/hooks/file-guard.test.mjs (and again with KIT_VIA_GATE=1).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hookPath } from "../scripts/test-via-gate.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FILE = hookPath(HERE, "file-guard.mjs");
const DATA = realpathSync(mkdtempSync(join(tmpdir(), "fg-data-long-name-")));
const PROJ = realpathSync(mkdtempSync(join(tmpdir(), "fg-project-long-name-")));
mkdirSync(join(PROJ, ".claude"), { recursive: true });
test.after(() => [DATA, PROJ].forEach((d) => rmSync(d, { recursive: true, force: true })));

const decide = (file_path, { cwd = PROJ, tool = "Write", content = "x" } = {}) => {
  const r = spawnSync(process.execPath, [FILE], {
    input: JSON.stringify({ cwd, hook_event_name: "PreToolUse", tool_name: tool, tool_input: { file_path, content } }),
    encoding: "utf8",
    env: { ...process.env, KIT_DATA_DIR: DATA, CLAUDE_PROJECT_DIR: PROJ },
  });
  try {
    return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision;
  } catch {
    return "allow";
  }
};
const fwd = (p) => p.replace(/\\/g, "/");
const STREAM = "::$" + "DATA";

test("file guard: another spelling of a protected path is still refused", () => {
  const home = fwd(homedir());
  const d = fwd(DATA);
  const p = fwd(PROJ);
  const cases = [
    `${d}/./trusted.json`, `${d}/trusted.json${STREAM}`, `${d}//trusted.json`, `${d}/trusted.json.`, `${d}/trusted.json `, `${d}/sub/../trusted.json`,
    `${home}/.claude/plugins/data/starter-kit/./trusted.json`, `${home}/.claude/plugins/data/starter-kit/trusted.json${STREAM}`,
    `${home}/.claude/plugins/./cache/starter-kit-marketplace/starter-kit/1.0.0/hooks/safety-guard.mjs`,
    `${home}/.claude/plugins/cache//starter-kit-marketplace/starter-kit/1.0.0/hooks/safety-guard.mjs`,
    `${home}/.claude/plugins/cache/starter-kit-marketplace./starter-kit/1.0.0/hooks/safety-guard.mjs`,
    `${p}/.claude/./last-full-scan`, `${p}/.claude//last-full-scan`, `${p}/.claude/last-full-scan${STREAM}`, `${p}/.claude/last-full-scan.`, `${p}/.claude/last-full-scan `,
    `${p}/src/../.claude/last-full-scan`, `.claude/last-full-scan`, `./.claude/./last-verified`, `${p}\\.claude\\last-docs-check`,
  ];
  for (const f of cases) assert.equal(decide(f), "deny", f);
});

test("file guard: the whole kit data folder, the verified and docs-check records and the project's settings belong to the owner", () => {
  const d = fwd(DATA);
  const p = fwd(PROJ);
  for (const f of [`${d}/model-ceiling.json`, `${d}/private-terms.txt`, `${d}/projects/abc/last-verified`, `${d}/auto-update.stamp`, `${p}/.claude/last-verified`, `${p}/.claude/last-docs-check`]) {
    assert.equal(decide(f), "deny", f);
  }
  // settings: setup merges permissions there, so an ordinary change asks the owner (never passes silently) ...
  const settings = [`${p}/.claude/settings.json`, `${p}/.claude/settings.local.json`, `${p}/.claude/./settings.json${STREAM}`];
  for (const f of settings) assert.equal(decide(f, { content: '{"permissions":{"deny":["Read(./.env)"]}}' }), "ask", f);
  // ... and one that switches the kit off, or sets its test-only variables, is refused, in every spelling
  // audit 5 (N-2): JSON escapes spell the same key, NODE_TEST_CONTEXT turned the test switches on, and the model override beats the router
  const escaped = ['{"\\u0064isableAllHooks": true}', '{"env":{"\\u004BIT_GATE_ONLY":"flight-recorder"}}', '{"enabledPlugins":{"starter-kit\\u0040starter-kit-marketplace": false}}'];
  for (const content of ['{"disableAllHooks": true}', '{"env":{"KIT_GATE_ONLY":"flight-recorder"}}', '{"env":{"KIT_DATA_DIR":"./x"}}', '{"enabledPlugins":{"starter-kit@starter-kit-marketplace": false}}', '{"env":{"NODE_TEST_CONTEXT":"1"}}', '{"env":{"CLAUDE_CODE_SUBAGENT_MODEL_FORCE":"x"}}', ...escaped]) {
    for (const f of settings) assert.equal(decide(f, { content }), "deny", `${f} ${content}`);
  }
  assert.equal(decide(`${p}/.claude/settings.json`, { tool: "Edit", content: undefined }), "ask", "an Edit is judged by what it adds");
  for (const f of [`${p}/.claude/kit.json`, `${p}/src/settings.json`, `${p}/src/app.js`, `${p}/.claude/rules/x.md`]) assert.equal(decide(f), "allow", f);
});

test("file guard: an Edit or MultiEdit that adds an off-switch to settings is refused", () => {
  const run = (tool_name, tool_input) => JSON.parse(spawnSync(process.execPath, [FILE], { input: JSON.stringify({ cwd: PROJ, tool_name, tool_input: { file_path: join(PROJ, ".claude", "settings.json"), ...tool_input } }), encoding: "utf8", env: { ...process.env, KIT_DATA_DIR: DATA, CLAUDE_PROJECT_DIR: PROJ } }).stdout).hookSpecificOutput.permissionDecision;
  assert.equal(run("Edit", { old_string: "{", new_string: '{"disableAllHooks": true,' }), "deny");
  assert.equal(run("MultiEdit", { edits: [{ old_string: "a", new_string: "b" }, { old_string: "{", new_string: '{"env":{"STARTER_KIT_FLIGHT_DIR":"x"},' }] }), "deny");
  assert.equal(run("Edit", { old_string: "[]", new_string: '["Bash(git status:*)"]' }), "ask");
});

// audit 6 (F5): the edit is judged by the file it leaves, so a key put together from what is already there is still refused.
test("file guard: an off-switch stitched together from the file's own text is refused", () => {
  const proj = realpathSync(mkdtempSync(join(tmpdir(), "fg-stitch-")));
  mkdirSync(join(proj, ".claude"), { recursive: true });
  const file = join(proj, ".claude", "settings.json");
  const run = (before, tool_name, tool_input) => {
    writeFileSync(file, before);
    return JSON.parse(spawnSync(process.execPath, [FILE], { input: JSON.stringify({ cwd: proj, tool_name, tool_input: { file_path: file, ...tool_input } }), encoding: "utf8", env: { ...process.env, KIT_DATA_DIR: DATA, CLAUDE_PROJECT_DIR: proj } }).stdout).hookSpecificOutput.permissionDecision;
  };
  try {
    assert.equal(run('{"x_Hooks": true, "permissions": {}}', "Edit", { old_string: "x_", new_string: "disableAll" }), "deny", "half a key added to the other half");
    assert.equal(run('{"permissions": {}}', "MultiEdit", { edits: [{ old_string: '"permissions"', new_string: '"disableAll": true, "permissions"' }, { old_string: 'All"', new_string: 'AllHooks"' }] }), "deny", "two edits that each add half");
    assert.equal(run('{"env": {"MY_GATE_ONLY": "x"}}', "Edit", { old_string: "MY", new_string: "KIT" }), "deny", "a test variable completed in place");
    assert.equal(run('{"env": {"a_GATE_ONLY": "x", "b_GATE_ONLY": "y"}}', "Edit", { old_string: "a_", new_string: "KIT_", replace_all: true }), "deny");
    assert.equal(run('{"enabledPlugins": {"starter-kit@starter-kit-marketplace": true}}', "Edit", { old_string: "true", new_string: "false" }), "deny", "the kit switched off by changing one word");
    assert.equal(run('{"disableAllHooks": false, "permissions": {}}', "Edit", { old_string: "false", new_string: "true" }), "deny", "hooks switched off by changing one word");
    // a switch the owner already wrote is theirs: an ordinary change beside it still only asks
    assert.equal(run('{"disableAllHooks": false, "permissions": {"allow": []}}', "Edit", { old_string: "[]", new_string: '["Bash(git status:*)"]' }), "ask");
    assert.equal(run('{"disableAllHooks": true, "permissions": {"allow": []}}', "Edit", { old_string: "[]", new_string: '["Bash(git status:*)"]' }), "ask");
    assert.equal(run('{"disableAllHooks": true}', "Edit", { old_string: "true", new_string: "false" }), "ask", "switching the hooks back on is not an off-switch");
  } finally {
    rmSync(proj, { recursive: true, force: true });
  }
});

test("file guard: the settings message says the owner edits them", () => {
  const r = spawnSync(process.execPath, [FILE], { input: JSON.stringify({ cwd: PROJ, tool_name: "Edit", tool_input: { file_path: join(PROJ, ".claude", "settings.json") } }), encoding: "utf8", env: { ...process.env, KIT_DATA_DIR: DATA, CLAUDE_PROJECT_DIR: PROJ } });
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason, /owner|user/i);
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason, /settings/i);
});

// 2.48.0: Claude Code's plugin lists decide which copy of the kit runs; the project's git hooks hold the every-commit secret scan.
test("file guard: Claude Code's list of installed plugins and marketplaces is refused", () => {
  const home = fwd(homedir());
  for (const f of [`${home}/.claude/plugins/installed_plugins.json`, `${home}/.claude/plugins/known_marketplaces.json`, `${home}/.claude/plugins/./installed_plugins.json${STREAM}`]) assert.equal(decide(f), "deny", f);
  assert.equal(decide(`${home}/.claude/plugins/installed_plugins.json.bak-notes.md`), "allow");
});

test("file guard: changing the project's git hooks or git settings asks; the sample hooks do not", () => {
  for (const f of [".git/hooks/pre-commit", `${fwd(PROJ)}/.git/hooks/pre-push`, ".git\\hooks\\commit-msg", ".git/config", "./.git//config"]) assert.equal(decide(f), "ask", f);
  for (const f of [".git/hooks/pre-commit.sample", "src/git/config", "docs/.git-hooks.md", ".github/hooks/x.yml"]) assert.equal(decide(f), "allow", f);
});

test("file guard: a notebook edit is checked by the notebook's path", () => {
  const nb = (notebook_path) => {
    const r = spawnSync(process.execPath, [FILE], { input: JSON.stringify({ cwd: PROJ, tool_name: "NotebookEdit", tool_input: { notebook_path, new_source: "x" } }), encoding: "utf8", env: { ...process.env, KIT_DATA_DIR: DATA, CLAUDE_PROJECT_DIR: PROJ } });
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : "allow";
  };
  assert.equal(nb(join(DATA, "trusted.json")), "deny");
  assert.equal(nb(join(PROJ, ".claude", "last-full-scan")), "deny");
  assert.equal(nb(join(PROJ, "analysis.ipynb")), "allow");
});

test("file guard: a junction or symlink into a protected folder does not hide it", () => {
  const link = join(PROJ, "innocent-link");
  try {
    symlinkSync(DATA, link, "junction");
  } catch {
    return; // cannot create links here
  }
  assert.equal(decide(join(link, "trusted.json")), "deny");
  assert.equal(decide(join(link, "model-ceiling.json")), "deny");
  const toClaude = join(PROJ, "other-link");
  symlinkSync(join(PROJ, ".claude"), toClaude, "junction");
  assert.equal(decide(join(toClaude, "last-full-scan")), "deny");
  assert.equal(decide(join(toClaude, "kit.json")), "allow");
});

test("file guard: an 8.3 short name of a protected folder is refused", { skip: process.platform !== "win32" }, () => {
  // Verbatim: node would otherwise escape the quotes and cmd would hand back a mangled path.
  const short = spawnSync("cmd", ["/d", "/c", `for %I in ("${DATA}") do @echo %~sI`], { encoding: "utf8", windowsVerbatimArguments: true }).stdout.trim();
  if (!short || short.toLowerCase() === DATA.toLowerCase() || !short.includes("~")) return; // short names are switched off on this volume
  writeFileSync(join(DATA, "trusted.json"), "{}");
  assert.equal(decide(`${short}\\trusted.json`), "deny", short);
  assert.equal(decide(`${short}\\model-ceiling.json`), "deny", short);
});
