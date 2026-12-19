// Test guard: tests deleted, cut down or weakened so a change "passes". Making the tests pass is the signal every check in the kit
// stops on, and AI agents have been measured editing tests, hard-coding answers and deleting checks to get it (METR 2025,
// EvilGenie 2025). An owner who is not a programmer cannot tell a weakened test from a real fix, so this compares every test file
// that existed at a base commit with how it is now (committed or not):
//   BLOCKING  a test file is gone; a test file has fewer tests, or fewer assertions (a commented-out check counts as gone).
//   CHECK     an assertion was changed (what a test expects is different now); a strict check was swapped for a weak one
//             (toBe -> toBeTruthy, assertEqual -> assertTrue); a removal declared in a commit message (see below).
// A deliberate removal (a feature the owner dropped) is declared in a commit message in the range, one line per file:
//   Test-removed: <path>: <why>
// It is then listed for the reviewer and the owner instead of blocking. With --red <commit> (the builder's commit of its failing
// tests), the tests it wrote are compared too, so it cannot cut them down after writing them. New tests are never flagged.
//   node test-guard.mjs --project <dir> --base <commit> [--red <commit>] [--json]   exit 0 nothing blocks, 1 blocks, 2 bad usage
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isTestFile } from "./code-index.mjs";

const CASE = /^\s*(it|test|specify|scenario)(\.(each|concurrent|serial)\b[^(]*\([^)]*\))?\s*\(|^\s*(async\s+)?def\s+test\w*\s*\(|^\s*func\s+Test\w*\s*\(|#\[(tokio::)?test\]|@Test\b|^\s*(it|test)\s+["'`]/;
const ASSERT = /\bexpect\s*\(|\bassert\b|\bassert[A-Z_]\w*!?\s*\(|\.should\b|\bt\.(Error|Errorf|Fatal|Fatalf|Fail|FailNow)\b|\brequire\.[A-Z]\w*\(|\bXCTAssert\w*\(/;
const WEAK = /\.toBeTruthy\(|\.toBeDefined\(|expect\.anything\(|\.not\.toBeNull\(|\.not\.toBeUndefined\(|\bassertTrue\(|\bassertIsNotNone\(|\bassert\.ok\(|\.toBeGreaterThan\(0\)|\.toHaveBeenCalled\(\)/;
const STRICT = /\.to(Be|Equal|StrictEqual|Match|MatchObject|Throw|HaveBeenCalledWith|HaveLength|ContainEqual)\(|assertEqual|assertRaises|assert\.(equal|strictEqual|deepEqual|deepStrictEqual|match|throws|rejects)\(|assert_eq!|\bassert\s+.+==/;
const COMMENT = /^\s*(\/\/|#|\/\*|\*|--)/;

const git = (project, ...a) => spawnSync("git", ["-C", project, ...a], { encoding: "utf8", maxBuffer: 1 << 28 });
// Block comments that start a line are cut out first (a commented-out test needs no leading star on its inner lines). An unclosed
// one runs to the end of the file.
const BLOCK_COMMENT = /^[ \t]*\/\*[\s\S]*?(?:\*\/|(?![\s\S]))/gm;
const live = (text) => String(text).replace(BLOCK_COMMENT, "").split(/\r?\n/).filter((l) => l.trim() && !COMMENT.test(l));
// A test switched off without being deleted.
const SKIP = /\b(describe|it|test|context|suite|specify)\.(skip|todo|fixme)\b|\b(xit|xdescribe|xtest|xcontext)\s*\(|@pytest\.mark\.(skip|xfail)\b|\bpytest\.skip\s*\(|@unittest\.skip\w*\b|\bt\.Skip(f|Now)?\s*\(|@Disabled\b|#\[ignore\b/;
const count = (lines, re) => lines.filter((l) => re.test(l)).length;
// Lines in `a` that are not in `b` (each copy counted once).
function minus(a, b) {
  const left = new Map();
  for (const l of b) left.set(l.trim(), (left.get(l.trim()) ?? 0) + 1);
  return a.filter((l) => {
    const n = left.get(l.trim()) ?? 0;
    if (n) left.set(l.trim(), n - 1);
    return !n;
  });
}

// `Test-removed: <path>: <why>` lines in the commit messages from `from` to HEAD.
function declarations(project, from) {
  const out = new Map();
  for (const m of (git(project, "log", "--format=%B", `${from}..HEAD`).stdout ?? "").matchAll(/^Test-removed:\s*(\S+?):\s*(.+)$/gm)) out.set(m[1].replace(/\\/g, "/"), m[2].trim());
  return out;
}

function compare(project, ref, when) {
  // Compare with where this work branched off, not with the other branch's tip: a test added there since then is not a test this
  // work deleted. (If git cannot find a common point, the ref itself is used.)
  const mb = git(project, "merge-base", ref, "HEAD");
  const from = mb.status === 0 && mb.stdout.trim() ? mb.stdout.trim() : ref;
  const r = git(project, "diff", "--name-status", "-M", "--no-color", from, "--");
  if (r.status !== 0) throw new Error(`git diff ${from} failed: ${r.stderr.trim()}`);
  const declared = declarations(project, from);
  const found = [];
  for (const row of r.stdout.split("\n").filter(Boolean)) {
    const [status, oldPath, newPath = oldPath] = row.split("\t");
    if (!isTestFile(oldPath) || status.startsWith("A")) continue;
    const push = (level, kind, text) => found.push({ level, kind, file: oldPath, text: `${oldPath}${when}: ${text}` });
    const gone = status === "D" || !existsSync(join(project, newPath));
    const before = live(git(project, "show", `${from}:${oldPath}`).stdout ?? "");
    const after = gone ? [] : live(readFileSync(join(project, newPath), "utf8"));
    const problems = [];
    if (gone) problems.push(["TEST DELETED", "this test file was deleted"]);
    else {
      const [c0, c1, a0, a1] = [count(before, CASE), count(after, CASE), count(before, ASSERT), count(after, ASSERT)];
      if (c1 < c0) problems.push(["FEWER TESTS", `it had ${c0} tests and now has ${c1}`]);
      if (a1 < a0) problems.push(["FEWER ASSERTIONS", `it had ${a0} assertions and now has ${a1}`]);
      const skipped = minus(after, before).filter((l) => SKIP.test(l));
      if (skipped.length) problems.push(["TEST SKIPPED", `${skipped.length} test(s) were switched off (${skipped[0].trim().slice(0, 60)}); a skipped test proves nothing`]);
    }
    if (problems.length) {
      const why = declared.get(oldPath);
      if (why) {
        push("check", "DECLARED REMOVAL", `${problems.map((p) => p[1]).join("; ")}, declared in a commit message: "${why}". Check the reason holds and tell the owner.`);
        found[found.length - 1].why = why;
      }
      else for (const [kind, text] of problems) push("block", kind, `${text}. Tests are what prove the app works: put them back, or if the owner agreed to drop them, declare it in a commit message line "Test-removed: ${oldPath}: <why>".`);
      continue;
    }
    const removed = minus(before, after).filter((l) => ASSERT.test(l));
    if (!removed.length) continue;
    const added = minus(after, before).filter((l) => ASSERT.test(l));
    if (removed.some((l) => STRICT.test(l)) && added.some((l) => WEAK.test(l)))
      push("check", "WEAKER CHECK", `a precise check was replaced by a loose one (${added.find((l) => WEAK.test(l)).trim().slice(0, 80)}). A loose check passes for wrong answers too: restore the precise one unless the brief changed what is right.`);
    else push("check", "CHANGED EXPECTATION", `${removed.length} assertion(s) now expect something different (was: ${removed[0].trim().slice(0, 80)}). Confirm the brief changed what is right, not that the test was bent to fit the code.`);
  }
  return found;
}

export function run(project, { base, red } = {}) {
  project = resolve(project);
  const seen = new Set();
  const all = [...compare(project, base, ""), ...(red ? compare(project, red, " (since the failing tests were written)") : [])].filter((f) => !seen.has(`${f.file}:${f.kind}`) && seen.add(`${f.file}:${f.kind}`));
  return {
    blocking: all.filter((f) => f.level === "block").map(({ kind, text }) => ({ kind, text })),
    checks: all.filter((f) => f.level === "check").map(({ kind, text }) => ({ kind, text })),
    // removals the builder declared itself: the owner is the only one who can accept them, so they are shown on their own
    declared: all.filter((f) => f.kind === "DECLARED REMOVAL").map(({ file, why }) => ({ file, why })),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  const val = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  if (!val("--base")) {
    console.log("Use: node test-guard.mjs --project <dir> --base <commit> [--red <commit>] [--json]");
    process.exit(2);
  }
  let r;
  try {
    r = run(val("--project") ?? ".", { base: val("--base"), red: val("--red") });
  } catch (e) {
    console.log(`test-guard could not read the change: ${String(e?.message ?? e).split("\n")[0]}`);
    process.exitCode = 2;
  }
  if (r && a.includes("--json")) console.log(JSON.stringify(r));
  else if (r) {
    if (r.declared.length) {
      console.log("TESTS REMOVED ON THE BUILDER'S OWN SAY-SO (the owner must confirm each one before shipping):");
      for (const d of r.declared) console.log(`  - ${d.file}: ${d.why}`);
    }
    for (const b of r.blocking) console.log(`BLOCKING ${b.kind}: ${b.text}`);
    for (const c of r.checks) console.log(`CHECK ${c.kind}: ${c.text}`);
    if (!r.blocking.length && !r.checks.length) console.log("OK: no test was deleted, cut down or changed.");
  }
  if (r) process.exitCode = r.blocking.length ? 1 : 0;
}
