// A stale CLAUDE_PROJECT_DIR (2.29.2). A trial session began in the desktop app's temporary folder and then moved to the
// project; the variable kept the first path, the temporary folder was removed, and for days every hook read a folder that was
// not there: pushes went unchecked, the stop checks and the session note stayed silent, and the flight log was filed under the
// wrong project. Through gate.mjs, as Claude Code runs it, each check must behave the same as with the right path.
// Also the doctor, which reported "hook activity" from the events its own canary had just written.
// Run: node --test plugins/starter-kit/hooks/stale-root.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { diagnose } from "../scripts/doctor.mjs";
import { readLog } from "../scripts/flight-lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const GATE = join(HERE, "gate.mjs");
const temps = [];
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tmp = (p) => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), p)));
  temps.push(d);
  return d;
};

// A set-up project with one commit, no passing scan, and a check command nobody approved on this computer.
function setup() {
  const dir = tmp("stale-proj-");
  const data = tmp("stale-data-");
  writeFileSync(join(dir, "CLAUDE.md"), "<!-- starter-kit:managed -->\n# Project\n");
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(join(dir, ".claude", "kit.json"), JSON.stringify({ verify: ["npm test"] }));
  const git = (...a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  git("-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "first");
  const gone = join(tmp("stale-scratch-"), "scratch-folder-removed");
  const env = (projectDir) => ({ ...process.env, CLAUDE_PROJECT_DIR: projectDir, KIT_DATA_DIR: data, STARTER_KIT_FLIGHT_DIR: join(data, "flight"), CLAUDE_PLUGIN_ROOT: join(HERE, "..") });
  const gate = (mode, input, projectDir) => spawnSync(process.execPath, [GATE, mode], { input: JSON.stringify({ session_id: "s1", cwd: dir, ...input }), encoding: "utf8", env: env(projectDir) });
  return { dir, data, gone, gate, env };
}

test("a stale CLAUDE_PROJECT_DIR: the push gate still blocks a push the full scan has not passed", () => {
  const s = setup();
  const push = { hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "t1", tool_input: { command: "git push origin main" } };
  assert.equal(s.gate("pre", push, s.dir).status, 2, "baseline: blocked with the right path");
  const r = s.gate("pre", push, s.gone);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /full-scan/);
  const ps = s.gate("pre", { ...push, tool_name: "PowerShell" }, s.gone);
  assert.equal(ps.status, 2, "PowerShell too");
});

test("a stale CLAUDE_PROJECT_DIR: the stop checks still run (here, they name the unapproved check command)", () => {
  const stop = { hook_event_name: "Stop" };
  const b = setup(); // its own project: a stop check records what it saw, and stays quiet the second time
  assert.equal(b.gate("stop", stop, b.dir).status, 2, "baseline");
  const s = setup();
  const r = s.gate("stop", stop, s.gone);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /npm test/);
});

test("a stale CLAUDE_PROJECT_DIR: the session note still comes, says which folder is in use, and the log goes to the project", () => {
  const s = setup();
  const start = { hook_event_name: "SessionStart", source: "startup" };
  const ctx = (r) => JSON.parse(r.stdout || "{}").hookSpecificOutput?.additionalContext ?? "";
  assert.match(ctx(s.gate("start", start, s.dir)), /STARTER KIT WORKFLOWS/, "baseline");
  const note = ctx(s.gate("start", start, s.gone));
  assert.match(note, /STARTER KIT WORKFLOWS/);
  assert.ok(note.includes(s.gone) && note.includes(s.dir), "names the stale path and the folder used instead");
  const words = note.split(/\s+/).length;
  assert.ok(words < 520, `the note with the extra line is ${words} words; keep under 520`);
  const saved = process.env.STARTER_KIT_FLIGHT_DIR;
  process.env.STARTER_KIT_FLIGHT_DIR = join(s.data, "flight");
  try {
    assert.ok(readLog(s.dir).some((e) => e.ev === "start"), "the flight log is filed under the real project");
    assert.equal(readLog(s.gone).length, 0);
  } finally {
    if (saved === undefined) delete process.env.STARTER_KIT_FLIGHT_DIR;
    else process.env.STARTER_KIT_FLIGHT_DIR = saved;
  }
});

test("the doctor does not count its own canary as hook activity", async () => {
  const dir = tmp("doc-proj-");
  const data = tmp("doc-data-");
  const saved = { ...process.env };
  Object.assign(process.env, { CLAUDE_PROJECT_DIR: dir, KIT_DATA_DIR: data, STARTER_KIT_FLIGHT_DIR: join(data, "flight") });
  try {
    const first = await diagnose(dir);
    const act = first.checks.find((c) => c.name === "Hook activity");
    assert.notEqual(act?.ok, true, `only the doctor's own events: ${JSON.stringify(act)}`);
    assert.match(act.detail ?? act.text ?? JSON.stringify(act), /nothing recorded/);
  } finally {
    process.env = saved;
  }
});
