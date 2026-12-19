// Tests for the command line of desktop-check.mjs: a check that could not run must never say "Within budget".
// Run: node --test plugins/starter-kit/scripts/desktop-check.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "desktop-check.mjs");
const run = (args) => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "desk-")));
  try {
    const r = spawnSync(process.execPath, [SCRIPT, "--project", d, ...args], { encoding: "utf8" });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};

test("a command that cannot start is a failure with a plain reason, never 'Within budget'", () => {
  const r = run(["--until-exit", "--cmd", "nosuchcommand_xyz"]);
  assert.equal(r.status, 1, r.out);
  assert.doesNotMatch(r.out, /Within budget/);
  assert.match(r.out, /command (failed|could not)/i);
  assert.match(r.out, /nothing was timed|not (be )?timed/i);
});

test("a command that runs and exits 0 is still timed and passes", () => {
  const r = run(["--until-exit", "--cmd", 'node -e "0"', "--max-start-ms", "20000"]);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Within budget/);
});

test("a budget that is not a number is refused, not turned into NaN", () => {
  for (const bad of ["1kb", "abc", "-5", ""]) {
    const r = run(["--until-exit", "--cmd", 'node -e "0"', "--max-start-ms", bad]);
    assert.equal(r.status, 64, `${JSON.stringify(bad)}: ${r.out}`);
    assert.doesNotMatch(r.out, /Within budget/);
    assert.match(r.out, /--max-start-ms/);
    assert.match(r.out, /must be a number/);
  }
});
