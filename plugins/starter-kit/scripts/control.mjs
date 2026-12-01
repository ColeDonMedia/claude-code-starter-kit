// The control level of a project (guided, or hands-off once the owner approved it on this computer) and, at hands-off, the
// owner's list: every risky command the kit let run without a question, with the snapshot that brings the work back, and
// every question it refused instead of asking. hooks/gate.mjs writes the list; this only shows it and puts it away.
// Run: node control.mjs --project <dir>                    (the level, and where it comes from)
//      node control.mjs --list [--json] --project <dir>    (what ran without a question, and what was refused)
//      node control.mjs --shown [--through <mark>] --project <dir>   (the owner has seen the list: put it away, never erase
//                                    it. With the mark --list printed, only what that list showed goes; the rest stays)
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { handsOffLog, isTrusted, projectStateFile, releaseKept } from "./trust-lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const list = (v) => (Array.isArray(v) ? v : []);

// { asked, approved, level }: hands-off counts only when kit.json asks for it AND the owner approved that on this computer.
export function levelOf(project) {
  let cfg = {};
  try {
    const p = join(project, ".claude", "kit.json");
    if (existsSync(p)) cfg = JSON.parse(readFileSync(p, "utf8"));
  } catch {
    cfg = {};
  }
  const asked = cfg?.control === "hands-off";
  const approved = asked && isTrusted(project, "control:hands-off");
  return { asked, approved, level: approved ? "hands-off" : "guided" };
}

const lines = (file) => {
  try {
    return readFileSync(file, "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
};

// A put-away that was cut short leaves the list under its moved-aside name (hands-off.jsonl.<...>.showing). Those are still
// part of the list, oldest first, so nothing the owner has not seen is ever dropped.
// A `.rest` file is what a put-away wrote, whole, for the lines that stay; it stands for every part older than itself (the
// put-away removes those next, and may be stopped before it has). `every`: those older parts too, for clearing away.
function asides(log, every = false) {
  try {
    const names = readdirSync(dirname(log))
      .filter((n) => n.startsWith(`${basename(log)}.`) && /\.(showing|rest)$/.test(n))
      .sort();
    const rest = every ? -1 : names.findLastIndex((n) => n.endsWith(".rest"));
    return names.slice(Math.max(rest, 0)).map((n) => join(dirname(log), n));
  } catch {
    return [];
  }
}

// The list as it stands: `ran` (let through; `state` is ran, failed, or unknown when nothing says it ran; each snapshot it
// relied on with `kept`: whether that snapshot is still there) and `refused` (repeats counted). Each snapshot also says what
// a plain restore does not bring back: `staged` (it holds content that was staged apart from the files) and `moved` with
// `was` (the commit the branch was on then is no longer in the current branch's history: a reset to an older commit).
export function readList(project) {
  const seen = new Map();
  const git = (dir, args) => spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  const facts = (dir, id) => {
    const key = `${dir}\n${id}`;
    if (seen.has(key)) return seen.get(key);
    const f = { kept: false, staged: false, moved: false, was: "" };
    seen.set(key, f);
    if (!/^[\w.-]+$/.test(id)) return f;
    const parents = git(dir, ["log", "-1", "--format=%P", `refs/kit-snapshots/${id}`]);
    if (parents.status !== 0) return f;
    f.kept = true;
    const [first, second] = String(parents.stdout).trim().split(/\s+/).filter(Boolean);
    f.was = first ?? "";
    f.staged = Boolean(second) && String(git(dir, ["log", "-1", "--format=%s", second]).stdout).startsWith("kit snapshot index:");
    f.moved = Boolean(first) && git(dir, ["merge-base", "--is-ancestor", first, "HEAD"]).status === 1;
    return f;
  };
  const ran = [];
  const byId = new Map();
  const refused = new Map();
  const log = handsOffLog(project);
  const all = [...asides(log), log].flatMap(lines);
  for (const line of all) {
    let e = null;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (!e || typeof e !== "object") continue;
    if (e.event === "let") {
      const saved = list(e.saved).filter((s) => s && typeof s.dir === "string" && typeof s.id === "string").map((s) => ({ dir: s.dir, id: s.id, ...facts(s.dir, s.id) }));
      const entry = { at: String(e.at ?? ""), command: String(e.command ?? ""), rules: list(e.rules).map(String), state: "unknown", saved };
      ran.push(entry);
      if (e.id) byId.set(e.id, entry);
    } else if ((e.event === "ran" || e.event === "failed") && byId.has(e.id)) byId.get(e.id).state = e.event;
    else if (e.event === "refused") {
      const rules = list(e.rules).map(String);
      const key = JSON.stringify([e.guard, rules, e.why]);
      const had = refused.get(key);
      if (had) {
        had.times += 1;
        had.at = String(e.at ?? had.at);
      } else refused.set(key, { at: String(e.at ?? ""), guard: String(e.guard ?? ""), rules, times: 1, why: String(e.why ?? "") });
    }
  }
  return { ran, refused: [...refused.values()], through: markOf(all, all.length) };
}

// The mark of a list as it was shown: how many lines it had, and a fingerprint of exactly those lines. `--shown --through
// <mark>` puts away those lines and no more, and refuses when the list no longer starts with them.
const markOf = (all, n) => `${n}-${createHash("sha256").update(all.slice(0, n).join("\n")).digest("hex").slice(0, 8)}`;
const parse = (line) => {
  try {
    const e = JSON.parse(line);
    return e && typeof e === "object" ? e : null;
  } catch {
    return null;
  }
};
const entries = (some) => some.filter((l) => ["let", "refused"].includes(parse(l)?.event)).length;

// The owner has seen the list. What they saw is moved next to the list as hands-off-shown.jsonl (kept, so an early --shown
// erases nothing), and the snapshots it named stop being held back: they are cleared away like any other once 20 newer ones
// exist. With `mark` (printed by --list) only the lines that list showed go, with what became of them; anything let through
// or refused since stays on the list with its snapshot (until 2.30.0's second review a command let through between the list
// being printed and the put-away was put away unseen). Without a mark everything goes.
// It either finishes or changes nothing (2.30.0's first review: a failure halfway used to leave the list under a name nothing
// read, with its snapshots held back for ever). Throws, with the list as it was, when the mark no longer fits or the put-away
// file cannot be written. Returns { count, newer }: entries put away, entries still on the list.
export function putAway(project, mark) {
  const log = handsOffLog(project);
  if (mark !== undefined) {
    // checked before anything is moved, so a mark that no longer fits changes nothing at all
    const now = [...asides(log), log].flatMap(lines);
    const n = /^(\d+)-[0-9a-f]{8}$/.test(String(mark)) ? Number(String(mark).split("-")[0]) : -1;
    if (n < 0 || n > now.length || markOf(now, n) !== mark) throw new Error(`Nothing was put away: the mark ${mark} does not fit the list as it is now (it was put away since, or the mark was mistyped). Show the list again and use the line it ends with: node "${join(HERE, "control.mjs")}" --list --project "${project}"`);
  }
  const parts = asides(log); // a part the owner has not seen yet, or one left by a put-away that was cut short
  let moved = null;
  if (existsSync(log)) {
    // moved aside first: a command let through at this very moment starts a new list and is not lost
    moved = `${log}.${Date.now()}-${process.pid}.showing`;
    renameSync(log, moved);
    parts.push(moved);
  }
  // lines are only ever added at the end, so the first n are still the ones the mark was checked against
  const all = parts.flatMap(lines);
  const n = mark === undefined ? all.length : Number(String(mark).split("-")[0]);
  const head = all.slice(0, n);
  const mine = new Set(head.map((l) => parse(l)).filter((e) => e?.event === "let" && e.id).map((e) => e.id));
  const tail = [];
  for (const line of all.slice(n)) {
    const e = parse(line);
    // what became of a command that was shown goes with it
    if ((e?.event === "ran" || e?.event === "failed") && mine.has(e.id)) head.push(line);
    else tail.push(line);
  }
  const shown = projectStateFile(project, "hands-off-shown.jsonl");
  try {
    mkdirSync(dirname(shown), { recursive: true });
    if (head.length) appendFileSync(shown, `${head.join("\n")}\n`);
  } catch (e) {
    try {
      if (moved && !existsSync(log)) renameSync(moved, log);
    } catch {
      /* it is still read under its moved-aside name */
    }
    throw new Error(`The list could not be put away (${String(e?.message ?? e).split("\n")[0]}). Nothing was changed: it is still the list, and its snapshots are still held back.`);
  }
  // What was not shown stays part of the list, under a moved-aside name (read before the list itself, so the order holds).
  // It is written whole under a name nothing reads, then named `.rest`: from that moment it stands for the old parts, so a
  // stop anywhere after loses nothing and shows nothing twice. Its name sorts after every old part. Old parts go oldest
  // first, so a `.rest` from an earlier put-away that was cut short is never removed before the parts it stands for.
  const old = asides(log, true);
  if (tail.length) {
    const newest = Math.max(0, ...old.map((f) => Number(/\.(\d+)-\d+\.[a-z.]+$/.exec(f)?.[1] ?? 0)));
    const rest = `${log}.${Math.max(Date.now(), newest + 1)}-${process.pid}.rest`;
    writeFileSync(`${rest}.tmp`, `${tail.join("\n")}\n`);
    renameSync(`${rest}.tmp`, rest);
    for (const part of old) rmSync(part, { force: true });
    renameSync(rest, `${rest}.showing`);
  } else for (const part of old) rmSync(part, { force: true });
  // The snapshots are released last: stopped before this, a snapshot is kept longer than needed, and never released twice.
  // One line off each store's keep file per shown command that named the snapshot: one that an entry still on the list (or
  // another project's list) relies on keeps its own line.
  const release = new Map();
  for (const line of head) {
    const e = parse(line);
    if (e?.event !== "let") continue;
    for (const s of list(e.saved)) if (s && typeof s.store === "string" && s.store && typeof s.id === "string") release.set(s.store, [...(release.get(s.store) ?? []), s.id]);
  }
  for (const [store, ids] of release) releaseKept(store, ids);
  return { count: entries(head), newer: entries(tail) };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  const val = (flag) => (a.includes(flag) ? a[a.indexOf(flag) + 1] : undefined);
  const project = resolve(val("--project") ?? ".");
  const { asked, approved, level } = levelOf(project);
  if (a.includes("--shown")) {
    try {
      // a mark that was cut off must not turn into "put away everything"
      if (a.includes("--through") && !/^\d+-[0-9a-f]{8}$/.test(val("--through") ?? "")) throw new Error(`Nothing was put away: --through needs the mark the list printed. Show the list again and use the line it ends with: node "${join(HERE, "control.mjs")}" --list --project "${project}"`);
      const { count: n, newer } = putAway(project, val("--through"));
      const rest = newer ? ` ${newer} newer entr${newer === 1 ? "y" : "ies"} not shown yet stay${newer === 1 ? "s" : ""} on the list, with ${newer === 1 ? "its" : "their"} snapshots.` : "";
      console.log(n ? `Put away ${n} entr${n === 1 ? "y" : "ies"} (kept in hands-off-shown.jsonl in the kit's data folder). The snapshots they named are no longer held back.${rest}` : newer ? `Nothing was put away.${rest}` : "The list was already empty.");
    } catch (e) {
      console.error(String(e?.message ?? e));
      process.exitCode = 1;
    }
  } else if (a.includes("--list")) {
    const { ran, refused, through } = readList(project);
    if (a.includes("--json")) console.log(JSON.stringify({ level, approved, ran, refused, through }));
    else {
      const out = [`Control level: ${level}. Since the list was last shown:`];
      if (!ran.length && !refused.length) out.push("Nothing ran without a question, and no question was refused.");
      if (ran.length) out.push("", `Ran without a question (${ran.length}):`);
      for (const e of ran) {
        out.push(`- ${e.command}  [${e.rules.join(", ")}]  ${e.state === "ran" ? "it ran" : e.state === "failed" ? "it was started and failed" : "no record that it ran"}`);
        for (const s of e.saved) {
          if (!s.kept) {
            out.push(`  Snapshot ${s.id} is no longer there, so the work as it was before this command cannot be brought back from it.`);
            continue;
          }
          out.push(`  The files as they were just before: node "${join(HERE, "snapshot.mjs")}" --restore ${s.id} --project "${s.dir}"`);
          if (s.staged) out.push(`  What was staged then differed from the files. To bring that back instead: node "${join(HERE, "snapshot.mjs")}" --restore ${s.id} --staged --project "${s.dir}"`);
          if (s.moved) out.push(`  The branch was on commit ${s.was.slice(0, 12)} then, and that commit is no longer in its history: the restore above brings back files, not commits. On that same branch, this puts it back (git refuses when the branch has since gone another way): git -C "${s.dir}" merge --ff-only ${s.was}`);
        }
      }
      if (refused.length) out.push("", `Refused instead of asked (${refused.length}):`);
      for (const e of refused) out.push(`- ${e.guard}${e.rules.length ? ` [${e.rules.join(", ")}]` : ""}${e.times > 1 ? `, ${e.times} times` : ""}: ${e.why}`);
      if (ran.length || refused.length) out.push("", `Once the owner has seen this list, this puts away what it shows and nothing newer: node "${join(HERE, "control.mjs")}" --shown --through ${through} --project "${project}"`);
      console.log(out.join("\n"));
    }
  } else if (approved) console.log(`Control level: hands-off (asked for in .claude/kit.json and approved on this computer). The kit answers its own safety questions without asking: a risky command it has really saved a way back from runs and goes on the owner's list (--list); every other one is refused with its reason. Claude Code's own permission prompts are a separate setting.`);
  else if (asked) console.log(`Control level: guided. .claude/kit.json asks for "hands-off", but that is not approved on this computer, so every safety question is still asked. Only the owner can approve it: node "${join(HERE, "trust.mjs")}" --project "${project}"`);
  else console.log(`Control level: guided (the default): the kit asks before a risky command. For no questions, set { "control": "hands-off" } in .claude/kit.json; it counts once the owner has said yes to it on this computer.`);
}
