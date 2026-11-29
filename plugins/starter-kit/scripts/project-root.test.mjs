// Which folder the hooks treat as the project. 2.29.2: a session that starts in one folder and moves to another (the desktop
// app's temporary folder, then the real project) kept the first path in CLAUDE_PROJECT_DIR, and every hook used that path, so
// the push gate, the stop checks and the session note found no project and stayed silent for days.
// Run: node --test plugins/starter-kit/scripts/project-root.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { looksLikeProject, projectRoot, staleProjectDir } from "./project-root.mjs";

const temps = [];
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const dir = (files = {}) => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "root-")));
  temps.push(d);
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(d, f, ".."), { recursive: true });
    writeFileSync(join(d, f), text);
  }
  return d;
};
const project = () => dir({ "CLAUDE.md": "<!-- starter-kit:managed -->\n", ".git/HEAD": "ref: refs/heads/main\n" });

test("a project folder is one with a CLAUDE.md or a .git (a file in a worktree); .claude alone, like a home folder, is not", () => {
  assert.equal(looksLikeProject(project()), true);
  assert.equal(looksLikeProject(dir({ ".git": "gitdir: elsewhere\n" })), true, "a worktree's .git is a file");
  assert.equal(looksLikeProject(dir({ ".claude/settings.json": "{}" })), false);
  assert.equal(looksLikeProject(dir()), false);
  assert.equal(looksLikeProject(join(dir(), "gone")), false);
});

test("CLAUDE_PROJECT_DIR wins whenever it is a project: a builder working in a worktree keeps the main checkout as root", () => {
  const p = project();
  const wt = join(p, ".claude", "worktrees", "agent-abc");
  mkdirSync(wt, { recursive: true });
  writeFileSync(join(wt, "CLAUDE.md"), "<!-- starter-kit:managed -->\n");
  writeFileSync(join(wt, ".git"), "gitdir: ../../../.git/worktrees/agent-abc\n");
  assert.equal(projectRoot(p, wt), p);
  assert.equal(projectRoot(p, join(p, "src")), p);
  assert.equal(projectRoot(p, project()), p, "never moves from one project to another");
  assert.equal(projectRoot(p, undefined), p);
});

test("a CLAUDE_PROJECT_DIR that is gone, or is not a project, gives way to the session's own folder", () => {
  const p = project();
  const gone = join(dir(), "scratch-folder-that-was-removed");
  assert.equal(projectRoot(gone, p), p, "the incident: the first folder no longer exists");
  assert.equal(projectRoot(dir(), p), p, "the first folder still exists but is empty");
  mkdirSync(join(p, "src", "lib"), { recursive: true });
  assert.equal(projectRoot(gone, join(p, "src", "lib")), p, "from a subfolder, the nearest project above it");
  const wt = join(p, ".claude", "worktrees", "agent-abc");
  mkdirSync(wt, { recursive: true });
  writeFileSync(join(wt, ".git"), "gitdir: x\n");
  assert.equal(projectRoot(gone, wt), p, "from a builder's worktree, the main checkout");
});

test("the search upward stops below the home folder: a home folder kept in git (dotfiles) is never taken for the project", () => {
  const home = dir({ ".git/HEAD": "ref: refs/heads/main\n" });
  const scratch = join(home, "AppData", "scratch-workspaces", "s1");
  mkdirSync(scratch, { recursive: true });
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = process.env.USERPROFILE = home;
  try {
    assert.equal(projectRoot(join(home, "gone"), scratch), scratch);
    const p = join(home, "code", "app");
    mkdirSync(join(p, "src"), { recursive: true });
    writeFileSync(join(p, "CLAUDE.md"), "x");
    assert.equal(projectRoot(join(home, "gone"), join(p, "src")), p, "a project inside home is still found");
    assert.equal(projectRoot(home, scratch), home, "a variable naming home itself is still the owner's choice");
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

test("when neither folder is a project, nothing changes: the variable if it exists, else the session's folder", () => {
  const empty = dir();
  const other = dir();
  assert.equal(projectRoot(empty, other), empty);
  assert.equal(projectRoot(join(empty, "gone"), other), other);
  assert.equal(projectRoot(undefined, other), other);
  assert.equal(projectRoot("", undefined, empty), empty, "with neither, the process's folder");
});

test("a Git Bash path (/c/Users/...) on Windows is read as the drive path", { skip: process.platform !== "win32" }, () => {
  const p = project();
  const msys = "/" + p[0].toLowerCase() + p.slice(2).replace(/\\/g, "/");
  assert.equal(projectRoot(join(dir(), "gone"), msys), p);
});

// ---------- audit 6, F4 ----------
const withHome = (home, fn) => {
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = process.env.USERPROFILE = home;
  try {
    fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
};

test("the home folder is recognised under another name: reached through a link, or named through one", () => {
  const home = dir({ ".git/HEAD": "ref: refs/heads/main\n" });
  mkdirSync(join(home, "AppData", "s1"), { recursive: true });
  const alias = join(dir(), "home-link");
  symlinkSync(home, alias, "junction");
  const gone = join(dir(), "gone");
  withHome(home, () => {
    const scratch = join(alias, "AppData", "s1");
    assert.equal(projectRoot(gone, scratch), scratch, "the session's folder is spelled through a link to home");
  });
  withHome(alias, () => {
    const scratch = join(home, "AppData", "s1");
    assert.equal(projectRoot(gone, scratch), scratch, "the home folder itself is spelled through a link");
  });
});

test("the home folder is recognised by its short Windows name (C:\\Users\\RUNNER~1)", { skip: process.platform !== "win32" }, (t) => {
  const home = dir({ ".git/HEAD": "ref: refs/heads/main\n" });
  mkdirSync(join(home, "AppData", "s1"), { recursive: true });
  const r = spawnSync("cmd", ["/d", "/c", `for %I in ("${home}") do @echo %~sI`], { encoding: "utf8", windowsVerbatimArguments: true });
  const short = (r.stdout ?? "").trim();
  if (!short || short.toLowerCase() === home.toLowerCase()) return t.skip("short names are off on this drive");
  const gone = join(dir(), "gone");
  withHome(home, () => assert.equal(projectRoot(gone, join(short, "AppData", "s1")), join(short, "AppData", "s1")));
  withHome(short, () => assert.equal(projectRoot(gone, join(home, "AppData", "s1")), join(home, "AppData", "s1")));
});

test("CLAUDE_PROJECT_DIR in Git Bash spelling (/c/Users/...) is read as the drive path, like the session's folder", { skip: process.platform !== "win32" }, () => {
  const p = project();
  const msys = "/" + p[0].toLowerCase() + p.slice(2).replace(/\\/g, "/");
  assert.equal(projectRoot(msys, undefined), p);
  assert.equal(projectRoot(msys, project()), p, "it is a project, so it wins");
  assert.equal(staleProjectDir(msys, p), null, "and it is not reported as a folder the hooks are not using");
});

test("a session started inside a worktree keeps that worktree as its project: its records and its commits are there", () => {
  const p = project();
  const wt = join(p, ".claude", "worktrees", "session-1");
  mkdirSync(wt, { recursive: true });
  writeFileSync(join(wt, "CLAUDE.md"), "<!-- starter-kit:managed -->\n");
  writeFileSync(join(wt, ".git"), "gitdir: ../../../.git/worktrees/session-1\n");
  assert.equal(projectRoot(wt, wt), wt);
  assert.equal(projectRoot(wt, join(wt, "src")), wt);
});

test("staleProjectDir names a CLAUDE_PROJECT_DIR that is not the folder the hooks use, so the session can say so", () => {
  const p = project();
  const gone = join(dir(), "gone");
  assert.equal(staleProjectDir(gone, p), gone);
  assert.equal(staleProjectDir(p, join(p, "src")), null);
  assert.equal(staleProjectDir(undefined, p), null);
});
