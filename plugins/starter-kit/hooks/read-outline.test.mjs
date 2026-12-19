// Tests for read-outline.mjs (a kit builder or conductor that opens a long file whole gets its outline instead) and for the
// builder's start note in subagent-start.mjs. Run: node --test hooks/read-outline.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const hook = (name) => fileURLToPath(new URL(name, import.meta.url));
const run = (name, input) => spawnSync(process.execPath, [hook(name)], { input: JSON.stringify(input), encoding: "utf8" });
const read = (dir, agent, tool_input) => run("read-outline.mjs", { hook_event_name: "PreToolUse", tool_name: "Read", cwd: dir, agent_type: agent, tool_input });
const reason = (r) => JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason;

function project() {
  const dir = mkdtempSync(join(tmpdir(), "outline-"));
  const filler = Array.from({ length: 700 }, (_, i) => `  const value${i} = compute(${i}); // filler line to make the file long`);
  writeFileSync(join(dir, "big.js"), ["export function first(a) {", ...filler.slice(0, 350), "}", "export function second(b) {", ...filler.slice(350), "}"].join("\n"));
  writeFileSync(join(dir, "small.js"), "export function tiny() {}\n");
  writeFileSync(join(dir, "PROJECT.md"), ["# Project", "## Stack", ...Array(400).fill("Node and SQLite, with a long explanation that fills the line."), "## Rules", ...Array(400).fill("Every query names its owner, and here is why at length.")].join("\n"));
  writeFileSync(join(dir, "long.txt"), Array(900).fill("a line of plain text with no structure at all in it").join("\n"));
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("a builder that opens a long code file whole gets its outline with line numbers, and how to read all of it", () => {
  const p = project();
  try {
    const r = read(p.dir, "starter-kit:implementer", { file_path: join(p.dir, "big.js") });
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "deny");
    const why = reason(r);
    assert.match(why, /704 lines/);
    assert.match(why, /first.*line 1\b/);
    assert.match(why, /second.*line 353\b/);
    assert.match(why, /offset/);
    assert.match(why, /limit: 704/, "it says how to read the whole file when that is really needed");
    assert.equal(read(p.dir, "starter-kit:conductor", { file_path: join(p.dir, "big.js") }).stdout === "", false, "the conductor gets the same answer");
  } finally {
    p.done();
  }
});

test("a long Markdown record is outlined by its headings", () => {
  const p = project();
  try {
    const why = reason(read(p.dir, "starter-kit:implementer", { file_path: join(p.dir, "PROJECT.md") }));
    assert.match(why, /Stack.*lines 2-402/);
    assert.match(why, /Rules.*lines 403-803/);
  } finally {
    p.done();
  }
});

test("nothing is held back when a range is named, the file is short, it is not there, or it has no outline", () => {
  const p = project();
  try {
    const big = join(p.dir, "big.js");
    assert.equal(read(p.dir, "starter-kit:implementer", { file_path: big, offset: 1, limit: 704 }).stdout, "", "a range, even the whole file");
    assert.equal(read(p.dir, "starter-kit:implementer", { file_path: big, limit: 50 }).stdout, "");
    assert.equal(read(p.dir, "starter-kit:implementer", { file_path: join(p.dir, "small.js") }).stdout, "");
    assert.equal(read(p.dir, "starter-kit:implementer", { file_path: join(p.dir, "missing.js") }).stdout, "");
    assert.equal(read(p.dir, "starter-kit:implementer", { file_path: join(p.dir, "long.txt") }).stdout, "", "no outline to give: let the read through");
    assert.equal(read(p.dir, "starter-kit:implementer", { file_path: join(p.dir, "shot.png") }).stdout, "");
    assert.equal(run("read-outline.mjs", "not json").status, 0, "a broken input never blocks a read");
  } finally {
    p.done();
  }
});

test("only the kit's builder and conductor are steered: the owner's own session and every reviewer read as before", () => {
  const p = project();
  try {
    const big = join(p.dir, "big.js");
    for (const agent of [undefined, "general-purpose", "starter-kit:reviewer", "starter-kit:challenger", "starter-kit:security-reviewer", "starter-kit:scout"]) {
      assert.equal(read(p.dir, agent, { file_path: big }).stdout, "", `${agent} must not be steered`);
    }
  } finally {
    p.done();
  }
});

test("the builder's start note names the range rule and the one-command commit; other agents get only the scripts folder", () => {
  const p = project();
  try {
    const note = (agent) => JSON.parse(run("subagent-start.mjs", { hook_event_name: "SubagentStart", agent_type: agent, cwd: p.dir }).stdout).hookSpecificOutput.additionalContext;
    const builder = note("starter-kit:implementer");
    assert.match(builder, /KIT SCRIPTS/);
    assert.match(builder, /offset and limit/);
    assert.match(builder, /git add <files> && git commit -m/);
    assert.doesNotMatch(builder, /git add -A|git add \./, "never stage everything");
    assert.ok(builder.split(/\s+/).length <= 300, "the note is read by every builder: keep it short");
    assert.match(builder, /never `cat`, `sed -n`, `head` or `grep` in the shell/);
    assert.match(builder, /No heredocs/);
    // 2.48.0: a follow-up builder is told to work in the first builder's worktree (fix-round.mjs); the note must not forbid it.
    assert.doesNotMatch(builder, /no `cd` to another folder/);
    assert.match(builder, /follow-up round, the one the brief names/);
    assert.match(builder, /Before you hand back, read your own diff/);
    assert.match(builder, /SHORT REPORT/);
    assert.doesNotMatch(builder, /FEWER TURNS|TESTS ONCE/, "the builder's own list already covers lookups, and it does not review");
    for (const judge of ["reviewer", "challenger", "security-reviewer", "ui-reviewer"]) {
      const n = note(`starter-kit:${judge}`);
      assert.match(n, /FEWER TURNS/, judge);
      assert.match(n, /SHORT REPORT/, judge);
      assert.match(n, /test-once\.mjs" --project <worktree> -- <test command>/, judge);
      assert.ok(n.split(/\s+/).length <= 170, `${judge}: keep it short`);
    }
    for (const quiet of ["scout", "researcher", "conductor"]) assert.doesNotMatch(note(`starter-kit:${quiet}`), /FEWER TURNS|SHORT REPORT|TESTS ONCE/, quiet);
    assert.doesNotMatch(note("starter-kit:reviewer"), /git add/);
  } finally {
    p.done();
  }
});
