// Installs a git pre-commit hook in a project so the secret scan runs on EVERY commit, whoever makes it
// (you, another tool, an editor button), not only commits Claude makes.
//   node install-git-hooks.mjs --project <folder>             install
//   node install-git-hooks.mjs --project <folder> --uninstall remove what this script installed
//
// It copies scripts/secret-scan.mjs into the project (.claude/tools/) so the hook and CI have no dependence on the
// plugin, and writes .git/hooks/pre-commit. An existing pre-commit hook that this script did not write is NEVER
// changed. If node is missing the hook lets the commit through (it must not break your commits).
// It writes only inside this repository (its own hooks folder, a core.hooksPath folder inside it, and .claude/tools), and never
// through a link: a shared hooks folder (a core.hooksPath set for every repo on this computer) and a planted link are refused.
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { within } from "./trust-lib.mjs";

const MARK = "starter-kit:pre-commit";
const args = process.argv.slice(2);
const i = args.indexOf("--project");
const project = resolve(i >= 0 && args[i + 1] ? args[i + 1] : process.cwd());
const uninstall = args.includes("--uninstall");

const hooksDir = spawnSync("git", ["rev-parse", "--git-path", "hooks"], { cwd: project, encoding: "utf8" });
if (hooksDir.status !== 0) {
  console.error("Not a git repository: nothing installed.");
  process.exit(1);
}
const hookPath = resolve(project, hooksDir.stdout.trim(), "pre-commit");
const toolPath = join(project, ".claude", "tools", "secret-scan.mjs");

// Where this repo keeps its own files: its working folder and its .git folder (a linked worktree's hooks live in the shared one).
const gitPath = (flag) => {
  const r = spawnSync("git", ["rev-parse", flag], { cwd: project, encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() ? resolve(project, r.stdout.trim()) : null;
};
// The working folder also in the project folder's own spelling (--show-cdup is relative to it): the folder as given can be a
// Windows short name (C:\Users\RUNNER~1) while --show-toplevel prints the long one, and a hooks folder inside the repo then
// looked like one outside it (until 2.48.0 that refused every in-repo core.hooksPath under such a path).
const cdup = spawnSync("git", ["rev-parse", "--show-cdup"], { cwd: project, encoding: "utf8" });
const topAsGiven = cdup.status === 0 ? resolve(project, cdup.stdout.trim()) : null;
const ownRoots = [gitPath("--show-toplevel") ?? project, topAsGiven, gitPath("--git-common-dir")].filter(Boolean);
const isLink = (p) => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};
// A link in the path, anywhere from the repository down to the file, could send a write somewhere else: refuse it.
const linkIn = (file, root) => {
  for (let p = file; p !== root && p !== dirname(p); p = dirname(p)) if (isLink(p)) return p;
  return null;
};
function refuse(why) {
  console.error(`The starter-kit pre-commit hook was not installed: ${why} Nothing was changed.`);
  process.exit(1);
}
const hooksFolder = dirname(hookPath);
const lexical = (root, p) => !relative(root, p).split(/[\\/]/).includes("..") && !isAbsolute(relative(root, p));
const root = ownRoots.find((r) => lexical(r, hooksFolder));
if (!root) {
  refuse(`git is set (core.hooksPath) to use a hooks folder outside this project (${hooksFolder}), which is shared with other projects on this computer, and the kit never writes there. To guard commits in this project, point core.hooksPath at a folder inside the project, or unset it.`);
}
for (const [file, base] of [[hookPath, root], [toolPath, project]]) {
  const link = linkIn(file, base);
  if (link) refuse(`${link} is a link to somewhere else (a file or folder that points outside is how something gets written where it should not), and the kit never writes through a link.`);
}
if (!within(hooksFolder, root)) refuse(`the hooks folder ${hooksFolder} leads outside this project through a link, and the kit never writes through a link.`);

if (uninstall) {
  if (existsSync(hookPath) && readFileSync(hookPath, "utf8").includes(MARK)) {
    rmSync(hookPath);
    console.log("Removed the starter-kit pre-commit hook.");
  } else console.log("No starter-kit pre-commit hook to remove.");
  process.exit(0);
}

if (existsSync(hookPath) && !readFileSync(hookPath, "utf8").includes(MARK)) {
  console.log("A pre-commit hook already exists and was not written by the starter kit; left unchanged.");
  process.exit(0);
}

mkdirSync(dirname(toolPath), { recursive: true });
copyFileSync(join(dirname(fileURLToPath(import.meta.url)), "secret-scan.mjs"), toolPath);

const script = `#!/bin/sh
# ${MARK} — blocks commits that contain secrets, env/key files or your private terms. Remove with the starter kit.
command -v node >/dev/null 2>&1 || exit 0
node ".claude/tools/secret-scan.mjs" --staged || {
  echo ""
  echo "Commit blocked: the lines above look like secrets or private data. Remove them (keep keys in a .env file that is git-ignored) and try again."
  exit 1
}
`;
mkdirSync(dirname(hookPath), { recursive: true });
writeFileSync(hookPath, script);
try {
  chmodSync(hookPath, 0o755);
} catch {
  /* not meaningful on Windows */
}
console.log(`Installed the secret-scan pre-commit hook (${hookPath}) and copied the scanner to .claude/tools/secret-scan.mjs.`);
