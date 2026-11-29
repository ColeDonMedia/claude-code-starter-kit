// Which folder the hooks treat as the project. Claude Code sets CLAUDE_PROJECT_DIR when a session starts; a session that
// starts in one folder and then moves to another (the desktop app's temporary folder, then the real project) can keep the
// first path, and that folder may since have been removed. So the variable is trusted only while it looks like a project.
// Order: CLAUDE_PROJECT_DIR if it looks like a project; else the nearest project folder at or above the session's own folder
// (a builder's worktree under .claude/worktrees counts as its main checkout); else the variable if the folder exists; else the
// session's folder; else the process's. It never moves from one project to another. A worktree named by the variable itself is
// kept as the project: that session was started in the worktree, and its records and commits are there.
import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

// A project folder has a CLAUDE.md or a .git (a folder, or a file in a worktree). A .claude folder alone does not count: a
// home folder has one.
export function looksLikeProject(dir) {
  if (!dir) return false;
  return existsSync(join(dir, "CLAUDE.md")) || existsSync(join(dir, ".git"));
}

const isDir = (d) => {
  try {
    return statSync(d).isDirectory();
  } catch {
    return false;
  }
};

// A Git Bash path (/c/Users/...) on Windows becomes the drive path.
function native(path) {
  const p = String(path);
  const m = process.platform === "win32" ? p.match(/^\/([a-zA-Z])(\/|$)/) : null;
  return m ? m[1].toUpperCase() + ":\\" + p.slice(3) : p;
}

// The session's folder, with a builder's worktree read as its main checkout.
function sessionDir(cwd) {
  const p = resolve(native(cwd));
  const wt = p.match(/[\\/]\.claude[\\/]worktrees[\\/][^\\/]+(?:[\\/].*)?$/i);
  return wt ? p.slice(0, wt.index) : p;
}

// The folder a command really runs in, which is not always the project root. The root is where the kit's settings and records
// are; git has to be asked in the folder itself, because a builder's worktree has its own staged changes, commits and branch
// (audit 6: the secret guard and the push gate asked the root, and saw none of a builder's work). `steps` are the folders a
// command line moves through from there (`cd apps && git -C web push` is ["apps", "web"]), each read from the one before.
// The session's folder when it exists, else `fallback`; null when the steps lead to a folder that is not there.
export function workDir(cwd, fallback, steps = []) {
  let d = cwd ? resolve(native(cwd)) : null;
  if (!d || !isDir(d)) d = fallback;
  for (const s of steps) d = resolve(d, native(String(s).replace(/^~(?=$|[\\/])/, () => homedir())));
  return isDir(d) ? d : null;
}

// Every folder a command line may run in, from the step lists the command reader gives (ship-detect.mjs), each one once. Ones
// that are not there are dropped; with none left, the session's own folder.
export function workDirs(cwd, fallback, lists = []) {
  const found = new Map();
  for (const steps of lists.length ? lists : [[]]) {
    const d = workDir(cwd, fallback, steps);
    if (d) found.set(process.platform === "win32" ? d.toLowerCase() : d, d);
  }
  return found.size ? [...found.values()] : [workDir(cwd, fallback) ?? fallback];
}

// The search stops below the home folder: a home folder kept in git (dotfiles) is not a project. Folders are compared by their
// real names (audit 6): reached through a link, or by a short Windows name (C:\Users\RUNNER~1), home did not look like home,
// and the search walked past it.
function nearestProject(dir) {
  const key = (p) => {
    let r = p;
    try {
      r = realpathSync.native(p);
    } catch {
      /* a folder that is not there keeps its spelling */
    }
    return process.platform === "win32" ? r.toLowerCase() : r;
  };
  const home = key(resolve(homedir()));
  for (let d = dir; ; d = dirname(d)) {
    if (key(d) === home) return null;
    if (looksLikeProject(d)) return d;
    if (dirname(d) === d) return null;
  }
}

export function projectRoot(envDir, cwd, procCwd = process.cwd()) {
  const env = envDir ? resolve(native(envDir)) : null;
  if (env && looksLikeProject(env)) return env;
  const own = cwd ? sessionDir(cwd) : null;
  const found = own && nearestProject(own);
  if (found) return found;
  if (env && isDir(env)) return env;
  return own || resolve(procCwd);
}

// The CLAUDE_PROJECT_DIR the hooks are not using, so the session note can say so; null when it is in use or unset.
export function staleProjectDir(envDir, cwd) {
  if (!envDir) return null;
  const env = resolve(native(envDir));
  return projectRoot(envDir, cwd) === env ? null : env;
}
