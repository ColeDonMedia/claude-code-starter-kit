// Snapshots: a way back after a wrong "yes". Before the safety guard asks about a risky command (deleting code, a hard reset,
// discarding changes, dropping a stash or branch, destructive SQL), it saves:
//  - the working copy as it is, unsaved and new files included, as a commit under refs/kit-snapshots/ in the project's own
//    .git. It is built in a separate index, so the branch, the staged files and the working copy are never touched; ignored
//    files (.env, packages, build output) are never included; refs outside refs/heads and refs/tags are never pushed.
//  - the tip of a branch about to be deleted, and every stash entry, under the same prefix.
//  - for database commands, a copy of each local SQLite database file in .claude/backups/<time>/ (a folder that ignores itself).
// The newest 20 snapshots and 10 database copies are kept. Everything here stays on this computer.
// Since 2.29.10 the command is read with the guards' own reader (shell-lib.mjs, gitRisk), the snapshot is saved in the folder
// git really runs in (`git -C`, a `cd` first, a worktree about to be removed), and a receipt says what was really saved.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { riskOf } from "./delete-lib.mjs";
import { workDir, workDirs } from "./project-root.mjs";
import { commandsIn, gitRisk, gitSubcommand } from "./shell-lib.mjs";
import { folderTrail } from "./ship-detect.mjs";
import { receiptFile } from "./trust-lib.mjs";

const PREFIX = "refs/kit-snapshots/";
const KEEP = 20;
const KEEP_DB = 10;
const DB_FILE = /\.(db|sqlite|sqlite3|db3)$/i;
const DB_MAX = 500 * 1024 * 1024;
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".svelte-kit", ".next", "target", "vendor", ".venv", "venv", ".claude"]);

function git(dir, args, env, input) {
  const r = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8", input, env: env ? { ...process.env, ...env } : process.env, maxBuffer: 1 << 26, timeout: 20_000 });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

export function repoRoot(dir) {
  const r = git(dir, ["rev-parse", "--show-toplevel"]);
  return r.ok ? resolve(r.out) : null;
}

// Names sort in time order: milliseconds, then a counter for several in the same millisecond, then (for ids) a random tag.
// Sorting by name, not by git's creation date, which only counts whole seconds.
let seq = 0;
const stamp = () => `${new Date().toISOString().replace(/[-:]/g, "").replace(".", "").replace("T", "-")}${String(seq++ % 1000).padStart(3, "0")}`;
// Git refuses a ref name that holds "..", ends in a dot or ends in ".lock", so a name made from a command never does (until
// 2.29.10 it could, the refusal went unnoticed, and `git checkout -- .` was never snapshotted).
const slug = (s) =>
  String(s)
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .slice(0, 40)
    .replace(/^[-.]+|[-.]+$/g, "")
    .replace(/\.lock$/i, "-lock") || "snapshot";

// Save the working copy. Returns { id, ref, commit } or null when this is not a git project or git refuses.
// Kept to a handful of git calls: the guard runs this while the person waits for its question.
export function saveSnapshot(dir, reason, { branches = [], stashes = false } = {}) {
  const info = git(dir, ["rev-parse", "--show-toplevel", "--absolute-git-dir"]);
  if (!info.ok) return null;
  const [top, gitDir] = info.out.split(/\r?\n/);
  const root = resolve(top);
  const index = join(gitDir, `kit-snapshot-index-${process.pid}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    rmSync(index, { force: true });
    if (!git(root, ["add", "-A", "--", "."], env).ok) return null;
    const tree = git(root, ["write-tree"], env);
    if (!tree.ok) return null;
    const head = git(root, ["rev-parse", "--verify", "-q", "HEAD"]);
    const args = ["-c", "user.name=starter-kit", "-c", "user.email=snapshot@starter-kit.invalid", "commit-tree", tree.out, "-m", `kit snapshot: ${reason}`];
    if (head.ok) args.push("-p", head.out);
    const commit = git(root, args);
    if (!commit.ok) return null;
    const id = `${stamp()}-${randomBytes(2).toString("hex")}-${slug(reason)}`;
    // One line per ref: git refuses the whole update when a ref is named twice (the same branch from two readings of the
    // command, or two branch names that shorten alike), and a name that is not a branch must not cost the others their tips.
    const refs = new Map([[`${PREFIX}${id}`, commit.out]]);
    if (branches.length) {
      const heads = new Map(git(root, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/heads/"]).out.split(/\r?\n/).map((l) => l.split(" ")));
      for (const b of branches) {
        const sha = heads.get(`refs/heads/${b}`);
        let ref = `${PREFIX}${id}-branch-${slug(b)}`;
        for (let n = 2; sha && refs.has(ref) && refs.get(ref) !== sha; n++) ref = `${PREFIX}${id}-branch-${slug(b)}-${n}`;
        if (sha) refs.set(ref, sha);
      }
    }
    if (stashes) git(root, ["stash", "list", "--format=%H"]).out.split(/\r?\n/).filter(Boolean).forEach((h, i) => refs.set(`${PREFIX}${id}-stash-${i}`, h));
    // All of it, or at least the working copy. The caller is told a snapshot exists only when its ref really does.
    const all = [...refs].map(([ref, sha]) => `create ${ref} ${sha}`).join("\n");
    if (!git(root, ["update-ref", "--stdin"], undefined, `${all}\n`).ok && !git(root, ["update-ref", `${PREFIX}${id}`, commit.out]).ok) return null;
    prune(root);
    return { id, ref: `${PREFIX}${id}`, commit: commit.out };
  } finally {
    rmSync(index, { force: true });
  }
}

// Working-copy snapshots, newest first: [{ id, ref, time, reason }]. Branch and stash refs ride along with their snapshot.
export function listSnapshots(dir) {
  const root = repoRoot(dir);
  if (!root) return [];
  const r = git(root, ["for-each-ref", "--sort=-refname", "--format=%(refname)%09%(creatordate:iso)%09%(contents:subject)", PREFIX]);
  if (!r.ok || !r.out) return [];
  return r.out
    .split("\n")
    .map((l) => l.split("\t"))
    .filter(([ref, , subject]) => subject?.startsWith("kit snapshot:") && !/-(branch|stash)-/.test(ref.slice(PREFIX.length)))
    .map(([ref, time, subject]) => ({ id: ref.slice(PREFIX.length), ref, time, reason: subject.replace(/^kit snapshot:\s*/, "") }));
}

function prune(root) {
  const all = git(root, ["for-each-ref", "--sort=-refname", "--format=%(refname)", PREFIX]).out.split("\n").filter(Boolean);
  const main = all.filter((r) => !/-(branch|stash)-[^/]*$/.test(r));
  const drop = [];
  for (const old of main.slice(KEEP)) {
    const base = old.slice(PREFIX.length);
    for (const r of all) if (r === old || r.startsWith(`${PREFIX}${base}-branch-`) || r.startsWith(`${PREFIX}${base}-stash-`)) drop.push(`delete ${r}`);
  }
  if (drop.length) git(root, ["update-ref", "--stdin"], undefined, drop.join("\n") + "\n");
}

// Put the snapshot's files back (all of them, or one path). The current state is saved first, so a restore can be undone.
// Files created after the snapshot are left alone; nothing is deleted.
export function restoreSnapshot(dir, id, path = ".") {
  const root = repoRoot(dir);
  if (!root) throw new Error("not a git project");
  const ref = id.startsWith(PREFIX) ? id : `${PREFIX}${id}`;
  if (!git(root, ["rev-parse", "--verify", "-q", ref]).ok) throw new Error(`no snapshot called ${id}`);
  saveSnapshot(root, `before restoring ${id}`);
  const tmp = join(git(root, ["rev-parse", "--absolute-git-dir"]).out, "kit-restore-index");
  try {
    const env = { GIT_INDEX_FILE: tmp };
    git(root, ["read-tree", ref], env);
    let files = [];
    if (path !== ".") {
      const rel = relative(root, resolve(root, path)).split(sep).join("/");
      files = git(root, ["ls-tree", "-r", "--name-only", ref, "--", rel]).out.split("\n").filter(Boolean);
      if (!files.length) throw new Error(`${path} is not in snapshot ${id}`);
    }
    const r = git(root, ["checkout-index", "-f", ...(files.length ? ["--", ...files] : ["-a"])], env);
    if (!r.ok) throw new Error(r.err);
  } finally {
    rmSync(tmp, { force: true });
  }
  return ref;
}

// ---------- what to save before a command (the snapshot hook) ----------
// Every place a command line could destroy work: { risky, db, del, unknown, saves: [{ lists, branches, stashes, worktree,
// strict }] }. Git commands are read with the guards' own reader, in the shell the command runs in and in the other one too
// (a snapshot too many is harmless, one too few is not). `lists` are the folders to step through from the session's folder to
// where that command may run (ship-detect.mjs, folderTrail). `unknown` is true when, read in the command's own shell, a folder
// could not be read from it (cd $X, popd, GIT_DIR=, --git-dir). The older quick look (delete-lib.mjs, riskOf) stays as a
// second trigger: it knows deletes, overwrites and SQL, which may run after any `cd` on the line. `strict` marks a save that
// only a git project can hold (files deleted or replaced): a folder that is not one is then a place nothing was saved.
export function snapshotPlan(command, ps = false) {
  const quick = riskOf(command);
  const plan = { risky: quick.risky, db: Boolean(quick.db), del: Boolean(quick.del), unknown: false, saves: [] };
  for (const mode of [ps, !ps]) {
    const trail = folderTrail(command);
    for (const { cmd, args } of commandsIn(command, mode)) {
      if (trail.step(cmd, args) || cmd !== "git") continue;
      const risk = gitRisk(args);
      if (!risk) continue;
      const { dirs, elsewhere } = gitSubcommand(args);
      const where = trail.runs(dirs, elsewhere);
      plan.risky = true;
      if (where.unknown && mode === ps) plan.unknown = true;
      plan.saves.push({ lists: where.lists, branches: risk.branches ?? [], stashes: Boolean(risk.stashes), worktree: risk.worktree ?? null, strict: false });
    }
    if (quick.risky) {
      const where = trail.runs();
      if (where.unknown && mode === ps) plan.unknown = true;
      plan.saves.push({ lists: where.lists, branches: quick.branches, stashes: quick.stashes, worktree: null, strict: plan.del });
    }
  }
  return plan;
}

// The folder of the worktree that `git worktree remove <name>` means when run in `dir`: a path, or the end of one worktree's
// path. "" when that folder is already gone (nothing left to lose), null when it cannot be found.
function worktreeDir(dir, name) {
  const direct = workDir(dir, null, [name]);
  if (direct) return direct;
  const want = String(name).replace(/\\/g, "/").replace(/\/+$/, "");
  const known = git(dir, ["worktree", "list", "--porcelain"]).out.split(/\r?\n/).filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9));
  const hit = known.filter((p) => p.replace(/\\/g, "/").endsWith(`/${want}`));
  if (hit.length !== 1) return null;
  return existsSync(hit[0]) ? resolve(hit[0]) : "";
}

// The receipt the safety guard reads (trust-lib.mjs, readReceipt). One small file per command in the kit's data folder;
// ones older than ten minutes are cleared away as new ones are written.
function writeReceipt(root, receipt) {
  const file = receiptFile(root, receipt.key);
  const folder = dirname(file);
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, JSON.stringify({ ...receipt, at: new Date().toISOString() }));
  for (const name of readdirSync(folder)) {
    const f = join(folder, name);
    try {
      if (f !== file && Date.now() - statSync(f).mtimeMs > 600_000) rmSync(f, { force: true });
    } catch {
      /* another command cleared it first */
    }
  }
}
export function clearReceipt(root, key) {
  rmSync(receiptFile(root, key), { force: true });
}

// Before a command runs: save everything it could destroy, once per repository, in the folders it may really run in, and
// leave a receipt of what was saved. `key` names the command (trust-lib.mjs, commandKey). Returns the receipt, or null for a
// command that puts nothing at risk. { key, saved: [{ dir, id }], missed: [why], unknown, db }: `db` counts the database files
// copied or dumped. A receipt that says nothing was saved is written before the saving starts, so a crash is never read as a save.
export function saveBefore({ command, cwd, root, key, ps = false }) {
  const receipt = { key, saved: [], missed: [], unknown: false, db: 0 };
  let plan;
  try {
    plan = snapshotPlan(command, ps);
  } catch {
    receipt.missed.push("the command could not be read");
    writeReceipt(root, receipt);
    return receipt;
  }
  if (!plan.risky) return null;
  writeReceipt(root, receipt);
  receipt.unknown = plan.unknown;
  const id = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
  const tops = new Map(); // folder -> the top of its repository, or null
  const topOf = (d) => {
    if (!tops.has(id(d))) tops.set(id(d), repoRoot(d));
    return tops.get(id(d));
  };
  const missed = new Set();
  const targets = new Map(); // repository -> what to keep there
  const places = new Map(); // where database files are looked for: each repository, or the folder itself outside one
  for (const s of plan.saves) {
    for (const d of workDirs(cwd, root, s.lists)) {
      if (plan.db && !s.worktree) places.set(id(topOf(d) ?? d), topOf(d) ?? d);
      const at = s.worktree ? worktreeDir(d, s.worktree) : d;
      if (at === "") continue;
      const top = at && topOf(at);
      if (!top) {
        // git destroys nothing in a folder that is not a repository; a delete does
        if (s.worktree && topOf(d)) missed.add("the worktree it removes could not be found");
        else if (s.strict) missed.add("a folder it may run in is not a git project");
        continue;
      }
      const t = targets.get(id(top)) ?? { top, branches: new Set(), stashes: false };
      for (const b of s.branches) t.branches.add(b);
      if (s.stashes) t.stashes = true;
      targets.set(id(top), t);
    }
  }
  const reason = command.replace(/\s+/g, " ").slice(0, 60);
  for (const t of targets.values()) {
    const snap = saveSnapshot(t.top, reason, { branches: [...t.branches], stashes: t.stashes });
    if (snap) receipt.saved.push({ dir: t.top, id: snap.id });
    else missed.add("git could not save a snapshot");
  }
  if (plan.db) {
    const words = command.split(/\s+/).map((a) => a.replace(/^["']|["']$/g, ""));
    for (const p of places.values()) receipt.db += backupDatabases(p, words).length;
    receipt.db += dumpLocalDatabases(cwd, command).length; // a database server is dumped once, whatever folder the command names
  }
  receipt.missed = [...missed];
  writeReceipt(root, receipt);
  return receipt;
}

// ---------- database dumps (Postgres, MySQL on this computer) ----------
const LOCAL =/^(localhost|127\.0\.0\.1|::1|\[::1\])$/i;
// A database name becomes a file name: no folders, no leading dots (`psql -d ../../../foo` must not write outside the backups).
const dbSlug = (s) => slug(s).replace(/\.{2,}/g, "-").replace(/^[.-]+/, "") || "db";
const safeDecode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
// What to dump for a destructive command aimed at a local Postgres or MySQL database, from the command's own words:
// a postgres:// or mysql:// address on this computer, or `psql -d <db>` / `mysql <db>` with a local or no host.
// Returns [{ tool, args, name }] (nothing for a database elsewhere: the database guard refuses those anyway).
export function dumpPlans(command) {
  const plans = [];
  for (const m of String(command).matchAll(/\b(postgres(?:ql)?|mysql):\/\/([^\s"'@/]*@)?([^\s"':/]+|\[[^\]]+\])(?::(\d+))?\/([\w.-]+)/gi)) {
    if (!LOCAL.test(m[3])) continue;
    const url = m[0];
    if (/^postgres/i.test(m[1])) {
      // same for pg_dump: the password moves to PGPASSWORD and the URL on the command line carries none
      const [, pass] = (m[2] ?? "").replace(/@$/, "").split(":");
      const bare = pass === undefined ? url : url.replace(m[2], `${m[2].split(":")[0]}@`);
      plans.push({ tool: "pg_dump", args: ["--no-owner", bare], env: pass !== undefined ? { PGPASSWORD: safeDecode(pass) } : {}, name: dbSlug(m[5]) });
    }
    else {
      const [user, pass] = (m[2] ?? "").replace(/@$/, "").split(":");
      // the password goes in the environment (MYSQL_PWD), not on the command line where any process list shows it
      plans.push({ tool: "mysqldump", args: [...(user ? [`-u${safeDecode(user)}`] : []), "-h", "127.0.0.1", ...(m[4] ? ["-P", m[4]] : []), m[5]], env: pass ? { MYSQL_PWD: safeDecode(pass) } : {}, name: dbSlug(m[5]) });
    }
  }
  if (plans.length) return plans;
  const words = String(command).split(/\s+/).map((w) => w.replace(/^["']|["']$/g, ""));
  const host = (flag) => {
    const i = words.findIndex((w) => w === flag);
    return i >= 0 ? words[i + 1] : null;
  };
  const pi = words.findIndex((w) => /^psql$/i.test(w));
  if (pi >= 0) {
    const h = host("-h");
    const db = host("-d") ?? words.slice(pi + 1).find((w, i, a) => !w.startsWith("-") && !/^-/.test(a[i - 1] ?? ""));
    if (db && !/^(postgres|-)/.test(db) && (!h || LOCAL.test(h))) plans.push({ tool: "pg_dump", args: ["--no-owner", ...(h ? ["-h", h] : []), ...(host("-U") ? ["-U", host("-U")] : []), db], name: dbSlug(db) });
  }
  const mi = words.findIndex((w) => /^(mysql|mariadb)$/i.test(w));
  if (mi >= 0) {
    const h = host("-h");
    const rest = words.slice(mi + 1);
    const db = rest.find((w, i) => !w.startsWith("-") && !/^-(h|u|P|e)$/.test(rest[i - 1] ?? ""));
    const pw = rest.find((w) => /^-p.+/.test(w));
    if (db && (!h || LOCAL.test(h))) plans.push({ tool: "mysqldump", args: [...(host("-u") ? [`-u${host("-u")}`] : []), ...(h ? ["-h", h] : []), db], env: pw ? { MYSQL_PWD: pw.slice(2) } : {}, name: dbSlug(db) });
  }
  return plans;
}

// Runs each dump into .claude/backups/<time>/<db>.sql when the dump tool is installed. Returns the files written.
export function dumpLocalDatabases(dir, command, run = spawnSync) {
  const plans = dumpPlans(command);
  if (!plans.length) return [];
  const root = repoRoot(dir) ?? resolve(dir);
  const base = join(root, ".claude", "backups");
  const dest = join(base, `${stamp()}-${randomBytes(2).toString("hex")}-dump`);
  const out = [];
  for (const p of plans) {
    const r = run(p.tool, p.args, { encoding: "utf8", timeout: 120_000, maxBuffer: 1 << 30, windowsHide: true, env: { ...process.env, ...(p.env ?? {}) } });
    if (r.status !== 0 || !r.stdout) continue;
    mkdirSync(dest, { recursive: true });
    writeFileSync(join(base, ".gitignore"), "*\n");
    const file = join(dest, `${dbSlug(p.name)}.sql`);
    writeFileSync(file, r.stdout);
    out.push(relative(root, file).split(sep).join("/"));
  }
  if (out.length) pruneBackups(base);
  return out;
}

// Keep the newest KEEP_DB backup folders (database copies and dumps share the folder; names start with the time).
function pruneBackups(base) {
  const runs = readdirSync(base).filter((n) => n !== ".gitignore").sort();
  for (const old of runs.slice(0, Math.max(0, runs.length - KEEP_DB))) rmSync(join(base, old), { recursive: true, force: true });
}

// ---------- database copies ----------
function findDbFiles(root, hint = []) {
  const out = new Set();
  for (const h of hint) {
    const f = resolve(root, h);
    if (DB_FILE.test(f) && existsSync(f) && statSync(f).isFile()) out.add(f);
  }
  const walk = (d, depth) => {
    if (depth > 3) return;
    let entries = [];
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(join(d, e.name), depth + 1);
      } else if (e.isFile() && DB_FILE.test(e.name)) out.add(join(d, e.name));
    }
  };
  walk(root, 0);
  return [...out].filter((f) => statSync(f).size <= DB_MAX);
}

// Copy local SQLite files (and their -wal/-shm companions) into .claude/backups/<time>/. Returns the copied paths.
export function backupDatabases(dir, hint = []) {
  const root = repoRoot(dir) ?? resolve(dir);
  const files = findDbFiles(root, hint);
  if (!files.length) return [];
  const base = join(root, ".claude", "backups");
  mkdirSync(base, { recursive: true });
  writeFileSync(join(base, ".gitignore"), "*\n");
  const dest = join(base, `${stamp()}-${randomBytes(2).toString("hex")}`);
  const copied = [];
  for (const f of files) {
    const rel = relative(root, f);
    if (rel.startsWith("..")) continue;
    for (const extra of ["", "-wal", "-shm"]) {
      if (!existsSync(f + extra)) continue;
      const to = join(dest, rel + extra);
      mkdirSync(join(to, ".."), { recursive: true });
      copyFileSync(f + extra, to);
    }
    copied.push(rel.split(sep).join("/"));
  }
  pruneBackups(base);
  return copied;
}
