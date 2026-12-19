// Records that the pre-ship scan (/starter-kit:full-scan) passed for the current commit, so the push gate lets that exact commit
// through. Until 2.25.0 Claude wrote the marker itself (`git rev-parse HEAD > .claude/last-full-scan`); now the guards refuse any
// other way of writing it, and this script re-checks what a script can prove before it writes:
//   - every change is committed (the scan covers HEAD, nothing else)
//   - the project's own checks (kit.json "verify") pass at this commit: the stop hook's result is reused when it is for exactly
//     this state of the code, otherwise they run here. Checks the owner has not approved are not run, and the marker is refused.
//   - no finished milestone is still waiting for the owner's acceptance (ROADMAP.md)
//   - since 2.27.0: no key would reach visitors' browsers (bundle-scan.mjs), no database access rule is left open
//     (access-check.mjs), and no test was deleted or cut down since the last ship (test-guard.mjs; the last ship is the latest
//     tag, else the upstream branch, else where this branch left origin's default). A BLOCKING line from any of them refuses.
// What it cannot prove, it does not claim: the security review's APPROVE and the other judged steps stay the scan's job.
//   node ship-mark.mjs --project <folder>
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isTrusted, projectStateFile } from "./trust-lib.mjs";
import { remoteDbHosts } from "./db-lib.mjs";
import { runLimited } from "./run-limited.mjs";
import { checkRoadmap } from "./roadmap-check.mjs";
import { run as bundleScan } from "./bundle-scan.mjs";
import { run as accessCheck } from "./access-check.mjs";
import { run as testGuard } from "./test-guard.mjs";

const args = process.argv.slice(2);
const pi = args.indexOf("--project");
const root = resolve(pi >= 0 && args[pi + 1] ? args[pi + 1] : process.cwd());
const git = (...a) => spawnSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const refuse = (why) => {
  console.log(`NOT RECORDED: ${why}`);
  process.exit(1);
};

const head = git("rev-parse", "HEAD");
if (head.status !== 0) refuse("this folder is not a git repository with a commit, so there is nothing to record.");
const sha = head.stdout.trim();
if ((git("status", "--porcelain", "--untracked-files=no").stdout ?? "").trim()) {
  refuse("there are uncommitted changes. Commit them (the scan covers the committed code only), then run the scan again.");
}
// The stop hook's record lives in the kit's data folder. The old project-local .claude/last-verified is never trusted (anyone
// could write one): it is only removed, and before the untracked-file check below, which it would otherwise trip.
try {
  rmSync(join(root, ".claude", "last-verified"), { force: true });
} catch {
  /* best effort */
}
// New files git does not track yet are part of what the scan and the checks just ran against, but they are not in the commit
// that gets pushed: a scan that passed only because of them would certify code nobody is shipping. Files git is told to ignore
// (.gitignore) are not counted.
const loose = (git("ls-files", "--others", "--exclude-standard", "-z").stdout ?? "").split("\0").filter(Boolean);
if (loose.length) {
  refuse(`these new files are not saved in git yet, so the scan covered code that is not in the commit: ${loose.slice(0, 5).join(", ")}${loose.length > 5 ? ` and ${loose.length - 5} more` : ""}. Commit them, add them to .gitignore if they should not ship, or move them out of the project, then run the scan again.`);
}

let cfg = {};
try {
  const p = join(root, ".claude", "kit.json");
  if (existsSync(p)) cfg = JSON.parse(readFileSync(p, "utf8"));
} catch {
  refuse(".claude/kit.json is not valid JSON.");
}
const commands = Array.isArray(cfg.verify) ? cfg.verify.filter((c) => typeof c === "string" && c.trim()) : [];
const unapproved = commands.filter((c) => !isTrusted(root, `verify:${c.trim()}`)); // approvals are stored trimmed (entriesOf)
if (unapproved.length) {
  refuse(`these checks are not approved to run on this computer, so they can't be confirmed: ${unapproved.join(", ")}. Ask the owner to approve them (the trust script), then run this again.`);
}

// The same fingerprint the stop hook (verify-gate.mjs) saves: this commit plus anything uncommitted.
// Untracked files are refused above, so none is left to add here; the stop hook's value for "no untracked files" adds nothing.
const fingerprint = createHash("sha256").update(head.stdout).update(git("status", "--porcelain").stdout ?? "").update(git("diff", "HEAD").stdout ?? "").digest("hex");
let last = {};
try {
  last = JSON.parse(readFileSync(projectStateFile(root, "last-verified"), "utf8"));
} catch {
  /* never verified */
}
if (commands.length && !(last.fingerprint === fingerprint && last.ok === true)) {
  // Same rule as the stop hook: never run a project's checks against a database somewhere else.
  const remote = remoteDbHosts(root);
  if (remote.length) refuse(`the project's settings point at a database that is not on this computer (${remote.join(", ")}), so its checks were not run: tests can change or wipe real data. Point them at a local copy, then run this again.`);
  for (const cmd of commands) {
    const r = await runLimited(cmd, { cwd: root, timeout: 900000 });
    const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    if (r.error) refuse(`the check "${cmd}" did not finish (${r.error.code ?? r.error.message}).`);
    if (/is not recognized as an internal or external command|: command not found|^\S*sh: \d+: .+: not found$|executable file not found/im.test(out)) {
      refuse(`the check "${cmd}" could not run (its tool is not installed here).`);
    }
    if (r.status !== 0) refuse(`the check "${cmd}" fails:\n${out.trimEnd().split("\n").slice(-20).join("\n")}`);
  }
}

// The last ship: the latest tag, else the upstream branch, else where this branch left origin's default branch.
const lastShip = [["describe", "--tags", "--abbrev=0"], ["rev-parse", "--abbrev-ref", "@{upstream}"], ["merge-base", "origin/HEAD", "HEAD"]]
  .map((a) => git(...a))
  .find((r) => r.status === 0 && r.stdout.trim())?.stdout.trim()
  // A repository with no tag, upstream or origin: compare with where it started, so deleted tests are still caught.
  ?? git("rev-list", "--max-parents=0", "HEAD").stdout?.trim().split(/\r?\n/).filter(Boolean).pop();
const blocks = [
  ...bundleScan(root).blocking,
  ...accessCheck(root).blocking,
  ...(lastShip ? testGuard(root, { base: lastShip }).blocking : []),
];
if (blocks.length) refuse(`these must be fixed first:\n${blocks.map((b) => `- ${b.kind}: ${b.text}`).join("\n")}`);

const road = checkRoadmap(root);
if (road.unaccepted?.length) {
  refuse(`a finished milestone is waiting for the owner's acceptance (${road.unaccepted.map((m) => `Milestone ${m.n}`).join(", ")}). Run /starter-kit:accept first.`);
}

mkdirSync(join(root, ".claude"), { recursive: true });
writeFileSync(join(root, ".claude", "last-full-scan"), `${sha}\n`);
console.log(`RECORDED: commit ${sha.slice(0, 7)} passed the pre-ship scan; the push gate will let this exact commit through.`);
