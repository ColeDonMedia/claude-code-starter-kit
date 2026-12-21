// PreToolUse hook (Bash): stop secrets and personal data from reaching git history or GitHub.
//
// Before `git commit`, `git push`, `gh pr create`, or `git add` of an env/key file, it scans exactly what is
// about to leave: the staged changes (commit), the commits not yet pushed (push, PR), or the named files (add).
// On a finding it DENIES the command, and the reason lists file:line with a redacted value. The secret itself
// is never printed.
//
// Off switches in .claude/kit.json: { "secretGuard": false } or { "auto": false }. Claude is told never to change them.
// Input it cannot parse, or a folder that is not a git repository, allows the command. But when git fails to show what is about
// to leave (since 2.27.0), it asks instead of treating "could not read" as "nothing found". A crash refuses (gate.mjs).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { scanDiff, scanFiles, loadPrivateTerms, placementAdvice, FORBIDDEN_NAME, FILE_OK } from "../scripts/secret-scan.mjs";
import { switchedOff, approvedSecretAllows } from "../scripts/trust-lib.mjs";
import { shipActions } from "../scripts/ship-detect.mjs";
import { projectRoot, workDirs } from "../scripts/project-root.mjs";
import { commonTarget, notOn } from "../scripts/push-target.mjs";

const allow = () => process.exit(0);

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input;
try {
  input = JSON.parse(raw);
} catch {
  allow();
}
const command = input?.tool_input?.command;
if (typeof command !== "string") allow();

const root = projectRoot(process.env.CLAUDE_PROJECT_DIR, input.cwd);
let cfg = {};
try {
  const p = join(root, ".claude", "kit.json");
  if (existsSync(p)) cfg = JSON.parse(readFileSync(p, "utf8"));
} catch {
  /* ignore bad json */
}
if (switchedOff(root, cfg, "auto", "secretGuard")) allow(); // counts only if the user approved the switch on this computer

// The command is read the way a shell reads it (scripts/ship-detect.mjs), and also with the older patterns. Every action in it
// is scanned, not just the first one found: until 2.25.0 `git add -A && git commit`, `git commit -am`, `gh gist create .env`
// and a push on a second line or after `FOO=1` all got through.
const ps = input?.tool_name === "PowerShell" || (process.platform === "win32" && /run_in_terminal$/.test(String(input?.tool_name ?? "")));
const act = shipActions(command, ps);
const isCommit = act.commit || /(^|[;&|(]\s*)git(\s+-C\s+\S+|\s+-c\s+\S+)*\s+commit\b/.test(command);
const isPush = act.push || /(^|[;&|(]\s*)git(\s+-C\s+\S+|\s+-c\s+\S+)*\s+push\b/.test(command);
const isPr = act.pr || /(^|[;&|(]\s*)gh\s+(pr\s+create|repo\s+create)\b/.test(command);
const addMatch = /(^|[;&|(]\s*)git(\s+-C\s+\S+)?\s+add\b([^;&|]*)/.exec(command);
const addTokens = addMatch ? addMatch[3].trim().split(/\s+/).filter(Boolean) : [];
const isAdd = Boolean(addMatch) || act.adds.length > 0 || act.broadAdd;
// Publishing and deploying ship the files in the folder (not git commits), so they scan every tracked file.
const isDeploy = act.deploy || (/(^|[;&|(]\s*)(npx\s+|pnpm\s+|yarn\s+)?((npm|pnpm|yarn)\s+publish|cargo\s+publish|twine\s+upload|gem\s+push|(dotnet\s+)?nuget\s+push|mvnw?\s+[^;&|]*\bdeploy|(\.[\\/])?gradlew?(\.bat)?\s+[^;&|]*\bpublish(?!ToMavenLocal)\w*|(dart|flutter)\s+pub\s+(publish|lish)|pod\s+trunk\s+push|mix\s+hex\.publish|docker\s+push|vercel(\s+deploy)?\b[^;&|]*--prod|netlify\s+deploy\b[^;&|]*--prod|(fly|flyctl)\s+deploy|firebase\s+deploy|wrangler\s+(deploy|publish)|gh\s+release\s+create)\b/.test(command) && !/--dry-run/.test(command));
if (!isCommit && !isPush && !isPr && !isAdd && !isDeploy && !act.gist) allow();
const deny = (reason) => {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
  process.exit(0);
};
// 2.29.7: a command that points git somewhere that cannot be read from the command line (GIT_DIR=, --git-dir, --work-tree,
// `cd $UNSET`, `cd -`, popd) would be scanned in the wrong place, so it is refused.
if (act.unknownDir && (isCommit || isPush || isPr || isAdd))
  deny(
    "Blocked by the starter-kit secret guard: this command points git at a folder or repository the guard cannot read from the command " +
      "(GIT_DIR, GIT_INDEX_FILE, --git-dir, --work-tree, or a cd to a variable, to the folder before, or popd), so what it sends could not be scanned. " +
      "Run it again and write the folder out: cd <folder> && git ..., or git -C <folder> ....",
  );

// Where the command really runs (audit 6). The root above is for settings and approvals only: a builder's worktree has its own
// staged changes and commits, `git -C <folder>` and `cd <folder> &&` point somewhere else again, and a file named from a
// subfolder is in that subfolder. Each such folder is scanned; one that is not there falls back to the session's own.
const folders = workDirs(input.cwd, root, act.dirs);

const terms = loadPrivateTerms();
// `what` names what a call shows; a call that fails then goes on the list of things that could not be checked.
// KIT_TEST_GUARD_FAULT=1 makes those calls fail, for the tests.
const unread = new Set();
let findings = [];
const scopes = [];
const scanned = (list, what) => {
  if (list.length) scopes.push(what);
  findings = findings.concat(list);
};

for (const dir of folders) {
  const git = (args, what) => {
    const r = what && process.env.KIT_TEST_GUARD_FAULT === "1" ? { status: 1, stdout: "" } : spawnSync("git", args, { cwd: dir, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    if (what && (r.error || r.status !== 0)) unread.add(what);
    return r;
  };
  if (git(["rev-parse", "--is-inside-work-tree"]).status !== 0) continue;

  if (isDeploy) {
    const tracked = (git(["ls-files"], "the list of files to publish").stdout ?? "").split("\n").filter(Boolean).slice(0, 4000);
    scanned(scanFiles(tracked.map((f) => resolve(dir, f)), terms, dir), "the files about to be published or deployed");
  }
  if (act.gist) {
    // A gist is published straight from the named files, whatever git says.
    scanned(scanFiles(act.gistFiles.map((f) => resolve(dir, f)), terms, dir), "the files for the gist");
  }
  if (isAdd) {
    // `git add <paths>`: check the named files themselves, before they are staged.
    const broad = act.broadAdd || addTokens.some((t) => ["-A", "--all", "-u", "--update", "."].includes(t) || /^-[a-zA-Z]*[Au][a-zA-Z]*$/.test(t));
    const named = [...new Set([...act.adds, ...addTokens.filter((t) => !t.startsWith("-") && t !== ".")])];
    scanned(scanFiles(named.map((t) => resolve(dir, t)), terms, dir), "the files being added");
    if (broad) {
      // A broad add stages everything: check the untracked and modified files it would take. Git names them from the top of
      // the repository, and lists a new folder as one line unless asked for the files inside it.
      const top = (git(["rev-parse", "--show-toplevel"]).stdout ?? "").trim() || dir;
      const status = git(["status", "--porcelain", "--untracked-files=all"], "the files being added").stdout ?? "";
      const list = status.split("\n").filter(Boolean).map((l) => l.slice(3).trim().replace(/^"|"$/g, "")).slice(0, 4000);
      scanned(scanFiles(list.map((f) => resolve(top, f)), terms, top), "the files being added");
    }
  }
  if (isCommit) {
    scanned(scanDiff(git(["diff", "--cached", "--no-color", "-U0"], "the staged changes").stdout ?? "", terms), "the staged changes");
    // `commit -a` (or an add earlier in the same command) also takes every change to a tracked file. Before the first commit there
    // is no HEAD to compare with, and the staged changes above are all there is.
    const hasHead = git(["rev-parse", "--verify", "--quiet", "HEAD"]).status === 0;
    if ((act.commitAll || isAdd) && hasHead) scanned(scanDiff(git(["diff", "HEAD", "--no-color", "-U0"], "the changes this commit takes").stdout ?? "", terms), "the changes this commit takes");
  }
  if (isPush || isPr) {
    // push or PR: everything the remote it goes to does not have yet (2.29.7: until then, what the upstream branch or
    // origin/HEAD did not have, and for named branches what no remote had, so a second remote got commits unchecked).
    // Scan every commit in the range, not just the final tree: a secret that was committed and then removed
    // is still in history and still leaves with the push. With no remote, or a URL, the range is the whole history.
    const out = (args) => {
      const r = git(args);
      return r.status === 0 ? r.stdout.trim() : null;
    };
    const not = notOn(commonTarget(out, act.pushTo));
    const ranges = [["HEAD", ...not]];
    // A branch named on the push line (`git push origin feat` while another branch is checked out), every branch (--all) and
    // every tag (--tags) leave too: their commits that remote has not got yet.
    const head = (git(["rev-parse", "--verify", "--quiet", "HEAD"]).stdout ?? "").trim();
    const tips = new Set();
    for (const name of act.pushRefs) {
      const tip = git(["rev-parse", "--verify", "--quiet", `${name}^{commit}`]);
      if (tip.status === 0 && tip.stdout.trim() !== head) tips.add(tip.stdout.trim());
    }
    if (act.pushAll) ranges.push(["--branches", ...not]);
    else if (tips.size) ranges.push([...tips, ...not]);
    if (act.pushTags) ranges.push(["--tags", ...not]);
    const what = isPr ? "the commits in this pull request" : "the commits about to be pushed";
    const pushed = [];
    const names = [];
    for (const range of ranges) {
      pushed.push(...scanDiff(git(["log", "-p", "--no-color", "-U0", "--format=", ...range], what).stdout ?? "", terms));
      names.push(...(git(["log", "--name-only", "--format=", ...range], what).stdout ?? "").split("\n").map((n) => n.trim()).filter(Boolean));
    }
    for (const n of new Set(names)) {
      if (FORBIDDEN_NAME.test(n) && !FILE_OK.test(n)) {
        pushed.push({ sev: "HIGH", file: n, line: 0, rule: "forbidden-file", message: "file type that must not be committed (env file or key)", sample: "" });
      }
    }
    scanned(pushed, what);
  }
}

if (!findings.length && unread.size) {
  const reason = `Starter-kit secret guard: git could not show ${[...unread].join(" or ")}, so it was not checked for keys or private data. Find out why git failed (run the same git command and read its error) and try again; approve only if you are sure nothing secret is in it.`;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: reason } }));
  process.exit(0);
}
const falseAlarms = approvedSecretAllows(root, cfg); // ids the owner marked as not secret and approved on this computer
findings = findings.filter((f) => !(f.id && falseAlarms.has(f.id)));
if (!findings.length) allow();
const seen = new Set();
findings = findings.filter((f) => {
  const k = `${f.file}:${f.line}:${f.rule}`;
  return seen.has(k) ? false : (seen.add(k), true);
});
const scope = [...new Set(scopes)].join(" and ");

const shown = findings.slice(0, 12).map((f) => `${f.sev} ${f.file}${f.line ? ":" + f.line : ""} [${f.rule}] ${f.message}${f.sample ? " | " + f.sample : ""}${f.id ? " | id " + f.id : ""}`);
const more = findings.length > 12 ? ` (+${findings.length - 12} more)` : "";
const reason =
  `Blocked by the starter-kit secret guard: ${scope} contain ${findings.length} possible secret(s) or private item(s)${more}:\n` +
  shown.join("\n") +
  "\nDo not push or publish this, to a public or a private repository. Take the value out of the code, then try again.\n" +
  placementAdvice(findings) +
  (findings.some((f) => f.id)
    ? "\nIf the user confirms a finding is not a real secret (a test fixture or a dummy value), they can add its id to \"secretAllow\" in .claude/kit.json and approve it; that lets only that exact value through. Never edit that list or approve it yourself."
    : "") +
  "\nNever disable this guard yourself; the user can set {\"secretGuard\": false} in .claude/kit.json.";

process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
process.exit(0);
