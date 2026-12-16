// Tests for test-once.mjs. Run from the repo root:  node --test plugins/starter-kit/scripts
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "./test-once.mjs";

function repo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "kit-once-")));
  const git = (...a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  git("config", "commit.gpgsign", "false");
  writeFileSync(join(dir, "a.txt"), "one\n");
  git("add", "a.txt");
  git("commit", "-q", "-m", "one");
  return { dir, git, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const runner = (status = 0) => {
  const r = async () => (r.calls++, { status, stdout: `ran ${r.calls}\n`, stderr: "" });
  r.calls = 0;
  return r;
};

test("the same command at the same clean commit runs once, and the second answer says so", async () => {
  const s = repo();
  try {
    const run = runner();
    const a = await once(s.dir, "npm test", { run });
    const b = await once(s.dir, "npm test", { run });
    assert.equal(run.calls, 1);
    assert.equal(a.reused, false);
    assert.equal(b.reused, true);
    assert.equal(b.status, 0);
    assert.match(b.text, /ALREADY RUN at this exact commit/);
    assert.match(b.text, /ran 1/, "it shows the real output of the run it reuses");
  } finally {
    s.done();
  }
});

test("a new commit, another command, unsaved changes or --fresh all run it again", async () => {
  const s = repo();
  try {
    const run = runner();
    await once(s.dir, "npm test", { run });
    await once(s.dir, "npm run lint", { run });
    assert.equal(run.calls, 2, "another command");
    await once(s.dir, "npm test", { run, fresh: true });
    assert.equal(run.calls, 3, "--fresh");
    writeFileSync(join(s.dir, "a.txt"), "two\n");
    const dirty = await once(s.dir, "npm test", { run });
    assert.equal(run.calls, 4, "unsaved changes");
    assert.equal(dirty.reused, false);
    s.git("commit", "-q", "-am", "two");
    await once(s.dir, "npm test", { run });
    assert.equal(run.calls, 5, "a new commit");
    const again = await once(s.dir, "npm test", { run });
    assert.equal(run.calls, 5);
    assert.equal(again.reused, true);
  } finally {
    s.done();
  }
});

test("a failing run is remembered with its exit code, and a run that changed files is not remembered", async () => {
  const s = repo();
  try {
    const fail = runner(1);
    await once(s.dir, "npm test", { run: fail });
    const b = await once(s.dir, "npm test", { run: fail });
    assert.equal(b.reused, true);
    assert.equal(b.status, 1);
    const messy = async () => (messy.calls++, writeFileSync(join(s.dir, "a.txt"), `x${messy.calls}\n`), { status: 0, stdout: "", stderr: "" });
    messy.calls = 0;
    await once(s.dir, "npm run build", { run: messy });
    s.git("checkout", "-q", "--", "a.txt");
    await once(s.dir, "npm run build", { run: messy });
    assert.equal(messy.calls, 2);
  } finally {
    s.done();
  }
});

test("outside a git project it just runs", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "kit-once-n-")));
  try {
    const run = runner();
    await once(dir, "npm test", { run });
    const b = await once(dir, "npm test", { run });
    assert.equal(run.calls, 2);
    assert.equal(b.reused, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
