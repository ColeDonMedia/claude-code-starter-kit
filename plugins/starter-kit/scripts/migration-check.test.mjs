// Tests for the command line of migration-check.mjs: a base that does not exist must never report "clean".
// Run: node --test plugins/starter-kit/scripts/migration-check.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "migration-check.mjs");
const git = (d, ...a) => spawnSync("git", ["-C", d, "-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" });

function repo() {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "mig-")));
  git(d, "init", "-q");
  mkdirSync(join(d, "migrations"));
  writeFileSync(join(d, "migrations", "001.sql"), "DROP TABLE users;\n");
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
    assert.doesNotMatch(out, /nothing risky|No migration files/i);
    assert.match(out, /no-such-ref-xyz/);
    assert.match(out, /not checked/i);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a --base given in a folder that is not a git project is 'could not check' too", () => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "mig-")));
  try {
    const r = spawnSync(process.execPath, [SCRIPT, "--project", d, "--base", "main"], { encoding: "utf8" });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stdout, /not checked/i);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("a real --base still checks the migrations changed since it", () => {
  const d = repo();
  try {
    mkdirSync(join(d, "migrations"), { recursive: true });
    writeFileSync(join(d, "migrations", "002.sql"), "DROP TABLE orders;\n");
    const r = spawnSync(process.execPath, [SCRIPT, "--project", d, "--base", "HEAD"], { encoding: "utf8" });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /002\.sql/);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
