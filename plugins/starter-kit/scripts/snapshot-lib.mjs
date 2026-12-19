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
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { REBUILDABLE, riskOf } from "./delete-lib.mjs";
import { workDir, workDirs } from "./project-root.mjs";
import { commandsIn, gitRisk, gitSubcommand } from "./shell-lib.mjs";
import { folderTrail } from "./ship-detect.mjs";
import { keptSnapshotsFile, receiptFile } from "./trust-lib.mjs";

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

// A name a branch or ref never has once a shell has read it. A name like that which git cannot resolve either was not read
// from the command (a variable, a pattern), so nobody knows whose tip is at stake: it is reported, never passed over.
const UNREAD = /[$`*?[\]{}%~^:\\@"'\s]/;
// Ignored files nobody misses: what a tool rebuilds or scribbles, and the kit's own database copies.
const JUNK = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|\.eslintcache)$|\.(log|pyc|pyo|tsbuildinfo|swp)$|~$/i;
const rebuilt = (p) => JUNK.test(p) || p === ".claude/backups" || p.startsWith(".claude/backups/") || p.split("/").some((part) => REBUILDABLE.has(part));
const GAP_MAX = 300;
// A branch tip or stash entry kept with a snapshot is named after it: <snapshot>-branch-<name>, <snapshot>-stash-<n>. Told
// apart by the snapshot's own name being there, never by the words alone: a snapshot saved before `git branch -D x` or `git
// stash drop` is named after that command (until 2.29.11 such a snapshot was left out of the list and never cleared away).
const ridesWith = (ref, all) => [...ref.matchAll(/-(branch|stash)-/g)].some((m) => all.has(ref.slice(0, m.index)));

// Save the working copy. Returns { id, ref, commit, lost, repos, ignored, more } or null when this is not a git project or
// git refuses. `branches` (names) and `refs` (full ref names) are tips to keep with it, `stashes` every stash entry; `lost`
// names the ones that could not be kept (a name nobody could read, or git refused the ref). With `gaps`, what this snapshot
// does not hold is listed as paths inside the project: `repos` (git repositories of their own: only a pointer is saved) and
// `ignored` (files git ignores that are not rebuildable, at most 300; `more` when there were more). `run` is the git runner
// (the tests pass one that refuses). Kept to a handful of git calls: the guard runs this while the person waits.
// Since 2.30.0 the result also names `store` (the .git folder the snapshot is kept in) and `noIndex` (true when the staged
// content could not be saved), a file git tracks that an ignore rule also matches is in the snapshot, and content staged and
// then changed is kept as a commit of its own, the snapshot's second parent (restoreSnapshot, `staged`). With `reuse`, a state
// that the newest snapshot already holds is not saved again: that snapshot is returned (`reused`), so asking about one
// unchanged state many times uses one of the newest-20 places, not many. Only the snapshot hook passes it.
export function saveSnapshot(dir, reason, { branches = [], refs: named = [], stashes = false, gaps = false, reuse = false, run = git } = {}) {
  const info = run(dir, ["rev-parse", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"]);
  if (!info.ok) return null;
  const [top, gitDir, common] = info.out.split(/\r?\n/);
  if (!top || !gitDir || !common) return null; // an answer short of its three lines is no answer (until 2.48.0 it threw)
  const root = resolve(top);
  const store = resolve(dir, common || gitDir); // git may answer relative to the folder it ran in
  const index = join(gitDir, `kit-snapshot-index-${process.pid}`);
  const env = { GIT_INDEX_FILE: index };
  const who = ["-c", "user.name=starter-kit", "-c", "user.email=snapshot@starter-kit.invalid"];
  try {
    rmSync(index, { force: true });
    if (!git(root, ["add", "-A", "--", "."], env).ok) return null;
    // a file git tracks that an ignore rule also matches: the fresh index above takes it for ignored and leaves it out
    const both = git(root, ["ls-files", "-ci", "--exclude-standard", "-z"]).out.split("\0").filter((p) => p && existsSync(join(root, p)));
    if (both.length) {
      // The list form needs git 2.25. A git that refuses it gets the names on the command line, a few at a time, and when that
      // is refused too no snapshot is made: one that misses a tracked file must never be called complete (until the review of
      // 2.30.0 the answer was not looked at).
      const literal = { ...env, GIT_LITERAL_PATHSPECS: "1" };
      if (!run(root, ["add", "-f", "--pathspec-from-file=-", "--pathspec-file-nul"], literal, both.join("\0")).ok) {
        for (let i = 0; i < both.length; i += 50) if (!run(root, ["add", "-f", "--", ...both.slice(i, i + 50)], literal).ok) return null;
      }
    }
    const tree = git(root, ["write-tree"], env);
    if (!tree.ok) return null;
    const at = git(root, ["rev-parse", "HEAD", "HEAD^{tree}"]);
    const [head, headTree] = at.ok ? at.out.split(/\r?\n/) : [null, null];
    // What is staged, when it is neither the working copy nor the last commit. Its tree is written from a COPY of the index, so
    // the real one is never touched. Git cannot write the tree of an unfinished merge, and a project with no commit yet has no
    // first parent to hang it next to: `noIndex` then says the staged side is not in this snapshot.
    let staged = null;
    let noIndex = false;
    if (existsSync(join(gitDir, "index"))) {
      const copy = `${index}-staged`;
      try {
        copyFileSync(join(gitDir, "index"), copy);
        const t = git(root, ["write-tree"], { GIT_INDEX_FILE: copy });
        if (!t.ok) noIndex = true;
        else if (t.out !== tree.out && t.out !== headTree) {
          const c = head ? git(root, [...who, "commit-tree", t.out, "-m", `kit snapshot index: ${reason}`, "-p", head]) : null;
          if (c?.ok) staged = c.out;
          else noIndex = true;
        }
      } catch {
        noIndex = true;
      } finally {
        rmSync(copy, { force: true });
      }
    }
    // what this snapshot does not hold (see `gaps` above), read from the snapshot's own index
    const holes = () => {
      if (!gaps) return { repos: [], ignored: [], more: false };
      // an entry of mode 160000 is a repository of its own, saved as a pointer and nothing else
      const repos = run(root, ["ls-files", "-s", "-z"], env).out.split("\0").filter((e) => e.startsWith("160000 ")).map((e) => e.slice(e.indexOf("\t") + 1));
      const found = run(root, ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z"]).out.split("\0").map((p) => p.replace(/\/+$/, "")).filter((p) => p && !rebuilt(p));
      return { repos, ignored: found.slice(0, GAP_MAX), more: found.length > GAP_MAX };
    };
    if (reuse && !staged && !branches.length && !named.length && !stashes) {
      const last = newest(root);
      if (last && last.tree === tree.out && last.parents === (head ?? "")) return { id: last.id, ref: last.ref, commit: last.commit, lost: [], ...holes(), store, noIndex, reused: true };
    }
    const args = [...who, "commit-tree", tree.out, "-m", `kit snapshot: ${reason}`];
    if (head) args.push("-p", head);
    if (staged) args.push("-p", staged);
    const commit = git(root, args);
    if (!commit.ok) return null;
    const id = `${stamp()}-${randomBytes(2).toString("hex")}-${slug(reason)}`;
    // One line per ref: git refuses the whole update when a ref is named twice (the same branch from two readings of the
    // command, or two branch names that shorten alike), and a name that is not a branch must not cost the others their tips.
    const main = `${PREFIX}${id}`;
    const refs = new Map([[main, commit.out]]);
    const from = new Map(); // the snapshot's ref -> the name the command gave
    const lost = [];
    if (branches.length || named.length) {
      const all = new Map(run(root, ["for-each-ref", "--format=%(refname) %(objectname)"]).out.split(/\r?\n/).filter(Boolean).map((l) => l.split(" ")));
      const lower = new Map([...all].map(([ref, sha]) => [ref.toLowerCase(), sha]));
      for (const [name, full] of [...branches.map((b) => [b, `refs/heads/${b}`]), ...named.map((r) => [r, r])]) {
        // as written, then as a file system that ignores case finds it, then as git itself reads it (`@{-1}`, HEAD)
        let sha = all.get(full) ?? lower.get(full.toLowerCase());
        if (!sha && !name.startsWith("-")) {
          const rev = run(root, ["rev-parse", "--verify", "-q", `${name}^{commit}`]);
          if (rev.ok) sha = rev.out;
        }
        if (!sha) {
          if (UNREAD.test(name)) lost.push(name); // a plain name that is no branch here has no tip to lose
          continue;
        }
        let ref = `${main}-branch-${slug(name)}`;
        for (let n = 2; refs.has(ref) && refs.get(ref) !== sha; n++) ref = `${main}-branch-${slug(name)}-${n}`;
        refs.set(ref, sha);
        from.set(ref, name);
      }
    }
    if (stashes) {
      run(root, ["stash", "list", "--format=%H"]).out.split(/\r?\n/).filter(Boolean).forEach((h, i) => {
        refs.set(`${main}-stash-${i}`, h);
        from.set(`${main}-stash-${i}`, `stash@{${i}}`);
      });
    }
    // All of it in one go. When git refuses that, the working copy first (the caller is told a snapshot exists only when its
    // ref really does), then each tip alone, and the ones git still refuses are reported (until 2.29.11 they were lost unsaid).
    const all = [...refs].map(([ref, sha]) => `create ${ref} ${sha}`).join("\n");
    if (!run(root, ["update-ref", "--stdin"], undefined, `${all}\n`).ok) {
      if (!run(root, ["update-ref", main, commit.out]).ok) return null;
      for (const [ref, sha] of refs) if (ref !== main && !run(root, ["update-ref", ref, sha]).ok) lost.push(from.get(ref));
    }
    const missing = holes();
    prune(root, store);
    return { id, ref: main, commit: commit.out, lost, ...missing, store, noIndex };
  } finally {
    rmSync(index, { force: true });
  }
}

// The newest working-copy snapshot: { id, ref, commit, tree, parents } (parents as git prints them, space-separated), or null.
function newest(root) {
  const r = git(root, ["for-each-ref", "--sort=-refname", "--format=%(refname)%09%(objectname)%09%(tree)%09%(parent)%09%(contents:subject)", PREFIX]);
  if (!r.ok || !r.out) return null;
  const rows = r.out.split("\n").map((l) => l.split("\t"));
  const names = new Set(rows.map(([ref]) => ref));
  const hit = rows.find(([ref, , , , subject]) => subject?.startsWith("kit snapshot:") && !ridesWith(ref, names));
  return hit ? { id: hit[0].slice(PREFIX.length), ref: hit[0], commit: hit[1], tree: hit[2], parents: hit[3] ?? "" } : null;
}

// Working-copy snapshots, newest first: [{ id, ref, time, reason }]. Branch and stash refs ride along with their snapshot.
export function listSnapshots(dir) {
  const root = repoRoot(dir);
  if (!root) return [];
  const r = git(root, ["for-each-ref", "--sort=-refname", "--format=%(refname)%09%(creatordate:iso)%09%(contents:subject)", PREFIX]);
  if (!r.ok || !r.out) return [];
  const rows = r.out.split("\n").map((l) => l.split("\t"));
  const names = new Set(rows.map(([ref]) => ref));
  return rows
    .filter(([ref, , subject]) => subject?.startsWith("kit snapshot:") && !ridesWith(ref, names))
    .map(([ref, time, subject]) => ({ id: ref.slice(PREFIX.length), ref, time, reason: subject.replace(/^kit snapshot:\s*/, "") }));
}

// A snapshot a hands-off command relied on, which the owner has not been shown yet (trust-lib.mjs, keptSnapshotsFile), is
// never cleared away and does not use up one of the newest-20 places.
function prune(root, store) {
  const all = git(root, ["for-each-ref", "--sort=-refname", "--format=%(refname)", PREFIX]).out.split("\n").filter(Boolean);
  const names = new Set(all);
  let kept = new Set();
  try {
    kept = new Set(readFileSync(keptSnapshotsFile(store), "utf8").split(/\r?\n/).filter(Boolean));
  } catch {
    /* no list: nothing is waiting to be shown */
  }
  const main = all.filter((r) => !ridesWith(r, names) && !kept.has(r.slice(PREFIX.length)));
  const drop = [];
  for (const old of main.slice(KEEP)) {
    const base = old.slice(PREFIX.length);
    for (const r of all) if (r === old || r.startsWith(`${PREFIX}${base}-branch-`) || r.startsWith(`${PREFIX}${base}-stash-`)) drop.push(`delete ${r}`);
  }
  if (drop.length) git(root, ["update-ref", "--stdin"], undefined, drop.join("\n") + "\n");
}

// Put the snapshot's files back (all of them, or one path). The current state is saved first, so a restore can be undone.
// Files created after the snapshot are left alone; nothing is deleted. With `staged`, the files come back as they were STAGED
// when the snapshot was saved (content staged and then changed, 2.30.0); a snapshot that holds no such content says so.
export function restoreSnapshot(dir, id, path = ".", { staged = false } = {}) {
  const root = repoRoot(dir);
  if (!root) throw new Error("not a git project");
  const main = id.startsWith(PREFIX) ? id : `${PREFIX}${id}`;
  if (!git(root, ["rev-parse", "--verify", "-q", main]).ok) throw new Error(`no snapshot called ${id}`);
  const ref = staged ? `${main}^2` : main;
  if (staged && !git(root, ["log", "-1", "--format=%s", ref]).out.split(/\r?\n/).some((l) => l.startsWith("kit snapshot index:"))) throw new Error(`snapshot ${id} holds no staged content of its own (nothing was staged apart from the working copy and the last commit when it was saved)`);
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
  return main;
}

// ---------- what to save before a command (the snapshot hook) ----------
// Every place a command line could destroy work: { risky, db, del, unknown, many, saves: [{ lists, branches, refs, stashes,
// worktree, strict, own, history, nested }] }. Git commands are read with the guards' own reader, in the shell the command
// runs in and in the other one too (a snapshot too many is harmless, one too few is not). `lists` are the folders to step
// through from the session's folder to where that command may run (ship-detect.mjs, folderTrail: every choice of the folder
// changes before it). `unknown` is true when, read in the command's own shell, a folder could not be read from it (cd $X,
// popd, GIT_DIR=, --git-dir), `many` when it changes folder more often than is followed. The older quick look (delete-lib.mjs,
// riskOf) stays as a second trigger: it knows deletes, overwrites and SQL, which may run after any `cd` on the line. `strict`
// marks a save that only a git project can hold (files deleted or replaced): a folder that is not one is then a place nothing
// was saved. `own` marks what was read in the command's own shell: only that reading may say a snapshot falls short (a name
// that could not be read, `history` no snapshot holds, `nested` repositories it reaches into); the other is an extra.
export function snapshotPlan(command, ps = false) {
  const quick = riskOf(command);
  const plan = { risky: quick.risky, db: Boolean(quick.db), del: Boolean(quick.del), unknown: false, many: false, saves: [] };
  for (const mode of [ps, !ps]) {
    const own = mode === ps;
    const trail = folderTrail(command);
    const note = (where) => {
      if (where.unknown && own) plan.unknown = true;
      if (where.many && own) plan.many = true;
      return where.lists;
    };
    for (const { cmd, args } of commandsIn(command, mode)) {
      if (trail.step(cmd, args) || cmd !== "git") continue;
      const risk = gitRisk(args);
      if (!risk) continue;
      const { dirs, elsewhere } = gitSubcommand(args);
      plan.risky = true;
      plan.saves.push({ lists: note(trail.runs(dirs, elsewhere, true)), branches: risk.branches ?? [], refs: risk.refs ?? [], stashes: Boolean(risk.stashes), worktree: risk.worktree ?? null, strict: false, own, history: Boolean(risk.history), nested: Boolean(risk.nested) });
    }
    if (quick.risky) plan.saves.push({ lists: note(trail.runs([], false, true)), branches: quick.branches, refs: [], stashes: quick.stashes, worktree: null, strict: plan.del, own: false, history: false, nested: false });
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
// command that puts nothing at risk. { key, saved: [{ dir, id, repos, ignored, more, whole }], missed: [why], unknown, db,
// dumps, dbMissed } (trust-lib.mjs, readReceipt, says what each means). A receipt that says nothing was saved is written
// before the saving starts, so a crash is never read as a save. Any receipt already there for this command is cleared first,
// whatever the command: one left by something else (a script, an older run) must never be believed (2.29.11).
export function saveBefore({ command, cwd, root, key, ps = false, reuse = false }) {
  clearReceipt(root, key);
  const receipt = { key, saved: [], missed: [], unknown: false, db: 0, dumps: 0, dbMissed: false };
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
  if (plan.many) missed.add("it changes folder more often than the kit follows, so no snapshot is sure to hold it");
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
      const t = targets.get(id(top)) ?? { top, branches: new Set(), refs: new Set(), must: new Set(), stashes: false, nested: false, git: false, whole: false };
      for (const b of s.branches) t.branches.add(b);
      for (const r of s.refs) t.refs.add(r);
      if (s.own) for (const n of [...s.branches, ...s.refs]) t.must.add(n);
      if (s.stashes) t.stashes = true;
      if (s.own && s.nested) t.nested = true;
      if (s.own && !s.strict) t.git = true;
      if (s.worktree) t.whole = true;
      if (s.own && s.history) missed.add("the old history it removes is not something a snapshot holds");
      targets.set(id(top), t);
    }
  }
  const reason = command.replace(/\s+/g, " ").slice(0, 60);
  for (const t of targets.values()) {
    const snap = saveSnapshot(t.top, reason, { branches: [...t.branches], refs: [...t.refs], stashes: t.stashes, gaps: true, reuse });
    if (!snap) {
      missed.add("git could not save a snapshot");
      continue;
    }
    receipt.saved.push({ dir: t.top, id: snap.id, repos: snap.repos, ignored: snap.ignored, more: snap.more, whole: t.whole, store: snap.store, noIndex: snap.noIndex });
    if (snap.lost.some((n) => t.must.has(n) || n.startsWith("stash@{"))) missed.add("the tip of a branch, ref or stash it drops could not be kept (its name could not be read from the command, or git refused)");
    // git's own setting can send a reset or a checkout into the repositories inside this one, with nothing on the command line
    const into = t.nested || (t.git && snap.repos.length > 0 && git(t.top, ["config", "--type=bool", "--get", "submodule.recurse"]).out === "true");
    if (into && snap.repos.length) missed.add(`it also reaches into a git repository inside this one ("${snap.repos[0]}"), and a snapshot does not hold what is inside one`);
  }
  if (plan.db) {
    const words = command.split(/\s+/).map((a) => a.replace(/^["']|["']$/g, ""));
    for (const p of places.values()) receipt.db += backupDatabases(p, words).length;
    receipt.dumps = dumpLocalDatabases(cwd, command).length; // a database server is dumped once, whatever folder the command names
    // a database on a server is kept only by a dump of it: a copy of some database FILE in the project says nothing about it
    receipt.dbMissed = ON_SERVER.test(command) && receipt.dumps < Math.max(1, dumpPlans(command).length);
  }
  receipt.missed = [...missed];
  writeReceipt(root, receipt);
  return receipt;
}

// ---------- database dumps (Postgres, MySQL on this computer) ----------
const LOCAL = /^(localhost|127\.0\.0\.1|::1|\[::1\])$/i;
// The command names a database that lives on a server (here or elsewhere): its client program, or an address.
const ON_SERVER = /(^|[\s;&|(`'"\\/])(psql|mysql|mariadb)(\.exe)?(?=$|[\s"'])|\b(postgres(ql)?|mysql|mariadb):\/\//i;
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
