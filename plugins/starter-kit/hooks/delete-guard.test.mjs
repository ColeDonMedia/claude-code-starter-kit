// Deleting code and data: the safety guard asks before a delete removes a folder or file that holds code (in Bash and
// PowerShell), lets rebuildable folders and folders with no code go, and before any risky command the snapshot hook
// keeps a snapshot of the unsaved work (and of a stash or branch about to be dropped) and a copy of the local database file,
// so a wrong "yes" can be undone. Run: node --test plugins/starter-kit/hooks/delete-guard.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hookPath } from "../scripts/test-via-gate.mjs";
import { backupDatabases, listSnapshots, restoreSnapshot, saveSnapshot } from "../scripts/snapshot-lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const GUARD = hookPath(HERE, "safety-guard.mjs");
const SNAPSHOT = hookPath(HERE, "snapshot-guard.mjs");
const SNAP_CLI = join(HERE, "..", "scripts", "snapshot.mjs");

function makeRepo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "kit-del-")));
  const files = {
    "src/app.js": "export const a = 1;\n",
    "src/lib/money.js": "export const income = () => 0;\n",
    "docs/guide.md": "# guide\n",
    "README.md": "# app\n",
    ".gitignore": "node_modules\ndist\n.env\n*.db\n.claude/backups\n",
    "data/app.db": "SQLITE FAKE CONTENT",
  };
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), t);
  }
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { stdio: "pipe", encoding: "utf8" });
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "base");
  // rebuildable and scratch folders, never committed
  for (const f of ["node_modules/x/index.js", "dist/out.js", "scratch/notes.txt"]) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), "x");
  }
  return { dir, git };
}

// The safety guard's answer. With snapshots, the snapshot hook runs on the same command first, as the gate runs both.
function decide(dir, command, tool = "Bash", { snapshots = false } = {}) {
  const run = (hook) =>
    spawnSync("node", [hook], {
      input: JSON.stringify({ tool_name: tool, tool_input: { command }, cwd: dir }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, KIT_DATA_DIR: dir },
      encoding: "utf8",
    });
  if (snapshots) assert.equal(run(SNAPSHOT).stdout, "", "the snapshot hook never answers or blocks");
  const r = run(GUARD);
  if (!r.stdout) return { d: "allow", reason: "" };
  const o = JSON.parse(r.stdout).hookSpecificOutput;
  return { d: o.permissionDecision, reason: o.permissionDecisionReason };
}

test("deleting a folder or file that holds committed code asks first, in every spelling", () => {
  const { dir } = makeRepo();
  try {
    const bash = ["rm -rf src", "rm -r src/lib", "rm -rf ./src", "rm -rf src/", "rm -rf src/*", "rm -rf docs src", "rm -rf README.md src", `rm -rf "${dir}/src"`, "sudo rm -rf src", "ls && rm -rf src", "bash -c 'rm -rf src'", "find src -delete", "find . -name '*.js' -delete", `node -e "require('fs').rmSync('src',{recursive:true,force:true})"`, `python3 -c "import shutil; shutil.rmtree('src')"`];
    const pwsh = ["Remove-Item -Recurse -Force src", "Remove-Item src -Recurse", "Remove-Item -Path .\\src -Recurse -Force", "ri -r src", "rm -r -fo src", "cmd /c rd /s /q src", "rmdir /s /q src"];
    const got = [...bash.map((c) => [c, decide(dir, c)]), ...pwsh.map((c) => [c, decide(dir, c, "PowerShell")])];
    const missed = got.filter(([, r]) => r.d === "allow").map(([c]) => c);
    assert.deepEqual(missed, [], `allowed without asking: ${missed.join(" | ")}`);
    assert.match(decide(dir, "rm -rf src").reason, /rm-code/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rebuildable folders, untracked scratch and paths that don't exist are deleted without asking", () => {
  const { dir } = makeRepo();
  try {
    const ok = ["rm -rf node_modules", "rm -rf dist", "rm -rf scratch", "rm -rf no-such-folder", "rm -f src/app.js.bak", "Remove-Item -Recurse -Force node_modules", "rm -rf /tmp/kit-build-xyz", "rm -rf .svelte-kit build coverage"];
    const asked = ok.filter((c) => decide(dir, c, c.startsWith("Remove-Item") ? "PowerShell" : "Bash").d !== "allow");
    assert.deepEqual(asked, [], `asked for: ${asked.join(" | ")}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("deleting a folder with unsaved, never-committed code asks first", () => {
  const { dir } = makeRepo();
  try {
    mkdirSync(join(dir, "src", "new-feature"));
    writeFileSync(join(dir, "src", "new-feature", "draft.js"), "export const draft = true;\n");
    mkdirSync(join(dir, "fresh"));
    writeFileSync(join(dir, "fresh", "work.js"), "x");
    assert.notEqual(decide(dir, "rm -rf src/new-feature").d, "allow");
    assert.match(decide(dir, "rm -rf src/new-feature").reason, /DELETES CODE.*draft.js/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("before a risky command is asked, a snapshot of the unsaved work is saved and can be restored", () => {
  const { dir } = makeRepo();
  try {
    writeFileSync(join(dir, "src", "app.js"), "export const a = 2; // unsaved edit\n");
    writeFileSync(join(dir, "src", "brand-new.js"), "export const n = 1;\n");
    const r = decide(dir, "git reset --hard", "Bash", { snapshots: true });
    assert.equal(r.d, "ask");
    assert.match(r.reason, /snapshot/i);
    const snaps = listSnapshots(dir);
    assert.equal(snaps.length, 1);
    assert.match(snaps[0].reason, /git reset --hard/);
    // the worst happens
    execFileSync("git", ["-C", dir, "reset", "-q", "--hard"]);
    rmSync(join(dir, "src", "brand-new.js"));
    const text = () => readFileSync(join(dir, "src", "app.js"), "utf8").replace(/\r\n/g, "\n"); // git may write Windows line ends
    assert.equal(text(), "export const a = 1;\n");
    restoreSnapshot(dir, snaps[0].id);
    assert.equal(text(), "export const a = 2; // unsaved edit\n");
    assert.ok(existsSync(join(dir, "src", "brand-new.js")));
    // restoring first saved the state it replaced
    assert.equal(listSnapshots(dir).length, 2);
    // the snapshot never includes ignored files (secrets, packages) and never touches the branch
    writeFileSync(join(dir, ".env"), "SECRET=1");
    const s = saveSnapshot(dir, "test");
    const tree = execFileSync("git", ["-C", dir, "ls-tree", "-r", "--name-only", s.ref], { encoding: "utf8" });
    assert.doesNotMatch(tree, /\.env|node_modules|dist\//);
    assert.equal(execFileSync("git", ["-C", dir, "log", "--oneline"], { encoding: "utf8" }).trim().split("\n").length, 1);
    assert.equal(execFileSync("git", ["-C", dir, "status", "--porcelain"], { encoding: "utf8" }).includes("M src/app.js"), true, "the working copy is untouched");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a stash or branch about to be dropped is kept in the snapshot", () => {
  const { dir, git } = makeRepo();
  try {
    writeFileSync(join(dir, "src", "app.js"), "stashed work\n");
    git("stash", "-q");
    git("branch", "experiment");
    git("checkout", "-q", "experiment");
    writeFileSync(join(dir, "src", "exp.js"), "x");
    git("add", "-A");
    git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "exp");
    const expTip = git("rev-parse", "experiment").trim();
    git("checkout", "-q", "-");
    assert.equal(decide(dir, "git stash drop", "Bash", { snapshots: true }).d, "ask");
    assert.equal(decide(dir, "git branch -D experiment", "Bash", { snapshots: true }).d, "ask");
    const refs = git("for-each-ref", "--format=%(objectname) %(refname)", "refs/kit-snapshots/");
    assert.ok(refs.includes(expTip), "the branch tip is kept");
    assert.match(refs, /stash/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("before destructive SQL or a database reset, the local database file is copied", () => {
  const { dir } = makeRepo();
  try {
    assert.equal(decide(dir, "sqlite3 data/app.db 'DROP TABLE users'", "Bash", { snapshots: true }).d, "ask");
    const backups = join(dir, ".claude", "backups");
    const runs = readdirSync(backups).filter((f) => f !== ".gitignore");
    assert.equal(runs.length, 1);
    assert.equal(readFileSync(join(backups, runs[0], "data", "app.db"), "utf8"), "SQLITE FAKE CONTENT");
    assert.equal(readFileSync(join(backups, ".gitignore"), "utf8").trim(), "*", "the backups folder ignores itself");
    const r = decide(dir, "npx prisma migrate reset", "Bash", { snapshots: true });
    assert.match(r.reason, /copy or dump of any local database\) is saved first/);
    assert.equal(readdirSync(backups).filter((f) => f !== ".gitignore").length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("snapshot.mjs lists snapshots in plain words and old ones are pruned", () => {
  const { dir } = makeRepo();
  try {
    for (let i = 0; i < 23; i++) {
      writeFileSync(join(dir, "src", "app.js"), `v${i}\n`);
      saveSnapshot(dir, `edit ${i}`);
    }
    assert.equal(listSnapshots(dir).length, 20, "keeps the newest 20");
    const out = spawnSync(process.execPath, [SNAP_CLI, "--list", "--project", dir], { encoding: "utf8" }).stdout;
    assert.match(out, /edit 22/);
    assert.doesNotMatch(out, /edit 0\b/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("outside a git project, deleting a folder of code asks too; rebuildable folders pass", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "kit-del-nogit-")));
  try {
    mkdirSync(join(dir, "code"));
    writeFileSync(join(dir, "code", "main.c"), "int main(){}");
    assert.notEqual(decide(dir, "rm -rf code").d, "allow");
    assert.equal(decide(dir, "rm -rf node_modules").d, "allow");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the snapshot hook saves before risky commands only, and stays silent", () => {
  const { dir } = makeRepo();
  try {
    for (const c of ["ls", "git status", "rm -rf node_modules dist", "npm test", "git commit -m 'tidy'"]) decide(dir, c, "Bash", { snapshots: true });
    assert.equal(listSnapshots(dir).length, 0, "no snapshot for safe commands");
    decide(dir, "Remove-Item -Recurse -Force src", "PowerShell", { snapshots: true });
    assert.equal(listSnapshots(dir).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("copies and snapshots made in the same second stay separate and in order (fast machines)", () => {
  const { dir } = makeRepo();
  try {
    backupDatabases(dir, ["data/app.db"]);
    backupDatabases(dir, ["data/app.db"]);
    assert.equal(readdirSync(join(dir, ".claude", "backups")).filter((f) => f !== ".gitignore").length, 2, "two copies, two folders");
    for (const n of [1, 2, 3]) {
      writeFileSync(join(dir, "src", "app.js"), `v${n}\n`);
      saveSnapshot(dir, `quick ${n}`);
    }
    assert.deepEqual(listSnapshots(dir).map((s) => s.reason), ["quick 3", "quick 2", "quick 1"], "newest first, even within one second");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a local Postgres or MySQL database named in a destructive command is dumped first; one elsewhere never is", async () => {
  const { dumpPlans, dumpLocalDatabases } = await import("../scripts/snapshot-lib.mjs");
  assert.deepEqual(dumpPlans("psql postgres://app:pw@localhost:5432/shop -c 'DROP TABLE orders'").map((p) => [p.tool, p.name]), [["pg_dump", "shop"]]);
  assert.deepEqual(dumpPlans("psql -h 127.0.0.1 -U app -d shop -c 'TRUNCATE orders'").map((p) => [p.tool, p.name]), [["pg_dump", "shop"]]);
  assert.deepEqual(dumpPlans("mysql -u root -psecret shop -e 'DROP TABLE orders'").map((p) => [p.tool, p.name]), [["mysqldump", "shop"]]);
  assert.deepEqual(dumpPlans("mysql://root:pw@localhost/shop").map((p) => p.tool), ["mysqldump"]);
  assert.deepEqual(dumpPlans("psql postgres://app:pw@db.example.com/shop -c 'DROP TABLE x'"), [], "never a database on another computer");
  assert.deepEqual(dumpPlans("psql -h db.example.com -d shop"), []);
  const { dir } = makeRepo();
  try {
    const calls = [];
    const fake = (tool, args) => (calls.push([tool, ...args]), { status: 0, stdout: "-- dump of shop\nCREATE TABLE orders();\n" });
    const files = dumpLocalDatabases(dir, "psql postgres://app:pw@localhost/shop -c 'DROP TABLE orders'", fake);
    assert.equal(files.length, 1);
    assert.match(readFileSync(join(dir, files[0]), "utf8"), /CREATE TABLE orders/);
    assert.equal(calls[0][0], "pg_dump");
    const missing = dumpLocalDatabases(dir, "psql -d shop -c 'DROP TABLE x'", () => ({ status: null, error: new Error("ENOENT") }));
    assert.deepEqual(missing, [], "no dump tool installed: nothing written, nothing fails");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("dump safety: a database name cannot leave the backup folder, a MySQL password never goes on the command line, old dumps are pruned", async () => {
  const { dumpPlans, dumpLocalDatabases } = await import("../scripts/snapshot-lib.mjs");
  const evil = dumpPlans("psql -d ../../../foo -c 'DROP TABLE x'");
  assert.equal(evil.length, 1);
  assert.match(evil[0].name, /^[A-Za-z0-9._-]+$/, "no slashes in the name that becomes a file name");
  assert.ok(!evil[0].name.includes("/") && !evil[0].name.startsWith(".."));
  const my = dumpPlans("mysql -u root -psecret shop -e 'DROP TABLE orders'")[0];
  assert.ok(!my.args.some((a) => /secret/.test(a)), "the password must not be on the command line");
  assert.equal(my.env.MYSQL_PWD, "secret");
  // Built from pieces, so this file holds no address with a password in it (the kit's own secret scan reads it at every commit).
  const withPassword = (scheme, user, password, rest) => [scheme, "://", user, ":", password, "@", rest].join("");
  const url = dumpPlans(withPassword("mysql", "root", "pw%21", "localhost/shop"))[0];
  assert.ok(!url.args.some((a) => /^-p/.test(a)));
  assert.equal(url.env.MYSQL_PWD, "pw!");
  const pg = dumpPlans(`psql ${withPassword("postgres", "app", "pg%21pw", "localhost:5432/shop")} -c 'DROP TABLE x'`)[0];
  assert.ok(!pg.args.some((a) => /pg%21pw|pg!pw/.test(a)), "the pg_dump password must not be on the command line either");
  assert.equal(pg.env.PGPASSWORD, "pg!pw");
  assert.ok(pg.args.includes("postgres://app@localhost:5432/shop"), pg.args.join(" "));
  const { dir } = makeRepo();
  try {
    let seen;
    const fake = (tool, args, opts) => ((seen = opts), { status: 0, stdout: "-- dump\n" });
    const files = dumpLocalDatabases(dir, "psql -d ../../../foo -c 'DROP TABLE x'", fake);
    assert.equal(files.length, 1);
    assert.ok(files[0].startsWith(".claude/backups/") && !files[0].includes(".."), files[0]);
    dumpLocalDatabases(dir, "mysql -u root -psecret shop -e 'DROP TABLE orders'", fake);
    assert.equal(seen.env.MYSQL_PWD, "secret");
    const base = join(dir, ".claude", "backups");
    for (let i = 0; i < 15; i++) mkdirSync(join(base, `2020010${i % 10}-0000${String(i).padStart(2, "0")}-aaaa-dump`), { recursive: true });
    dumpLocalDatabases(dir, "psql -d shop -c 'DROP TABLE x'", fake);
    assert.ok(readdirSync(base).filter((n) => n !== ".gitignore").length <= 10, "only the newest 10 dump folders are kept");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---- RA-8 (run audit of 2026-11-30): the question said "saved first" for commands the snapshot hook never saw ----
const fwd = (p) => p.replace(/\\/g, "/");
const snapText = (dir, ref, file) => execFileSync("git", ["-C", dir, "show", `${ref}:${file}`], { encoding: "utf8" }).replace(/\r\n/g, "\n");

test("a risky git command is snapshotted first however it is spelled: a ref before `--`, git's own options before the subcommand", () => {
  const { dir } = makeRepo();
  try {
    const edit = "export const a = 2; // unsaved edit\n";
    writeFileSync(join(dir, "src", "app.js"), edit);
    const cases = [
      ["git checkout HEAD -- src/app.js", "Bash"],
      ["git -C . reset --hard", "Bash"],
      ["git --no-pager reset --hard", "Bash"],
      ["git -c core.pager=cat clean -fd", "Bash"],
      ["git -C . checkout HEAD -- src/app.js", "PowerShell"],
      ["git.exe --no-pager restore src/app.js", "PowerShell"],
    ];
    const missed = [];
    for (const [c, tool] of cases) {
      const before = listSnapshots(dir).length;
      assert.equal(decide(dir, c, tool, { snapshots: true }).d, "ask", c);
      const snaps = listSnapshots(dir);
      if (snaps.length !== before + 1 || snapText(dir, snaps[0].ref, "src/app.js") !== edit) missed.push(c);
    }
    assert.deepEqual(missed, [], `asked about with no snapshot saved first: ${missed.join(" | ")}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the snapshot is saved in the folder git really runs in: `git -C`, a `cd` first, a subfolder", () => {
  const a = makeRepo();
  const b = makeRepo();
  try {
    const edit = "export const a = 3; // unsaved edit in the other project\n";
    writeFileSync(join(b.dir, "src", "app.js"), edit);
    const other = fwd(b.dir);
    for (const c of [`git -C "${other}" reset --hard`, `cd "${other}" && git reset --hard`, `cd "${other}" && git checkout -- .`]) {
      const before = listSnapshots(b.dir).length;
      assert.equal(decide(a.dir, c, "Bash", { snapshots: true }).d, "ask", c);
      const snaps = listSnapshots(b.dir);
      assert.equal(snaps.length, before + 1, `no snapshot in the other project for: ${c}`);
      assert.equal(snapText(b.dir, snaps[0].ref, "src/app.js"), edit);
    }
    // a subfolder of the same project: one snapshot, of the whole project
    writeFileSync(join(a.dir, "README.md"), "# edited\n");
    const before = listSnapshots(a.dir).length;
    decide(a.dir, "cd src && git checkout -- .", "Bash", { snapshots: true });
    const snaps = listSnapshots(a.dir);
    assert.equal(snaps.length, before + 1);
    assert.equal(snapText(a.dir, snaps[0].ref, "README.md"), "# edited\n");
  } finally {
    rmSync(a.dir, { recursive: true, force: true });
    rmSync(b.dir, { recursive: true, force: true });
  }
});

test("git worktree remove --force: that worktree's unsaved work is snapshotted first", () => {
  const { dir, git } = makeRepo();
  const wt = realpathSync(mkdtempSync(join(tmpdir(), "kit-del-wt-")));
  try {
    rmSync(wt, { recursive: true, force: true }); // git makes the folder itself
    git("worktree", "add", "-q", wt, "-b", "side");
    const edit = "export const a = 4; // unsaved work in the worktree\n";
    writeFileSync(join(wt, "src", "app.js"), edit);
    const r = decide(dir, `git worktree remove --force "${fwd(wt)}"`, "Bash", { snapshots: true });
    assert.equal(r.d, "ask");
    assert.match(r.reason, /worktree-force/);
    assert.ok(listSnapshots(dir).some((s) => snapText(dir, s.ref, "src/app.js") === edit), "no snapshot holds the worktree's unsaved edit");
    assert.match(r.reason, /is saved first/);
  } finally {
    rmSync(wt, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a branch about to be moved or deleted keeps its old tip, every branch named", () => {
  const { dir, git } = makeRepo();
  try {
    const tips = {};
    for (const name of ["one", "two", "three", "four", "five"]) {
      git("checkout", "-q", "-b", name);
      writeFileSync(join(dir, "src", `${name}.js`), name);
      git("add", "-A");
      git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", name);
      tips[name] = git("rev-parse", name).trim();
      git("checkout", "-q", "-");
    }
    for (const c of ["git branch -D one two", "git branch -f three HEAD", "git checkout -B four", "git switch -C five"]) assert.equal(decide(dir, c, "Bash", { snapshots: true }).d, "ask", c);
    const refs = git("for-each-ref", "--format=%(objectname) %(refname)", "refs/kit-snapshots/");
    const lost = Object.entries(tips).filter(([, sha]) => !refs.includes(sha)).map(([name]) => name);
    assert.deepEqual(lost, [], `branch tips not kept: ${lost.join(", ")}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the question says the work is saved first only when a snapshot really was saved", () => {
  const { dir } = makeRepo();
  const plain = realpathSync(mkdtempSync(join(tmpdir(), "kit-del-nogit-")));
  try {
    // the snapshot hook did not run (switched off, or it failed): no claim
    const alone = decide(dir, "git reset --hard");
    assert.equal(alone.d, "ask");
    assert.doesNotMatch(alone.reason, /is saved first/);
    assert.match(alone.reason, /NOT saved/);
    // it ran and saved
    const saved = decide(dir, "git reset --hard", "Bash", { snapshots: true });
    assert.match(saved.reason, /is saved first/);
    assert.doesNotMatch(saved.reason, /NOT saved|local database/);
    // not a git project: nothing can be saved
    mkdirSync(join(plain, "code"));
    writeFileSync(join(plain, "code", "main.c"), "int main(){}");
    const nogit = decide(plain, "rm -rf code", "Bash", { snapshots: true });
    assert.notEqual(nogit.d, "allow");
    assert.doesNotMatch(nogit.reason, /is saved first/);
    assert.match(nogit.reason, /NOT saved/);
    // a folder the command reader cannot follow
    const lost = decide(dir, "cd $KIT_NO_SUCH_FOLDER_VAR && git reset --hard", "Bash", { snapshots: true });
    assert.notEqual(lost.d, "allow");
    assert.doesNotMatch(lost.reason, /is saved first/);
    assert.match(lost.reason, /NOT saved/);
    // git clean -x deletes what git ignores, and no snapshot holds that
    const cleanX = decide(dir, "git clean -fdx", "Bash", { snapshots: true });
    assert.match(cleanX.reason, /is saved first/);
    assert.match(cleanX.reason, /ignores? are NOT in/);
    assert.doesNotMatch(decide(dir, "git clean -fd", "Bash", { snapshots: true }).reason, /ignores? are NOT in/);
    // a database that is not a local file and cannot be dumped: no claim of a copy
    rmSync(join(dir, "data", "app.db"));
    const db = decide(dir, "psql -h db.example.com -d shop -c 'DROP TABLE orders'", "Bash", { snapshots: true });
    assert.equal(db.d, "ask");
    assert.doesNotMatch(db.reason, /copy or dump of any local database\) is saved first/);
    assert.match(db.reason, /database was NOT copied/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(plain, { recursive: true, force: true });
  }
});

// Found while fixing RA-8: the snapshot's name is made from the command, git refuses a ref that ends in a dot or `.lock` or
// holds `..`, and that refusal was ignored. So `git checkout -- .` (the commonest way to discard work) was never snapshotted.
test("a snapshot is saved whatever the command ends with: a dot, two dots, .lock", () => {
  const { dir } = makeRepo();
  try {
    writeFileSync(join(dir, "src", "app.js"), "export const a = 6; // unsaved edit\n");
    const missed = [];
    for (const c of ["git checkout -- .", "git checkout .", "git restore .", "git clean -fd ..", "rm -rf src/..", "git checkout -- package.lock"]) {
      const before = listSnapshots(dir).length;
      const r = decide(dir, c, "Bash", { snapshots: true });
      if (listSnapshots(dir).length !== before + 1 || !/is saved first/.test(r.reason)) missed.push(c);
    }
    assert.deepEqual(missed, [], `no snapshot, or no word of one, for: ${missed.join(" | ")}`);
    for (const reason of [".", "..", "a..b", "x.lock", "@{"]) {
      const before = listSnapshots(dir).length;
      assert.ok(saveSnapshot(dir, reason), `no snapshot for the reason "${reason}"`);
      assert.equal(listSnapshots(dir).length, before + 1, `the snapshot for the reason "${reason}" is not listed`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("through the whole gate, the snapshot is saved before the guard words its question", () => {
  const { dir } = makeRepo();
  const data = realpathSync(mkdtempSync(join(tmpdir(), "kit-del-data-")));
  try {
    writeFileSync(join(dir, "src", "app.js"), "export const a = 5; // unsaved edit\n");
    const r = spawnSync(process.execPath, [join(HERE, "gate.mjs"), "pre"], {
      input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "t", session_id: "s", cwd: dir, tool_input: { command: "git -C . reset --hard" } }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, KIT_DATA_DIR: data, STARTER_KIT_FLIGHT_DIR: data },
      encoding: "utf8",
    });
    const o = JSON.parse(r.stdout).hookSpecificOutput;
    assert.equal(o.permissionDecision, "ask");
    assert.match(o.permissionDecisionReason, /reset-hard/);
    assert.match(o.permissionDecisionReason, /is saved first/);
    assert.equal(listSnapshots(dir).length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(data, { recursive: true, force: true });
  }
});
