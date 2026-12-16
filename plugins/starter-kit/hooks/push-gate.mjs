// PreToolUse hook (Bash): block `git push` and `gh pr create` until /starter-kit:full-scan has
// passed for the commit being pushed. /full-scan records success by writing the HEAD commit id
// to .claude/last-full-scan; the gate lets the command through only when that id is the commit the command sends, read in the
// folder the command runs in (a worktree, `git -C`, `cd`) and from the branches the push line names.
//
// Only active in projects set up with /starter-kit:init (CLAUDE.md contains "starter-kit:managed").
// Turn off with { "autoGate": false } (or { "auto": false }) in .claude/kit.json.
// Exit 2 blocks the command and shows the message to Claude; every other case exits 0.
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { switchedOff, within } from "../scripts/trust-lib.mjs";
import { shipActions } from "../scripts/ship-detect.mjs";
import { projectRoot, workDirs } from "../scripts/project-root.mjs";
import { commonTarget, notOn } from "../scripts/push-target.mjs";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input;
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}

const command = input?.tool_input?.command;
if (typeof command !== "string") process.exit(0);

// A real push, PR, publish or deploy command at the start of the command or after ; && || | (not inside an echo, etc.)
const START = String.raw`(^|[;&|(]\s*)(npx\s+|pnpm\s+(dlx\s+|exec\s+)?|yarn\s+)?`;
const SHIPPING = [
  String.raw`git(\s+-C\s+\S+)?\s+push`,
  String.raw`gh\s+(pr\s+create|release\s+create)`,
  String.raw`(npm|pnpm|yarn)\s+publish`,
  String.raw`(cargo|twine|gem|dotnet\s+nuget|nuget)\s+(publish|upload|push)`,
  // Java/Kotlin, Dart/Flutter, iOS and Elixir libraries (publishToMavenLocal only copies to this computer)
  String.raw`mvnw?\s+[^;&|]*\bdeploy`,
  String.raw`(\.[\\/])?gradlew?(\.bat)?\s+[^;&|]*\bpublish(?!ToMavenLocal)\w*`,
  String.raw`(dart|flutter)\s+pub\s+(publish|lish)`,
  String.raw`pod\s+trunk\s+push`,
  String.raw`mix\s+hex\.publish`,
  String.raw`docker\s+(push|buildx\s+build\b[^;&|]*--push)`,
  String.raw`vercel(\s+deploy)?\b[^;&|]*--prod`,
  String.raw`netlify\s+deploy\b[^;&|]*--prod`,
  String.raw`(fly|flyctl)\s+deploy`,
  String.raw`firebase\s+deploy`,
  String.raw`wrangler\s+(deploy|publish)`,
  String.raw`railway\s+up`,
  String.raw`(heroku|render)\s+(deploy|releases:create)`,
].map((p) => `(${p})`);
const PUSH = new RegExp(`${START}(${SHIPPING.join("|")})\\b`);
// Read the way a shell reads it too (2.25.0): `git status\ngit push`, `FOO=1 git push`, `time git push`, `bash -c "git push"`,
// `git.exe push`, `gh repo create --push` and `gh pr merge` all got through the pattern alone.
const ps = input?.tool_name === "PowerShell" || (process.platform === "win32" && /run_in_terminal$/.test(String(input?.tool_name ?? "")));
const act = shipActions(command, ps);
const shipping = act.push || act.pr || act.deploy || (PUSH.test(command) && !/--dry-run/.test(command));
if (!shipping) process.exit(0);

const root = projectRoot(process.env.CLAUDE_PROJECT_DIR, input.cwd);
const read = (p) => {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return null;
  }
};
const git = (dir, ...args) => {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
};
// The repository a folder belongs to: a builder's worktree gives its main checkout's.
const repoOf = (dir) => {
  const common = git(dir, "rev-parse", "--git-common-dir");
  if (common === null) return null;
  try {
    return realpathSync.native(resolve(dir, common));
  } catch {
    return resolve(dir, common);
  }
};
const same = (a, b) => a !== null && b !== null && (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);

// The commit a project's last passing scan was for ("" for none), or null when the gate is not on there: the project is not set
// up with the kit, or the user approved switching the gate off on this computer.
const gates = new Map();
const gateOf = (home) => {
  if (gates.has(home)) return gates.get(home);
  let marker = null;
  if ((read(join(home, "CLAUDE.md")) ?? "").includes("starter-kit:managed")) {
    let cfg = {};
    try {
      cfg = JSON.parse(read(join(home, ".claude", "kit.json")) ?? "{}");
    } catch {
      /* ignore bad json */
    }
    if (!switchedOff(home, cfg, "autoGate", "auto")) marker = (read(join(home, ".claude", "last-full-scan")) ?? "").trim();
  }
  gates.set(home, marker);
  return marker;
};

// What the command sends from one folder (audit 6; until 2.29.6 this was always the root's HEAD): every local branch for --all,
// each branch or commit named on the push line, and the commit checked out there for a push that names none, a pull request or
// a deploy. A branch under --all, or a tag (named, or under --tags), that the remote the push goes to already has in full sends
// nothing new and is left out (2.29.7: until then, that ANY remote had it; a URL or an unknown remote has nothing).
const headToo = act.pushHead || act.pr || act.deploy || !act.push;
const tipsIn = (dir, head) => {
  const target = commonTarget((args) => git(dir, ...args), act.pushTo);
  const onRemote = (sha) => target !== null && git(dir, "rev-list", "-n", "1", sha, ...notOn(target)) === "";
  const tips = headToo ? [{ sha: head, name: null }] : [];
  if (act.pushTags) {
    for (const line of (git(dir, "for-each-ref", "--format=%(objectname) %(*objectname) %(refname:short)", "refs/tags") ?? "").split("\n").filter(Boolean)) {
      const [obj, peeled, name] = line.split(" ");
      const sha = peeled || obj;
      if (!onRemote(sha)) tips.push({ sha, name });
    }
  }
  if (act.pushAll) {
    for (const line of (git(dir, "for-each-ref", "--format=%(objectname) %(refname:short)", "refs/heads") ?? "").split("\n").filter(Boolean)) {
      const sha = line.split(" ")[0];
      if (!onRemote(sha)) tips.push({ sha, name: line.slice(sha.length + 1) });
    }
  }
  for (const name of act.pushRefs) {
    const sha = git(dir, "rev-parse", "--verify", "--quiet", `${name}^{commit}`);
    if (sha === null) {
      tips.push({ sha: head, name: null }); // a name that cannot be read here: the commit checked out is judged, as before 2.29.6
      continue;
    }
    const branch = git(dir, "show-ref", "--verify", "--quiet", `refs/heads/${name}`) !== null;
    const tag = !branch && (name.startsWith("refs/tags/") || git(dir, "show-ref", "--verify", "--quiet", `refs/tags/${name}`) !== null);
    if (!(tag && onRemote(sha))) tips.push({ sha, name });
  }
  return tips;
};

// Where the command runs is not always the project root: a builder's worktree, `git -C <folder>`, `cd <folder> &&`. Each such
// folder is judged. The scan record and the off switch come from the session's project when the folder is inside it or belongs
// to the same repository (so a CLAUDE.md in a subfolder changes nothing), else from that other project's own set-up.
const rootRepo = repoOf(root);
// A command that points git at a folder or repository it cannot read from the command line (GIT_DIR=, --git-dir, --work-tree,
// `cd $UNSET`, `cd -`, popd) cannot be judged: it is blocked wherever the gate is on (2.29.7).
if (act.unknownDir && gateOf(root) !== null) {
  process.stderr.write(
    "Blocked by the starter kit: this command points git at a folder or repository the pre-ship gate cannot read from the command " +
      "(GIT_DIR, --git-dir, --work-tree, or a cd to a variable, to the folder before, or popd), so it cannot check what would be sent. " +
      "Run it again and write the folder out: cd <folder> && git push, or git -C <folder> push. Never skip this check on your own.\n",
  );
  process.exit(2);
}
let blocked = null;
for (let dir of workDirs(input.cwd, root, act.dirs)) {
  let home = root;
  const repo = repoOf(dir);
  if (!same(repo, rootRepo)) {
    if (within(dir, root)) dir = root; // inside the project but not its repository: the project itself is judged, as before
    else if (repo === null) continue; // not a git repository: nothing to gate
    else home = basename(repo) === ".git" ? dirname(repo) : (git(dir, "rev-parse", "--show-toplevel") ?? dir);
  }
  const marker = gateOf(home);
  if (marker === null) continue;
  const head = git(dir, "rev-parse", "HEAD");
  if (head === null) continue; // no commits yet: nothing to gate
  const bad = tipsIn(dir, head).find((t) => t.sha !== marker);
  if (bad) {
    blocked = { ...bad, dir, home, marker };
    break;
  }
}
if (!blocked) process.exit(0);

let where = "";
if (blocked.home !== root) where = `This command ships from another project set up with the kit (${blocked.home}), and its own scan record decides: run the scan in a session opened in that folder. `;
else if (blocked.sha !== git(root, "rev-parse", "HEAD"))
  where = `What this command sends (${blocked.name ? `"${blocked.name}"` : `the commit checked out in ${blocked.dir}`}) is not what is checked out in the project folder, and the scan checks the project folder: merge it or check it out there first. `;
process.stderr.write(
  "Blocked by the starter kit: this commit hasn't passed /starter-kit:full-scan " +
    (blocked.marker ? "(the last passing scan was for a different commit). " : "(no passing scan recorded). ") +
    where +
    "Run /starter-kit:full-scan now with the Skill tool; when it finishes green it records the commit. " +
    "Then retry this command. Never skip this check on your own. If the user explicitly asks to turn it off, " +
    'set {"autoGate": false} in .claude/kit.json and run the trust script so they approve it in a permission prompt.\n',
);
process.exit(2);
