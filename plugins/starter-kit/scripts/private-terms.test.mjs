// Tests for private-terms.mjs, the one way the kit adds to the private-terms list the secret guard checks.
// Run: node --test plugins/starter-kit/scripts/private-terms.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPrivateTerms } from "./secret-scan.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "private-terms.mjs");

function box() {
  const dir = mkdtempSync(join(tmpdir(), "terms-"));
  const list = join(dir, "data", "private-terms.txt");
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: { ...process.env, KIT_PRIVATE_TERMS: list } });
  return { dir, list, run, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("adds terms to a new list, says how many, and never prints a term", () => {
  const b = box();
  try {
    const r = b.run("--add", "Northwind Media", "northwind-media.example");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /added 2/);
    assert.match(r.stdout, /2 terms/);
    assert.ok(!/Northwind/i.test(r.stdout + r.stderr), "a private term must never be echoed");
    const text = readFileSync(b.list, "utf8");
    assert.match(text, /^# /, "a new list starts with a note saying what it is");
    process.env.KIT_PRIVATE_TERMS = b.list;
    assert.deepEqual(loadPrivateTerms(), ["Northwind Media", "northwind-media.example"], "the secret guard reads exactly what was added");
  } finally {
    delete process.env.KIT_PRIVATE_TERMS;
    b.done();
  }
});

test("keeps what is there, skips repeats in any case, and refuses terms the guard would ignore or read as a note", () => {
  const b = box();
  try {
    b.run("--add", "Northwind Media");
    writeFileSync(b.list, `${readFileSync(b.list, "utf8")}# a note the owner wrote\nHand Added Client\n`);
    const r = b.run("--add", "NORTHWIND MEDIA", "ab", "#hashtag", "  Fabrikam Studio  ");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /added 1/);
    assert.match(r.stdout, /already/);
    assert.match(r.stdout, /too short/);
    assert.match(r.stdout, /starts with #/);
    const text = readFileSync(b.list, "utf8");
    assert.match(text, /# a note the owner wrote\nHand Added Client\n/, "the owner's own lines and notes are kept");
    assert.match(text, /\nFabrikam Studio\n$/, "a term is stored trimmed");
    assert.equal((text.match(/northwind media/gi) ?? []).length, 1);
  } finally {
    b.done();
  }
});

test("adds a readme-ok term, judging the name after the marker, and never loosens a plain entry", () => {
  const b = box();
  try {
    b.run("--add", "Fabrikam Studio");
    const r = b.run("--add", "readme-ok:Northwind Media", "readme-ok:  northwind media ", "readme-ok: ab", "readme-ok: #x", "readme-ok: Fabrikam Studio");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /added 2/);
    assert.match(r.stdout, /already/);
    assert.match(r.stdout, /too short/);
    assert.match(r.stdout, /starts with #/);
    assert.ok(!/Northwind|Fabrikam/i.test(r.stdout));
    const lines = readFileSync(b.list, "utf8").split("\n");
    assert.ok(lines.includes("readme-ok: Northwind Media"), "stored in one spelling");
    assert.ok(lines.includes("Fabrikam Studio"), "the plain entry stays, so that name is still blocked in READMEs");
  } finally {
    b.done();
  }
});

test("there is no way to remove a term: anything but --add or --status changes nothing", () => {
  const b = box();
  try {
    b.run("--add", "Northwind Media");
    const before = readFileSync(b.list, "utf8");
    for (const args of [["--remove", "Northwind Media"], ["--clear"], [], ["--add"], ["Northwind Media"]]) {
      const r = b.run(...args);
      assert.equal(r.status, 2, `${args.join(" ")} should be a usage error`);
      assert.equal(readFileSync(b.list, "utf8"), before, `${args.join(" ")} changed the list`);
    }
  } finally {
    b.done();
  }
});

test("--status says whether the list is set up, without showing it", () => {
  const b = box();
  try {
    const none = b.run("--status");
    assert.equal(none.status, 1);
    assert.match(none.stdout, /NO LIST/);
    assert.ok(!existsSync(b.list), "--status never creates the list");
    b.run("--add", "Northwind Media", "Fabrikam Studio");
    const some = b.run("--status");
    assert.equal(some.status, 0);
    assert.match(some.stdout, /2 terms/);
    assert.ok(!/Northwind|Fabrikam/i.test(some.stdout));
    writeFileSync(b.list, "# only notes\n");
    const empty = b.run("--status");
    assert.equal(empty.status, 1, "a list with only notes protects nothing");
    assert.match(empty.stdout, /NO LIST|no terms/i);
  } finally {
    b.done();
  }
});
