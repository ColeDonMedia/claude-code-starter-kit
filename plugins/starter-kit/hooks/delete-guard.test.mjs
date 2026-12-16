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
import { commandKey, receiptFile } from "../scripts/trust-lib.mjs";
import { shipActions } from "../scripts/ship-detect.mjs";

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
    const ok = ["rm -rf node_modules", "rm -rf dist", "rm -rf scratch", "rm -rf no-such-folder", "rm -f src/app.js.bak", "Remove-Item -Recurse -Force node_modules", "rm -rf /tmp/kit-build-xyz", "rm -rf .svelte-kit build coverage", "rm -rf .dart_tool Pods DerivedData _build .build"];
    for (const d of [".dart_tool/a.dart", "Pods/Lib/a.swift", "DerivedData/a.swift", "_build/dev/a.ex", ".build/a.swift"]) {
      mkdirSync(join(dir, dirname(d)), { recursive: true });
      writeFileSync(join(dir, d), "code\n");
    }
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
    // the words claim what was done and no more (2.29.11: "any local database" promised a server's data too)
    assert.match(r.reason, /copy of each local database file found\) is saved first/);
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
    const other = fwd(b.dir);
    for (const [i, c] of [`git -C "${other}" reset --hard`, `cd "${other}" && git reset --hard`, `cd "${other}" && git checkout -- .`].entries()) {
      // a new edit each time: since 2.30.0 the hook does not save a state twice that its newest snapshot already holds
      const edit = `export const a = ${3 + i}; // unsaved edit in the other project\n`;
      writeFileSync(join(b.dir, "src", "app.js"), edit);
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
    assert.doesNotMatch(db.reason, /database[^)]*\) is saved first/);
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
    for (const c of ["git checkout -- .", "git checkout .", "git restore .", "git clean -fd ..", "rm -rf src/lib/..", "git checkout -- package.lock"]) {
      const before = listSnapshots(dir).length;
      const r = decide(dir, c, "Bash", { snapshots: true });
      if (listSnapshots(dir).length !== before + 1 || !/is saved first/.test(r.reason)) missed.push(c);
    }
    assert.deepEqual(missed, [], `no snapshot, or no word of one, for: ${missed.join(" | ")}`);
    // Until 2.30.0 `rm -rf src/..` stood in the list above. It removes the whole project, the .git folder the snapshot is kept
    // in included: the snapshot is still taken under a name git accepts, and the question no longer calls the work saved.
    const before = listSnapshots(dir).length;
    const whole = decide(dir, "rm -rf src/..", "Bash", { snapshots: true });
    assert.equal(listSnapshots(dir).length, before + 1, "a snapshot is still taken for a command ending in two dots");
    assert.doesNotMatch(whole.reason, /is saved first/);
    assert.match(whole.reason, /NOT saved first.*\.git folder/);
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

// ---- Review of 2.29.10 (2026-11-30): six ways the question still said "saved first" with nothing to bring it back ----
const commitIn = (dir) => {
  const g = (...a) => execFileSync("git", ["-C", dir, ...a], { stdio: "pipe", encoding: "utf8" });
  g("init", "-q");
  g("add", "-A");
  g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "base");
  return g;
};

test("a branch or ref the command drops keeps its tip however it is named; a name that cannot be read is not called saved", () => {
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
    // `five` was the branch left last, so it is @{-1}; a remote-tracking branch points at `two`, which nothing else here drops
    git("update-ref", "refs/remotes/origin/gone", tips.two);
    const cases = { "git update-ref -d refs/heads/one": "one", "git branch -f -m two three": "three", "git branch -c -f two four": "four", "git branch -D @{-1}": "five", "git branch -D -r origin/gone": "two" };
    const lost = [];
    for (const [c, name] of Object.entries(cases)) {
      const r = decide(dir, c, "Bash", { snapshots: true });
      assert.equal(r.d, "ask", c);
      const refs = git("for-each-ref", "--format=%(objectname) %(refname)", "refs/kit-snapshots/");
      if (!refs.includes(tips[name])) lost.push(`${c} (the tip of ${name})`);
      else assert.match(r.reason, /is saved first/, c);
    }
    assert.deepEqual(lost, [], `said to be saved, but the tip is in no snapshot: ${lost.join(" | ")}`);
    for (const [c, tool] of [["git branch -D $KIT_NO_SUCH_BRANCH_VAR", "Bash"], ["git branch -D $kitNoSuchBranch", "PowerShell"]]) {
      const r = decide(dir, c, tool, { snapshots: true });
      assert.equal(r.d, "ask", c);
      assert.doesNotMatch(r.reason, /is saved first/, c);
      assert.match(r.reason, /NOT saved/, c);
    }
    // a branch that is simply not there loses nothing
    assert.match(decide(dir, "git branch -D no-such-branch", "Bash", { snapshots: true }).reason, /is saved first/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("when git refuses the snapshot's refs in one go, each is tried alone, and a tip that still cannot be kept is reported", () => {
  const { dir, git } = makeRepo();
  try {
    git("branch", "exp");
    const real = (d, args, env, input) => {
      const r = spawnSync("git", ["-C", d, ...args], { encoding: "utf8", input, env: env ? { ...process.env, ...env } : process.env });
      return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
    };
    const refused = { ok: false, out: "", err: "refused" };
    const batch = (args, input) => args[0] === "update-ref" && args[1] === "--stdin" && /^create /m.test(input ?? "");
    const first = saveSnapshot(dir, "batch refused", { branches: ["exp"], run: (d, args, env, input) => (batch(args, input) ? refused : real(d, args, env, input)) });
    assert.ok(first, "the working copy is saved");
    assert.deepEqual(first.lost, []);
    assert.match(git("for-each-ref", "--format=%(refname)", "refs/kit-snapshots/"), /-branch-exp/, "the branch tip is kept by the one-by-one try");
    const second = saveSnapshot(dir, "one tip refused", { branches: ["exp"], run: (d, args, env, input) => (batch(args, input) || (args[0] === "update-ref" && /-branch-/.test(args[1] ?? "")) ? refused : real(d, args, env, input)) });
    assert.ok(second, "the working copy is still saved");
    assert.deepEqual(second.lost, ["exp"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a snapshot saved before a branch or stash is dropped is in the list, and is counted when old ones are cleared", () => {
  const { dir, git } = makeRepo();
  try {
    git("branch", "exp");
    // the snapshot is named after the command, so its own name holds "-branch-" or "-stash-": it is still a snapshot
    for (const reason of ["git branch -D exp", "git stash drop", "git stash-branch-x"]) {
      const snap = saveSnapshot(dir, reason, { branches: ["exp"] });
      assert.ok(listSnapshots(dir).some((s) => s.id === snap.id), `not in the list: the snapshot saved before \`${reason}\``);
    }
    assert.equal(listSnapshots(dir).length, 3, "a kept branch tip is not a snapshot of its own");
    for (let i = 0; i < 18; i++) saveSnapshot(dir, "git branch -D exp", { branches: ["exp"] });
    assert.equal(listSnapshots(dir).length, 20, "the newest 20 are kept, whatever the command was");
    const kept = git("for-each-ref", "--format=%(refname)", "refs/kit-snapshots/").split(/\r?\n/).filter(Boolean);
    assert.equal(kept.length, 40, "each snapshot kept has its branch tip, and a cleared one leaves none behind");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a database on a server is never called copied because some other database file was", () => {
  const { dir } = makeRepo(); // data/app.db is there, and has nothing to do with the server the commands name
  try {
    for (const c of ["psql -d kit_no_such_database_for_this_test -c 'DROP TABLE orders'", "psql -h db.example.com -d shop -c 'DROP TABLE orders'"]) {
      const r = decide(dir, c, "Bash", { snapshots: true });
      assert.equal(r.d, "ask", c);
      assert.doesNotMatch(r.reason, /database[^)]*\) is saved first/, c);
      assert.match(r.reason, /database was NOT copied/, c);
    }
    // a database file the command itself names: copied, and said so in words that claim no more than that
    assert.match(decide(dir, "sqlite3 data/app.db 'DROP TABLE users'", "Bash", { snapshots: true }).reason, /copy of each local database file found\) is saved first/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("removing old git history is never called saved: no snapshot holds what no branch points to", () => {
  const { dir } = makeRepo();
  try {
    for (const c of ["git reflog expire --expire=now --all", "git gc --prune=now", "git prune --expire=now", "git filter-branch --tree-filter true HEAD", "git filter-repo --path src"]) {
      const r = decide(dir, c, "Bash", { snapshots: true });
      assert.equal(r.d, "ask", c);
      assert.doesNotMatch(r.reason, /is saved first/, c);
      assert.match(r.reason, /NOT saved/, c);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a git repository inside the project, and files git ignores, are not called saved when a command takes them", () => {
  const { dir } = makeRepo();
  try {
    const plain = decide(dir, "rm -rf src", "Bash", { snapshots: true });
    assert.match(plain.reason, /is saved first/);
    assert.doesNotMatch(plain.reason, /NOT/);
    // a repository of its own inside the project: the snapshot holds a pointer to it, never its files or its history
    const lib = join(dir, "pkgs", "lib");
    mkdirSync(lib, { recursive: true });
    writeFileSync(join(lib, "index.js"), "export const lib = 1;\n");
    commitIn(lib);
    writeFileSync(join(lib, "index.js"), "export const lib = 2; // unsaved\n");
    for (const c of ["rm -rf pkgs/lib", "rm -rf pkgs", "rm -rf pkgs/lib/index.js", "git clean -ffd", "git clean -f -f -d"]) {
      const r = decide(dir, c, "Bash", { snapshots: true });
      assert.equal(r.d, "ask", c);
      assert.doesNotMatch(r.reason, /is saved first/, c);
      assert.match(r.reason, /NOT saved/, c);
    }
    // one -f leaves a repository inside alone, and a delete somewhere else is still saved
    assert.match(decide(dir, "git clean -fd", "Bash", { snapshots: true }).reason, /is saved first/);
    assert.match(decide(dir, "rm -rf src", "Bash", { snapshots: true }).reason, /is saved first/);
    // a file git ignores inside the folder being deleted is in no snapshot, and the question names it
    writeFileSync(join(dir, "src", "local.db"), "x");
    const ignored = decide(dir, "rm -rf src", "Bash", { snapshots: true });
    assert.match(ignored.reason, /is saved first/);
    assert.match(ignored.reason, /ignores? are NOT in the snapshot[^.]*src\/local\.db/);
    assert.doesNotMatch(decide(dir, "rm -rf docs", "Bash", { snapshots: true }).reason, /ignores? are NOT in/, "nothing ignored is inside docs");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("git worktree remove --force: a file git ignores in that worktree is named as not in the snapshot", () => {
  const { dir, git } = makeRepo();
  const wt = realpathSync(mkdtempSync(join(tmpdir(), "kit-del-wt-")));
  try {
    rmSync(wt, { recursive: true, force: true });
    git("worktree", "add", "-q", wt, "-b", "side");
    const command = `git worktree remove --force "${fwd(wt)}"`;
    assert.doesNotMatch(decide(dir, command, "Bash", { snapshots: true }).reason, /ignores? are NOT in/, "nothing ignored is in the worktree yet");
    writeFileSync(join(wt, "local.db"), "x");
    const r = decide(dir, command, "Bash", { snapshots: true });
    assert.match(r.reason, /is saved first/);
    assert.match(r.reason, /ignores? are NOT in the snapshot/);
  } finally {
    rmSync(wt, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the snapshot follows every folder change on the line, and the question says so when there are too many to follow", () => {
  const { dir } = makeRepo();
  try {
    const deep = join(dir, "a", "b", "c", "d", "e");
    mkdirSync(deep, { recursive: true });
    mkdirSync(join(dir, "a", "x"));
    writeFileSync(join(deep, "main.js"), "export const deep = 1;\n");
    commitIn(deep);
    for (const [i, c] of ["cd a && cd b && cd c && cd d && cd e && git reset --hard", "cd a/b && (cd ../x && ls) && cd c/d/e && git reset --hard"].entries()) {
      // a new edit each time: since 2.30.0 the hook does not save a state twice that its newest snapshot already holds
      const edit = `export const deep = ${2 + i}; // unsaved edit\n`;
      writeFileSync(join(deep, "main.js"), edit);
      const before = listSnapshots(deep).length;
      assert.equal(decide(dir, c, "Bash", { snapshots: true }).d, "ask", c);
      const snaps = listSnapshots(deep);
      assert.equal(snaps.length, before + 1, `no snapshot in the folder git really runs in for: ${c}`);
      assert.equal(snapText(deep, snaps[0].ref, "main.js"), edit);
    }
    const many = decide(dir, `${"cd a && cd .. && ".repeat(4)}cd a && git reset --hard`, "Bash", { snapshots: true });
    assert.equal(many.d, "ask");
    assert.doesNotMatch(many.reason, /is saved first/);
    assert.match(many.reason, /NOT saved/);
    // the push gate and the secret guard follow folder changes with the same trail: the whole chain is one of the places they check
    assert.ok(shipActions("cd a && cd b && cd c && cd d && cd e && git push").dirs.some((steps) => steps.join("/") === "a/b/c/d/e"), "a push after five folder changes is not checked in the folder it runs in");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a receipt left for a command the snapshot hook saves nothing for is not believed", () => {
  const { dir } = makeRepo();
  const before = process.env.KIT_DATA_DIR;
  try {
    writeFileSync(join(dir, "other.js"), "export const o = 1;\n");
    const command = "cp other.js src/app.js";
    process.env.KIT_DATA_DIR = dir; // where decide() points the hooks
    const key = commandKey(dir, command);
    const file = receiptFile(dir, key);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ key, saved: [{ dir, id: "planted" }], missed: [], unknown: false, db: 0, at: new Date().toISOString() }));
    const r = decide(dir, command, "Bash", { snapshots: true });
    assert.equal(r.d, "ask");
    assert.doesNotMatch(r.reason, /is saved first/);
    assert.match(r.reason, /NOT saved/);
  } finally {
    if (before === undefined) delete process.env.KIT_DATA_DIR;
    else process.env.KIT_DATA_DIR = before;
    rmSync(dir, { recursive: true, force: true });
  }
});
