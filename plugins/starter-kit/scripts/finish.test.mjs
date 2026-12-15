// finish.mjs: the script-run tail of a merged feature. Run: node --test plugins/starter-kit/scripts/finish.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { plan } from "./finish.mjs";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "finish.mjs");
function repo() {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "finish-")));
  const g = (...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: d, encoding: "utf8" });
  g("init", "-q", "-b", "main");
  writeFileSync(join(d, "a.txt"), "a\n");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  return { d, g, done: () => rmSync(d, { recursive: true, force: true }) };
}
const run = (d, ...x) => spawnSync(process.execPath, [CLI, "--project", d, ...x], { encoding: "utf8" });

test("plan: always the checks; schema and package guides only when their files changed; gaps only for a named feature", () => {
  const names = (files, feature) => plan(files, feature).map((s) => s.name);
  assert.deepEqual(names([], null), ["cleanup", "roadmap", "notes", "checkpoint", "status"]);
  assert.ok(names([], "F-001").includes("gaps"));
  assert.ok(names(["db/migrations/001.sql"], null).includes("schema"));
  assert.ok(names(["package.json"], null).includes("guides"));
  assert.ok(names(["apps/web/package.json"], null).includes("guides"));
  assert.ok(!names(["src/a.js"], null).includes("schema"));
});

test("a project with no records is all clear and prints the progress line", () => {
  const r = repo();
  try {
    const out = run(r.d);
    assert.equal(out.status, 0, out.stdout + out.stderr);
    assert.match(out.stdout, /All clear/);
    assert.match(out.stdout, /PROGRESS/);
  } finally { r.done(); }
});

test("a ticked feature with a merge commit that does not exist needs attention, with the roadmap's own words", () => {
  const r = repo();
  try {
    writeFileSync(join(r.d, "ROADMAP.md"), "# Roadmap\n- [x] Sign in — accounts (merged deadbee)\n  - [x] A visitor can sign up → test: test/auth.test.js::signs up\n");
    r.g("add", "-A");
    r.g("commit", "-q", "-m", "records");
    const out = run(r.d);
    assert.equal(out.status, 1, out.stdout + out.stderr);
    assert.match(out.stdout, /ATTENTION: roadmap/);
    assert.match(out.stdout, /unproven claim/);
    const j = JSON.parse(run(r.d, "--json").stdout);
    assert.deepEqual(j.attention, ["roadmap"]);
  } finally { r.done(); }
});

test("bad usage exits 2", () => {
  assert.equal(spawnSync(process.execPath, [CLI], { encoding: "utf8" }).status, 2);
});
