// Tests for section.mjs: one section of a long record file, with its line range, so a session reads a part instead of the whole.
// Run: node --test plugins/starter-kit/scripts/section.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { listSections, findSection } from "./section.mjs";

const SCRIPT = fileURLToPath(new URL("./section.mjs", import.meta.url));
const DOC = [
  "# Roadmap", // 1
  "Intro line.", // 2
  "## Milestone 1 — Accounts", // 3
  "- [x] Sign in (merged abc1234)", // 4
  "### Notes", // 5
  "A note.", // 6
  "## Milestone 2 — Library", // 7
  "```md", // 8
  "## not a heading, inside a fence", // 9
  "```", // 10
  "- [ ] Import", // 11
  "## Milestone 3 — Library sync", // 12
  "- [ ] Sync", // 13
].join("\n");

test("every heading is listed with its line range; a section runs to the next heading of the same or a higher level", () => {
  const s = listSections(DOC);
  assert.deepEqual(
    s.map((x) => [x.level, x.title, x.start, x.end]),
    [
      [1, "Roadmap", 1, 13],
      [2, "Milestone 1 — Accounts", 3, 6],
      [3, "Notes", 5, 6],
      [2, "Milestone 2 — Library", 7, 11],
      [2, "Milestone 3 — Library sync", 12, 13],
    ],
  );
  assert.ok(s[1].words > 0);
});

test("a heading inside a code fence is not a section", () => {
  assert.ok(!listSections(DOC).some((x) => /inside a fence/.test(x.title)));
});

test("a section is found by its exact title (any case) first, then by a unique part of it; several matches are reported, not guessed", () => {
  assert.equal(findSection(DOC, "milestone 2 — library").section.start, 7);
  const amb = findSection(DOC, "Library");
  assert.equal(amb.section, null);
  assert.deepEqual(amb.matches.map((x) => x.start), [7, 12]);
  assert.equal(findSection(DOC, "Milestone 2 — Library").section.start, 7);
  assert.equal(findSection(DOC, "Accounts").section.start, 3);
  assert.equal(findSection(DOC, "nothing like this").section, null);
  assert.deepEqual(findSection(DOC, "nothing like this").matches, []);
});

test("command line: the list, one section with its line range, exit 1 when not found or ambiguous", () => {
  const dir = mkdtempSync(join(tmpdir(), "section-"));
  try {
    const f = join(dir, "ROADMAP.md");
    writeFileSync(f, DOC);
    const run = (...a) => spawnSync(process.execPath, [SCRIPT, "--file", f, ...a], { encoding: "utf8" });
    const list = run();
    assert.equal(list.status, 0);
    assert.match(list.stdout, /lines 7-11 .*## Milestone 2 — Library/);
    const one = run("--heading", "Accounts");
    assert.equal(one.status, 0);
    assert.match(one.stdout, /^ROADMAP\.md lines 3-6/);
    assert.match(one.stdout, /Sign in \(merged abc1234\)/);
    assert.doesNotMatch(one.stdout, /Import/);
    const amb = run("--heading", "Library");
    assert.equal(amb.status, 1);
    assert.match(amb.stdout, /2 sections match/);
    assert.equal(run("--heading", "zzz").status, 1);
    assert.equal(spawnSync(process.execPath, [SCRIPT, "--file", join(dir, "missing.md")], { encoding: "utf8" }).status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
