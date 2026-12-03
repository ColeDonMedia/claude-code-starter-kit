// Feature boundaries: the "## Boundaries" list in PROJECT.md checked against the real import graph.
// Run: node --test plugins/starter-kit/scripts/bounds-check.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildIndex } from "./code-index.mjs";
import { parseBoundaries, checkBoundaries, suggestBoundaries } from "./bounds-check.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "bounds-check.mjs");

function proj(files = {}, { git = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "bounds-"));
  const store = mkdtempSync(join(tmpdir(), "boundsidx-"));
  process.env.STARTER_KIT_INDEX_DIR = store;
  const put = (p, s) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), s); };
  for (const [p, s] of Object.entries(files)) put(p, s);
  if (git) spawnSync("git", ["-C", dir, "init", "-q"]);
  return { dir, put, done: () => { rmSync(dir, { recursive: true, force: true }); rmSync(store, { recursive: true, force: true }); } };
}
const cli = (dir, ...args) => spawnSync(process.execPath, [SCRIPT, "--project", dir, ...args], { encoding: "utf8", env: process.env });
const boundaries = (...lines) => `# Project\n\n## Boundaries\n\n${lines.join("\n")}\n\n## Other\n- src/zzz/ may use: nothing\n`;
const imp = (...paths) => paths.map((p) => `import x${Math.abs(p.length * 7 + p.charCodeAt(p.length - 4))} from "${p}";`).join("\n") + "\nexport const v = 1;\n";

// A small project: billing owns invoices, lib is shared, web is a screen.
function shop(extra = {}) {
  return {
    "src/billing/invoice.js": imp("../lib/money.js", "./tax.js", "../db/invoices.js"),
    "src/billing/tax.js": "export const t = 1;\n",
    "src/lib/money.js": "export const m = 1;\n",
    "src/db/invoices.js": "export const i = 1;\n",
    "src/db/users.js": "export const u = 1;\n",
    "src/web/page.js": imp("../billing/invoice.js"),
    ...extra,
  };
}
const check = (p, lines, opts) => {
  const { index } = buildIndex(p.dir);
  return checkBoundaries(index, parseBoundaries(boundaries(...lines)).rules, opts);
};

test("parse: both forms, backticks, reasons after a dash, nothing, and unread lines", () => {
  const r = parseBoundaries(boundaries(
    "- `src/billing/` may use: `src/lib/`, src/db/invoices.ts — billing talks to the ledger",
    "- src/db/invoices.ts only used by: src/billing/ – billing owns invoices",
    "- src/web/ may use: nothing",
    "- src/oops/ may uze: src/lib/",
    "Some prose that is not a rule.",
  ));
  assert.equal(r.rules.length, 3);
  assert.deepEqual(r.rules[0], { kind: "mayUse", subject: "src/billing/", paths: ["src/lib/", "src/db/invoices.ts"], line: r.rules[0].line });
  assert.equal(r.rules[1].kind, "onlyUsedBy");
  assert.deepEqual(r.rules[1].paths, ["src/billing/"]);
  assert.deepEqual(r.rules[2].paths, []);
  assert.deepEqual(r.unread, ["- src/oops/ may uze: src/lib/"]);
  assert.equal(r.declared, true);
  assert.equal(parseBoundaries("# P\n").declared, false);
});

test("may use: allowed imports pass, anything else is BROKEN", () => {
  const p = proj(shop());
  try {
    const ok = check(p, ["- src/billing/ may use: src/lib/, src/db/"]);
    assert.deepEqual(ok.broken, []);
    const bad = check(p, ["- src/billing/ may use: src/lib/"]);
    assert.equal(bad.broken.length, 1);
    assert.equal(bad.broken[0].file, "src/billing/invoice.js");
    assert.equal(bad.broken[0].dep, "src/db/invoices.js");
    assert.match(bad.broken[0].message, /^BROKEN src\/billing\/invoice\.js imports src\/db\/invoices\.js: ".*" does not allow it$/);
  } finally { p.done(); }
});

test("may use: nothing means only itself", () => {
  const p = proj(shop());
  try {
    const r = check(p, ["- src/billing/ may use: nothing"]);
    assert.deepEqual(r.broken.map((b) => b.dep).sort(), ["src/db/invoices.js", "src/lib/money.js"]);
  } finally { p.done(); }
});

test("only used by: an outside importer is BROKEN, an owner is not", () => {
  const p = proj(shop({ "src/web/other.js": imp("../db/invoices.js") }));
  try {
    const r = check(p, ["- src/db/invoices.js only used by: src/billing/ — billing owns invoices"]);
    assert.deepEqual(r.broken.map((b) => [b.file, b.dep]), [["src/web/other.js", "src/db/invoices.js"]]);
    assert.match(r.broken[0].message, /does not allow it$/);
  } finally { p.done(); }
});

test("the longest matching subject wins", () => {
  const p = proj(shop({ "src/billing/deep/a.js": imp("../../lib/money.js", "../tax.js") }));
  try {
    const broad = check(p, ["- src/billing/ may use: nothing"]);
    assert.ok(broad.broken.some((b) => b.file === "src/billing/deep/a.js" && b.dep === "src/lib/money.js"));
    const both = check(p, ["- src/billing/ may use: nothing", "- src/billing/deep/ may use: src/lib/"]);
    // The deeper rule governs deep/a.js: money.js is now allowed, tax.js (outside deep/, not listed) is not.
    assert.deepEqual(both.broken.filter((b) => b.file === "src/billing/deep/a.js").map((b) => b.dep), ["src/billing/tax.js"]);
    // Other billing files still follow the broad rule.
    assert.ok(both.broken.some((b) => b.file === "src/billing/invoice.js"));
  } finally { p.done(); }
});

test("path matching: a folder prefix, an exact file, and a name without a slash that is a folder", () => {
  const p = proj(shop());
  try {
    assert.deepEqual(check(p, ["- src/billing/ may use: src/lib/money.js, src/db/invoices.js"]).broken, []);
    assert.deepEqual(check(p, ["- src/billing may use: src/lib, src/db"]).broken, [], "no trailing slash on a folder");
    const exactOnly = check(p, ["- src/billing/ may use: src/lib/money.js"]);
    assert.deepEqual(exactOnly.broken.map((b) => b.dep), ["src/db/invoices.js"]);
    // "src/lib" must not match "src/library/..."
    const q = proj({ "src/a/x.js": imp("../library/y.js"), "src/library/y.js": "export const y = 1;\n", "src/lib/z.js": "export const z = 1;\n" });
    try {
      assert.equal(check(q, ["- src/a/ may use: src/lib"]).broken.length, 1);
    } finally { q.done(); }
  } finally { p.done(); }
});

test("test files are never checked as importers", () => {
  const p = proj(shop({ "src/billing/invoice.test.js": imp("../web/page.js", "../db/users.js") }));
  try {
    const r = check(p, ["- src/billing/ may use: src/lib/, src/db/invoices.js"]);
    assert.deepEqual(r.broken, []);
  } finally { p.done(); }
});

test("STALE: a subject or listed path that matches no file", () => {
  const p = proj(shop());
  try {
    const r = check(p, ["- src/billing/ may use: src/lib/, src/gone/", "- src/old.ts only used by: src/billing/"]);
    assert.deepEqual(r.stale.sort(), ["src/gone/", "src/old.ts"]);
    assert.ok(r.staleMessages.includes("STALE src/gone/: named in ## Boundaries but no file matches it"));
  } finally { p.done(); }
});

test("--base style filter: only changed importing files are reported BROKEN", () => {
  const p = proj(shop({ "src/web/other.js": imp("../db/invoices.js"), "src/web/third.js": imp("../db/invoices.js") }));
  try {
    const rules = ["- src/db/invoices.js only used by: src/billing/"];
    assert.equal(check(p, rules).broken.length, 2);
    const r = check(p, rules, { changed: ["src/web/other.js"] });
    assert.deepEqual(r.broken.map((b) => b.file), ["src/web/other.js"]);
  } finally { p.done(); }
});

test("suggest: one may-use line per area from today's imports, and the draft passes its own check", () => {
  const p = proj({
    "src/billing/invoice.js": imp("../lib/money.js", "../db/invoices.js"),
    "src/lib/money.js": "export const m = 1;\n",
    "src/db/invoices.js": imp("../lib/money.js"),
    "src/web/page.js": imp("../billing/invoice.js", "../lib/money.js"),
    "main.js": imp("./src/web/page.js"),
  });
  try {
    const { index } = buildIndex(p.dir);
    const s = suggestBoundaries(index);
    assert.deepEqual(s.lines, [
      "- main.js may use: src/web/",
      "- src/billing/ may use: src/db/, src/lib/",
      "- src/db/ may use: src/lib/",
      "- src/lib/ may use: nothing",
      "- src/web/ may use: src/billing/, src/lib/",
    ]);
    const rules = parseBoundaries(boundaries(...s.lines)).rules;
    const r = checkBoundaries(index, rules);
    assert.deepEqual(r.broken, []);
    assert.deepEqual(r.stale, []);
  } finally { p.done(); }
});

test("CLI: BROKEN output and exit code 1; clean run exits 0 with the summary", () => {
  const p = proj(shop());
  try {
    p.put("PROJECT.md", boundaries("- src/billing/ may use: src/lib/", "- src/db/users.js only used by: src/billing/ — nobody yet"));
    const bad = cli(p.dir);
    assert.equal(bad.status, 1, bad.stdout + bad.stderr);
    assert.match(bad.stdout, /^BROKEN src\/billing\/invoice\.js imports src\/db\/invoices\.js: ".*" does not allow it$/m);
    assert.match(bad.stdout, /2 boundary rules, 1 broken\./);
    p.put("PROJECT.md", boundaries("- src/billing/ may use: src/lib/, src/db/"));
    const good = cli(p.dir);
    assert.equal(good.status, 0, good.stdout + good.stderr);
    assert.match(good.stdout, /1 boundary rule, 0 broken\./);
    const j = JSON.parse(cli(p.dir, "--json").stdout);
    assert.deepEqual(j.broken, []);
    assert.equal(j.rules.length, 1);
  } finally { p.done(); }
});

test("CLI: STALE and UNREAD lines fail the run", () => {
  const p = proj(shop());
  try {
    p.put("PROJECT.md", boundaries("- src/billing/ may use: src/lib/, src/db/, src/gone/", "- src/web/ can use: nothing"));
    const r = cli(p.dir);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^STALE src\/gone\/: named in ## Boundaries but no file matches it$/m);
    assert.match(r.stdout, /^UNREAD - src\/web\/ can use: nothing$/m);
  } finally { p.done(); }
});

test("CLI: no PROJECT.md or no section says none are declared and exits 0", () => {
  const p = proj(shop());
  try {
    for (const setup of [() => {}, () => p.put("PROJECT.md", "# Project\n\n## One source\n- x\n")]) {
      setup();
      const r = cli(p.dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /No boundaries declared yet/);
      assert.match(r.stdout, /--suggest/);
    }
  } finally { p.done(); }
});

test("CLI: --suggest prints a note and the draft block, exit 0", () => {
  const p = proj(shop());
  try {
    const r = cli(p.dir, "--suggest");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /draft from today's imports/i);
    assert.match(r.stdout, /tighten/i);
    assert.match(r.stdout, /^## Boundaries$/m);
    assert.match(r.stdout, /^- src\/billing\/ may use: src\/db\/, src\/lib\/$/m);
  } finally { p.done(); }
});

test("CLI: --base reports BROKEN only for files changed since the ref, STALE still always", () => {
  const p = proj(shop({ "PROJECT.md": boundaries("- src/db/invoices.js only used by: src/billing/") }), { git: true });
  const git = (...a) => spawnSync("git", ["-C", p.dir, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
  try {
    // An old violation already committed, then a new one added afterwards.
    p.put("src/web/old.js", imp("../db/invoices.js"));
    git("add", "-A");
    assert.equal(git("commit", "-q", "-m", "base").status, 0);
    p.put("src/web/new.js", imp("../db/invoices.js"));
    p.put("PROJECT.md", boundaries("- src/db/invoices.js only used by: src/billing/", "- src/nope/ may use: nothing"));
    const all = cli(p.dir);
    assert.match(all.stdout, /BROKEN src\/web\/old\.js/);
    const r = cli(p.dir, "--base", "HEAD");
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /BROKEN src\/web\/new\.js imports src\/db\/invoices\.js/);
    assert.doesNotMatch(r.stdout, /BROKEN src\/web\/old\.js/);
    assert.match(r.stdout, /STALE src\/nope\//);
    // Only the old violation remains once the new file is gone and the stale rule is fixed: clean.
    rmSync(join(p.dir, "src/web/new.js"));
    p.put("PROJECT.md", boundaries("- src/db/invoices.js only used by: src/billing/"));
    const clean = cli(p.dir, "--base", "HEAD");
    assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  } finally { p.done(); }
});

test("CLI: a git ref that does not exist is a plain error, not a crash", () => {
  const p = proj(shop({ "PROJECT.md": boundaries("- src/billing/ may use: nothing") }), { git: true });
  try {
    const r = cli(p.dir, "--base", "no-such-ref");
    assert.equal(r.status, 2);
    assert.match(r.stdout + r.stderr, /no-such-ref/);
  } finally { p.done(); }
});

// The kit uses it: the reviewer on every change, the checkpoint's architecture pass on the whole project, the pre-ship scan, and the
// project's own CLAUDE.md and PROJECT.md (whose placeholder must read as "none declared yet", never as rules that come back STALE).
test("bounds-check is wired into the reviewer, the checkpoint, the pre-ship scan and the new project's records", async () => {
  const { readFileSync } = await import("node:fs");
  const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..");
  const read = (f) => readFileSync(join(PLUGIN, f), "utf8");
  // With --base only BROKEN is limited to the change; STALE and UNREAD cover the whole list (the CLI test above), so the reviewer
  // blocks on those only when this change caused them, or an old stale line would block every unrelated review.
  const reviewer = read("agents/reviewer.md");
  assert.match(reviewer, /bounds-check\.mjs" --project \. --base <MAIN>[\s\S]{0,200}Every BROKEN line is BLOCKS/);
  assert.match(reviewer, /loosens `## Boundaries`[\s\S]{0,120}without a DECISIONS\.md line[\s\S]{0,40}is BLOCKS/);
  assert.match(reviewer, /STALE and UNREAD lines cover the whole list[\s\S]{0,200}BLOCKS only when this change caused it[\s\S]{0,200}otherwise LATER/);
  assert.doesNotMatch(reviewer, /BROKEN, STALE or UNREAD line is BLOCKS/);
  const flow = read("procedures/feature.md");
  assert.match(flow, /\*\*architecture pass\*\*[\s\S]{0,400}bounds-check\.mjs" --project \.[\s\S]{0,300}--suggest[\s\S]{0,300}only used by/);
  assert.match(flow, /circular dependencies `arch-map\.mjs` counts/);
  assert.match(read("commands/full-scan.md"), /bounds-check\.mjs" --project \.` over the whole project/);
  const init = read("commands/init.md");
  assert.match(init, /- Boundaries: import only what `## Boundaries` in PROJECT\.md allows/);
  const section = init.match(/^## Boundaries\n([\s\S]*?)^## /m)[1];
  const parsed = parseBoundaries(`## Boundaries\n${section}`);
  assert.deepEqual([parsed.rules.length, parsed.unread.length], [0, 0], "the template's placeholder must not read as rules");
});
