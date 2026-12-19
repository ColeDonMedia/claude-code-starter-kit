// Tests for the command line of api-check.mjs: a base that does not exist must never report "no patterns found".
// Run: node --test plugins/starter-kit/scripts/api-check.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "api-check.mjs");
const git = (d, ...a) => spawnSync("git", ["-C", d, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" });

function repo() {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "api-")));
  git(d, "init", "-q");
  writeFileSync(join(d, "a.js"), "export const a = 1;\n");
  git(d, "add", ".");
  git(d, "commit", "-q", "-m", "first");
  return d;
}

test("a --base that does not exist is 'could not check' (exit 2), never a clean pass", () => {
  const d = repo();
  try {
    const r = spawnSync(process.execPath, [SCRIPT, "--project", d, "--base", "no-such-ref-xyz"], { encoding: "utf8" });
    const out = r.stdout + r.stderr;
    assert.equal(r.status, 2, out);
    assert.doesNotMatch(out, /No query-in-a-loop/i);
    assert.match(out, /no-such-ref-xyz/);
    assert.match(out, /not checked/i);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a --base given in a folder that is not a git project is 'could not check' too", () => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "api-")));
  try {
    const r = spawnSync(process.execPath, [SCRIPT, "--project", d, "--base", "main"], { encoding: "utf8" });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stdout, /not checked/i);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a real --base still checks the files changed since it", () => {
  const d = repo();
  try {
    writeFileSync(join(d, "b.js"), "async function f(ids) {\n  for (const id of ids) {\n    await db.users.findOne({ id });\n  }\n}\n");
    git(d, "add", "b.js");
    const r = spawnSync(process.execPath, [SCRIPT, "--project", d, "--base", "HEAD"], { encoding: "utf8" });
    assert.match(r.stdout, /b\.js/, r.stdout + r.stderr);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
