// Feature boundaries: the rules a project declares under "## Boundaries" in PROJECT.md (which part of the code may use which, and
// who alone may touch a piece of stored data), checked against the real import graph from the code index. It catches one feature
// reaching into another's insides, or a second place touching data another part owns, so it no longer depends on a reviewer
// noticing. Two kinds of line, with an optional reason after a dash that is ignored:
//   - src/billing/ may use: src/lib/, src/db/invoices.ts        (its files may import only themselves and what is listed)
//   - src/db/invoices.ts only used by: src/billing/ — owner     (only the listed places may import it)
// With --base only files changed since that git ref are reported as BROKEN, so a reviewer sees just the new violations.
// With --suggest it drafts the list from today's imports. Test files are never checked. It reads only; it changes nothing.
// Run: node bounds-check.mjs --project <dir> [--base <git ref>] [--suggest] [--json]
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildIndex, isTestFile } from "./code-index.mjs";
import { chooseDepth } from "./arch-map.mjs";

const norm = (p) => p.trim().replace(/^`+|`+$/g, "").replace(/\\/g, "/").replace(/^\.\//, "");
// A path ending in "/" is a folder; any other path is that exact file, or a folder of that name.
export const inside = (file, spec) => (spec.endsWith("/") ? file.startsWith(spec) : file === spec || file.startsWith(spec + "/"));
const shorten = (s, n = 70) => (s.length > n ? s.slice(0, n - 3) + "..." : s);

// The "## Boundaries" section of PROJECT.md text -> { declared, rules, unread }. A rule is
// { kind: "mayUse" | "onlyUsedBy", subject, paths, line }. Bullet lines that fit neither form come back in `unread`.
export function parseBoundaries(text) {
  const sec = (String(text ?? "").replace(/\r/g, "") + "\n").match(/^## Boundaries[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
  if (!sec) return { declared: false, rules: [], unread: [] };
  const rules = [];
  const unread = [];
  for (const raw of sec[1].split("\n")) {
    const t = raw.trim();
    if (!/^[-*]\s+\S/.test(t)) continue;
    const body = t.split(/\s[—–]\s/)[0];
    const m = body.match(/^[-*]\s+`?([^\s`]+)`?\s+(may use|only used by):\s*(.*)$/i);
    const paths = m ? m[3].split(",").map(norm).filter(Boolean) : [];
    if (!m || !paths.length) {
      unread.push(t);
      continue;
    }
    const kind = m[2].toLowerCase() === "may use" ? "mayUse" : "onlyUsedBy";
    const list = paths.length === 1 && paths[0].toLowerCase() === "nothing" ? [] : paths;
    const subject = norm(m[1]);
    rules.push({ kind, subject, paths: list, line: `${subject} ${m[2].toLowerCase()}: ${list.length ? list.join(", ") : "nothing"}` });
  }
  return { declared: true, rules, unread };
}

// Rules against the index. `changed` (list of project-relative paths), when given, limits BROKEN to those importing files.
export function checkBoundaries(index, rules, { changed = null } = {}) {
  const files = Object.keys(index.files);
  const only = changed ? new Set(changed.map((c) => c.replace(/\\/g, "/"))) : null;
  const broken = [];
  const seen = new Set();
  const add = (file, dep, rule) => {
    const key = `${file}\0${dep}\0${rule.line}`;
    if (seen.has(key)) return;
    seen.add(key);
    broken.push({ file, dep, rule: rule.line, message: `BROKEN ${file} imports ${dep}: "${shorten(rule.line)}" does not allow it` });
  };
  const mayUse = rules.filter((r) => r.kind === "mayUse");
  const owned = rules.filter((r) => r.kind === "onlyUsedBy");
  for (const f of files.sort()) {
    if (isTestFile(f) || (only && !only.has(f))) continue;
    const deps = [...(index.files[f].deps ?? [])].sort();
    const own = mayUse.filter((r) => inside(f, r.subject)).sort((a, b) => b.subject.length - a.subject.length)[0];
    for (const d of deps) {
      if (own && !inside(d, own.subject) && !own.paths.some((p) => inside(d, p))) add(f, d, own);
      for (const r of owned) if (inside(d, r.subject) && !inside(f, r.subject) && !r.paths.some((p) => inside(f, p))) add(f, d, r);
    }
  }
  const stale = [];
  for (const r of rules) for (const p of [r.subject, ...r.paths]) if (!stale.includes(p) && !files.some((f) => inside(f, p))) stale.push(p);
  return { ruleCount: rules.length, broken, stale, staleMessages: stale.map((p) => `STALE ${p}: named in ## Boundaries but no file matches it`) };
}

// A draft list from today's imports: one "may use" line per area (same grouping as the architecture map).
export function suggestBoundaries(index) {
  const depth = chooseDepth(index);
  const areaOf = (f) => {
    const parts = f.split("/");
    return parts.length > depth ? parts.slice(0, depth).join("/") + "/" : f;
  };
  const uses = new Map();
  for (const [f, e] of Object.entries(index.files)) {
    if (isTestFile(f)) continue;
    const a = areaOf(f);
    if (!uses.has(a)) uses.set(a, new Set());
    for (const d of e.deps ?? []) if (!isTestFile(d) && areaOf(d) !== a) uses.get(a).add(areaOf(d));
  }
  const areas = [...uses.keys()].sort();
  const lines = areas.map((a) => `- ${a} may use: ${uses.get(a).size ? [...uses.get(a)].sort().join(", ") : "nothing"}`);
  return { depth, areas, lines };
}

// Files changed since a git ref (committed or not) plus new untracked files, relative to the project folder.
export function changedFiles(project, base) {
  const d = spawnSync("git", ["-C", project, "diff", "--name-only", "-z", "--relative", base, "--"], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (d.status !== 0) throw new Error(`git diff ${base} failed: ${(d.stderr || "").trim()}`);
  const u = spawnSync("git", ["-C", project, "ls-files", "--others", "--exclude-standard", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 });
  return [...new Set([...d.stdout.split("\0"), ...(u.stdout ?? "").split("\0")].filter(Boolean).map((f) => f.replace(/\\/g, "/")))];
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  const val = (flag) => (a.includes(flag) ? a[a.indexOf(flag) + 1] : undefined);
  const project = resolve(val("--project") ?? ".");
  const json = a.includes("--json");
  const base = val("--base");
  const { index } = buildIndex(project);
  if (a.includes("--suggest")) {
    const s = suggestBoundaries(index);
    if (json) console.log(JSON.stringify(s, null, 1));
    else {
      console.log("Draft from today's imports, not a decision: tighten any line that allows something that should not be allowed before pasting under ## Boundaries in PROJECT.md.");
      console.log(["## Boundaries", "", ...s.lines].join("\n"));
    }
    process.exit(0);
  }
  const pm = join(project, "PROJECT.md");
  const parsed = parseBoundaries(existsSync(pm) ? readFileSync(pm, "utf8") : "");
  if (!parsed.declared || (!parsed.rules.length && !parsed.unread.length)) {
    if (json) console.log(JSON.stringify({ declared: false, ruleCount: 0, broken: [], stale: [], unread: [] }, null, 1));
    else console.log('No boundaries declared yet (no "## Boundaries" list in PROJECT.md). Run with --suggest to draft them from today\'s imports.');
    process.exit(0);
  }
  let changed = null;
  if (base) {
    try {
      changed = changedFiles(project, base);
    } catch (e) {
      console.log(`Could not read what changed since ${base}: ${e.message}`);
      process.exit(2);
    }
  }
  const r = checkBoundaries(index, parsed.rules, { changed });
  const result = { declared: true, base: base ?? null, ruleCount: r.ruleCount, broken: r.broken, stale: r.stale, unread: parsed.unread, rules: parsed.rules };
  const bad = r.broken.length + r.stale.length + parsed.unread.length > 0;
  if (json) console.log(JSON.stringify(result, null, 1));
  else {
    for (const b of r.broken) console.log(b.message);
    for (const s of r.staleMessages) console.log(s);
    for (const u of parsed.unread) console.log(`UNREAD ${u}`);
    const extra = [r.stale.length ? `${r.stale.length} out of date` : "", parsed.unread.length ? `${parsed.unread.length} not understood` : ""].filter(Boolean);
    console.log(`${r.ruleCount} boundary rule${r.ruleCount === 1 ? "" : "s"}, ${r.broken.length} broken${extra.length ? ", " + extra.join(", ") : ""}${base ? ` (only files changed since ${base} checked)` : ""}.`);
    if (bad) console.log("Each BROKEN line is one file using something its part is not allowed to use: move the use behind the part that owns it, or change the rule on purpose. STALE and UNREAD lines mean the list itself needs fixing.");
  }
  process.exit(bad ? 1 : 0);
}
