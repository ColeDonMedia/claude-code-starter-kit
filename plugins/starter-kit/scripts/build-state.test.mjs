// Tests for the build state (scripts/build-state.mjs). Run: node --test plugins/starter-kit/scripts/build-state.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { clearState, cutOffLine, plan, readState, resumeBrief, sameItem, setFields, statePath } from "./build-state.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "build-state.mjs");
const data = mkdtempSync(join(tmpdir(), "state-data-"));
process.env.KIT_DATA_DIR = data;
test.after(() => rmSync(data, { recursive: true, force: true }));

function repo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "state-repo-")));
  const git = (...a) => spawnSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  writeFileSync(join(dir, "a.txt"), "a\n");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  return { dir, git, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("the state is kept outside the project, set field by field, and a new item starts fresh", () => {
  const r = repo();
  try {
    setFields(r.dir, ["item=Recipe search [S]", "stage=brief", "main=main", "base=abc1234"]);
    setFields(r.dir, ["stage=review", "round=2", "reviewed.reviewer=def5678"]);
    const s = readState(r.dir);
    assert.equal(s.stage, "review");
    assert.equal(s.round, 2);
    assert.deepEqual(s.reviewed, { reviewer: "def5678" });
    assert.ok(statePath(r.dir).startsWith(data), "never inside the project");
    assert.ok(!existsSync(join(r.dir, ".claude")));
    assert.equal(r.git("status", "--porcelain").stdout, "", "the main checkout stays clean");
    setFields(r.dir, ["item=Card payments [L]"]);
    assert.deepEqual(Object.keys(readState(r.dir)).sort(), ["item", "started", "updated"]);
    assert.throws(() => setFields(r.dir, ["colour=blue"]), /unknown field/);
    assert.throws(() => setFields(r.dir, ["stage=shipping"]), /unknown stage/);
    assert.throws(() => setFields(r.dir, ["oops"]), /not key=value/);
  } finally {
    clearState(r.dir);
    r.done();
  }
});

// One build at a time (2.29.12, run audit RA-7). Naming a second item used to answer START, and the first `--set item=` of that
// build then erased the open item's resume record: two builds ran in one folder and the first lost its place.
test("plan: start, resume the same item, never start a second item beside an open one, and run here when fresh context is off", () => {
  const r = repo();
  try {
    assert.deepEqual(plan(r.dir, "recipe search"), { action: "start", runIn: "conductor", other: null });
    setFields(r.dir, ["item=Recipe search [S] — find recipes by name", "stage=review"]);
    assert.equal(plan(r.dir, "the recipe search feature").action, "resume");
    assert.equal(plan(r.dir, "").action, "resume", "no feature named: resume what was cut off");
    const other = plan(r.dir, "card payments checkout");
    assert.equal(other.action, "busy", "a second item must not start while another is open");
    assert.match(other.other.item, /Recipe search/);
    assert.match(readState(r.dir).item, /Recipe search/, "asking never touches the open item's record");
    assert.equal(plan(r.dir, "recipe search", { freshContext: false }).runIn, "here");
    setFields(r.dir, ["stage=done"]);
    assert.equal(plan(r.dir, "recipe search").action, "start");
    assert.ok(sameItem("Recipe search [S]", "recipe search page") && !sameItem("Recipe search", "card payments"));
  } finally {
    clearState(r.dir);
    r.done();
  }
});

test("resume trusts git: uncommitted work in the worktree is shown, a missing branch makes the state stale", () => {
  const r = repo();
  const wt = join(dirname(r.dir), `${r.dir.split(/[\\/]/).pop()}-wt`);
  try {
    r.git("worktree", "add", "-q", "-b", "feature/search", wt);
    writeFileSync(join(wt, "search.js"), "half done\n");
    setFields(r.dir, ["item=Recipe search", "stage=build", "branch=feature/search", `worktree=${wt}`, "builder=sonnet", "question=Which sort order?"]);
    const brief = resumeBrief(r.dir);
    assert.match(brief, /Stage: build/);
    assert.match(brief, /Uncommitted in the worktree[\s\S]*search\.js/);
    assert.match(brief, /Waiting for the owner: Which sort order\?/);
    assert.match(brief, /Next: Message the builder/);
    assert.match(cutOffLine(r.dir), /^BUILD CUT OFF: "Recipe search" stopped at build \(waiting for the owner's answer\)/);
    r.git("worktree", "remove", "--force", wt);
    assert.match(resumeBrief(r.dir), /worktree is gone but the branch exists/);
    r.git("branch", "-D", "feature/search");
    assert.match(resumeBrief(r.dir), /^STALE: the branch "feature\/search"/);
    assert.equal(readState(r.dir), null, "a stale state is cleared");
    assert.equal(cutOffLine(r.dir), null);
  } finally {
    clearState(r.dir);
    rmSync(wt, { recursive: true, force: true });
    r.done();
  }
});

test("after the merge a deleted branch is expected, not stale", () => {
  const r = repo();
  try {
    setFields(r.dir, ["item=Recipe search", "stage=records", "branch=feature/gone", "lastGood=abc1234"]);
    const brief = resumeBrief(r.dir);
    assert.match(brief, /Stage: records/);
    assert.match(brief, /Next: Write the records/);
  } finally {
    clearState(r.dir);
    r.done();
  }
});

test("the command line: --plan prints one decision, a project switch keeps the old flow, --clear clears", () => {
  const r = repo();
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, "--project", r.dir, ...a], { encoding: "utf8", env: { ...process.env, KIT_DATA_DIR: data } });
  try {
    assert.match(run("--plan", "--feature", "recipe search").stdout, /^START — RUN IN conductor/);
    run("--set", "item=Recipe search", "stage=merge");
    assert.match(run("--plan", "--feature", "recipe search").stdout, /^RESUME at merge \("Recipe search"\) — RUN IN conductor/);
    run("--set", "branch=feature/search", "question=Which sort order?");
    const busy = run("--plan", "--feature", "dark mode");
    assert.equal(busy.status, 0);
    assert.match(busy.stdout, /^BUSY — "Recipe search" is still open at merge \(branch feature\/search, last step [^)]*ago\)/);
    assert.doesNotMatch(busy.stdout, /^(START|RESUME)/m, "one decision, and it is not to start");
    assert.match(busy.stdout, /--plan again without --feature/, "says how to finish the open one first");
    assert.match(busy.stdout, /Waiting for the owner: Which sort order\?/);
    assert.match(busy.stdout, /another session may be building it/, "its last step was seconds ago");
    assert.match(busy.stdout, /abandoned[^\n]*--clear/);
    assert.match(run("--plan", "--feature", "recipe search").stdout, /^RESUME at merge/, "the open item's record is untouched");
    mkdirSync(join(r.dir, ".claude"), { recursive: true });
    writeFileSync(join(r.dir, ".claude", "kit.json"), JSON.stringify({ freshContext: false }));
    assert.match(run("--plan").stdout, /RUN HERE/);
    assert.equal(run("--set", "stage=nowhere").status, 1);
    assert.match(run("--clear").stdout, /cleared/);
    assert.equal(readdirSync(join(data, "state")).length, 0);
  } finally {
    r.done();
  }
});

test("plan: a screen item in a project whose plan lists screens waits for DESIGN.md; other items and resumes do not", () => {
  const r = repo();
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, "--project", r.dir, ...a], { encoding: "utf8", env: { ...process.env, KIT_DATA_DIR: data } });
  try {
    mkdirSync(join(r.dir, ".claude"), { recursive: true });
    writeFileSync(join(r.dir, ".claude", "ui.json"), JSON.stringify({ screens: [], exceptions: [] }));
    assert.equal(plan(r.dir, "past calls screen").action, "start", "no screens planned: nothing to wait for");
    writeFileSync(join(r.dir, ".claude", "ui.json"), JSON.stringify({ screens: [{ path: "/calls", name: "Past calls" }, { path: "/settings", name: "Settings" }] }));
    assert.equal(plan(r.dir, "F-008: past calls list with search").action, "design", "names a planned screen");
    assert.equal(plan(r.dir, "Floating subtitle window").action, "design", "a screen word");
    assert.equal(plan(r.dir, "Speech engine runs offline in a worker").action, "start", "no screen in the item");
    assert.equal(plan(r.dir, "").action, "start", "no item named: nothing to judge");
    const out = run("--plan", "--feature", "Settings for the microphone");
    assert.equal(out.status, 0);
    assert.match(out.stdout, /^NEEDS DESIGN/);
    assert.doesNotMatch(out.stdout, /^(START|RESUME)/m, "one decision, and it is not to start");
    assert.match(out.stdout, /\/starter-kit:design/);
    assert.match(out.stdout, /three directions/);
    setFields(r.dir, ["item=Settings for the microphone", "stage=review"]);
    assert.equal(plan(r.dir, "Settings for the microphone").action, "resume", "a build already under way is not stopped");
    clearState(r.dir);
    writeFileSync(join(r.dir, "DESIGN.md"), "# Design\n");
    assert.equal(plan(r.dir, "Settings for the microphone").action, "start", "once DESIGN.md exists the item starts");
    rmSync(join(r.dir, "DESIGN.md"));
    writeFileSync(join(r.dir, ".claude", "ui.json"), "{ not json");
    assert.equal(plan(r.dir, "Settings screen").action, "start", "a broken ui.json never blocks");
  } finally {
    r.done();
  }
});
