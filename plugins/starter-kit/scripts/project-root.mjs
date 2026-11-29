// Which folder the hooks treat as the project. Claude Code sets CLAUDE_PROJECT_DIR when a session starts; a session that
// starts in one folder and then moves to another (the desktop app's temporary folder, then the real project) can keep the
// first path, and that folder may since have been removed. So the variable is trusted only while it looks like a project.
// Order: CLAUDE_PROJECT_DIR if it looks like a project; else the nearest project folder at or above the session's own folder
// (a builder's worktree under .claude/worktrees counts as its main checkout); else the variable if the folder exists; else the
// session's folder; else the process's. It never moves from one project to another.
import { existsSync, statSync } from "node:fs";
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

// A Git Bash path (/c/Users/...) on Windows becomes the drive path; a builder's worktree becomes its main checkout.
function sessionDir(cwd) {
  let p = String(cwd);
  if (process.platform === "win32") {
    const m = p.match(/^\/([a-zA-Z])(\/|$)/);
    if (m) p = m[1].toUpperCase() + ":\\" + p.slice(3);
  }
  p = resolve(p);
  const wt = p.match(/[\\/]\.claude[\\/]worktrees[\\/][^\\/]+(?:[\\/].*)?$/i);
  return wt ? p.slice(0, wt.index) : p;
}

// The search stops below the home folder: a home folder kept in git (dotfiles) is not a project.
function nearestProject(dir) {
  const key = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
  const home = key(resolve(homedir()));
  for (let d = dir; ; d = dirname(d)) {
    if (key(d) === home) return null;
    if (looksLikeProject(d)) return d;
    if (dirname(d) === d) return null;
  }
}

export function projectRoot(envDir, cwd, procCwd = process.cwd()) {
  const env = envDir ? resolve(envDir) : null;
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
  const env = resolve(envDir);
  return projectRoot(envDir, cwd) === env ? null : env;
}
