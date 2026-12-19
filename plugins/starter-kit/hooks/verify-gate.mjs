// Stop hook: Claude may not end a turn with the project's checks failing.
//
// When Claude finishes a turn and the code has changed since the last time the checks passed, this runs the
// project's own check commands (listed by /starter-kit:init in .claude/kit.json as "verify": ["npm test", ...]).
// If one fails, the turn does not end: the failure output goes back to Claude, which must fix it or tell the
// user plainly what is broken. Passing checks cost no tokens.
//
// It blocks at most once per turn and once per distinct state of the code, so it can never loop:
//   - stop_hook_active (Claude is already continuing because of this hook) -> let the turn end
//   - same code state as the last run -> nothing new to say
// Does nothing when: the project isn't set up, there is no "verify" list, only docs or .claude/ config changed, the checks time
// out, or .claude/kit.json has { "verifyGate": false } or { "auto": false }.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isTrusted, projectStateFile, switchedOff } from "../scripts/trust-lib.mjs";
import { remoteDbHosts } from "../scripts/db-lib.mjs";
import { runLimited } from "../scripts/run-limited.mjs";
import { projectRoot } from "../scripts/project-root.mjs";

const done = () => process.exit(0);
let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input = {};
try {
  input = JSON.parse(raw);
} catch {
  done();
}
if (input.stop_hook_active) done();

const root = projectRoot(process.env.CLAUDE_PROJECT_DIR, input.cwd);
const read = (p) => {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return null;
  }
};
if (!(read(join(root, "CLAUDE.md")) ?? "").includes("starter-kit:managed")) done();

let cfg = {};
try {
  cfg = JSON.parse(read(join(root, ".claude", "kit.json")) ?? "{}");
} catch {
  done();
}
if (switchedOff(root, cfg, "auto", "verifyGate")) done(); // counts only once the owner approved it on this computer
const commands = Array.isArray(cfg.verify) ? cfg.verify.filter((c) => typeof c === "string" && c.trim()) : [];
if (!commands.length) done();

const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const head = git("rev-parse", "HEAD");
if (head.status !== 0) done();
const status = git("status", "--porcelain").stdout ?? "";
const diff = git("diff", "HEAD").stdout ?? "";
// `git diff HEAD` does not show files git has not been told about yet, and `status` shows only their names: editing a new file
// would look like no change at all. So the contents of untracked, not-ignored files go into the fingerprint too, cheaply:
// files over 1 MB (or past 32 MB in total) count by size and modified time. No such files adds nothing, so the fingerprint is
// the same as before. scripts/ship-mark.mjs computes the same value; change both together.
const untracked = () => {
  const names = (git("ls-files", "--others", "--exclude-standard", "-z").stdout ?? "").split("\0").filter(Boolean).sort();
  if (!names.length) return "";
  const h = createHash("sha256");
  let budget = 32 * 1024 * 1024;
  for (const n of names) {
    h.update(`${n}\0`);
    try {
      const st = lstatSync(join(root, n));
      if (st.isFile() && st.size <= 1024 * 1024 && st.size <= budget) {
        budget -= st.size;
        h.update(readFileSync(join(root, n)));
      } else h.update(`${st.size}:${st.mtimeMs}`);
    } catch {
      h.update("?"); // vanished while reading: the next run sees the change
    }
    h.update("\0");
  }
  return h.digest("hex");
};
const fingerprint = createHash("sha256").update(head.stdout).update(status).update(diff).update(untracked()).digest("hex");

// The record of what was checked lives in the kit's data folder, keyed by project: a file inside the project could be forged
// (scripts/ship-mark.mjs would have trusted it). The old project-local file is never read, only removed.
const stateFile = projectStateFile(root, "last-verified");
try {
  rmSync(join(root, ".claude", "last-verified"), { force: true });
} catch {
  /* best effort */
}
const saveState = (state) => {
  try {
    mkdirSync(dirname(stateFile), { recursive: true });
    writeFileSync(stateFile, JSON.stringify(state));
  } catch {
    /* best effort */
  }
};
let last = {};
try {
  last = JSON.parse(read(stateFile) ?? "{}");
} catch {
  /* treat as never verified */
}
if (last.fingerprint === fingerprint) done();

// Only documentation, or Claude Code's own config under .claude/ (agent files, local settings, the kit's switches), changed
// since the last run: nothing to verify. The kit itself writes .claude/ at milestone boundaries; that is not a code change.
// Except .claude/kit.json: it holds the check commands themselves, and an edited command must be asked about again.
const DOC = /\.(md|mdx|txt|rst)$/i;
const notCode = (f) => DOC.test(f) || (/^\.claude\//.test(f.replace(/\\/g, "/")) && !/^\.claude\/kit\.json$/.test(f.replace(/\\/g, "/")));
if (last.head === head.stdout.trim()) {
  // -z: names come back unquoted, and a rename or copy lists the old path too. A code file renamed to a docs name is still a
  // code change, so every path involved must pass, not only the new one.
  const parts = (git("status", "--porcelain", "-z").stdout ?? "").split("\0").filter(Boolean);
  const changed = [];
  for (let i = 0; i < parts.length; i++) {
    changed.push(parts[i].slice(3));
    if (/[RC]/.test(parts[i].slice(0, 2)) && parts[i + 1]) changed.push(parts[++i]);
  }
  if (changed.length && changed.every(notCode)) done();
}

// SECURITY: these commands come from the project's own kit.json. Run them only if the user approved this exact
// text on this computer (see scripts/trust-lib.mjs); otherwise ask once and run nothing.
const unapproved = commands.filter((c) => !isTrusted(root, `verify:${c.trim()}`)); // approvals are stored trimmed (entriesOf)
if (unapproved.length) {
  saveState({ fingerprint, head: head.stdout.trim(), ok: null, untrusted: true, when: new Date().toISOString() });
  const trustScript = fileURLToPath(new URL("../scripts/trust.mjs", import.meta.url));
  process.stderr.write(
    "This project lists check commands that you have not approved on this computer, so none were run:\n" +
      unapproved.map((c) => `- ${c}`).join("\n") +
      "\nAsk the user ONE plain yes/no question, as a short message of its own (not the last line of a long report, where it gets missed) and before other news: \"May I automatically run this project's own checks (" +
      unapproved.join(", ") +
      ") whenever I finish a change?\" If they say yes, run: node \"" +
      trustScript +
      "\" --project \"" +
      root +
      "\" (they will see a permission prompt showing these exact commands). If they say no, carry on without the automatic checks and don't ask again this session.\n",
  );
  process.exit(2);
}

// Never run the project's checks against a database somewhere else: tests can change or wipe data. The session note tells
// Claude why the checks are off (see session-start.mjs).
if (remoteDbHosts(root).length) done();

const budgetMs = Number(process.env.KIT_VERIFY_BUDGET_MS || 240000);
const started = Date.now();
let failure = null;
const notRun = []; // a check whose tool is missing has not passed (until 2.25.0 it was recorded as a pass)
let timedOut = null; // the check that ran out of time
for (const cmd of commands) {
  const left = budgetMs - (Date.now() - started);
  if (left <= 0) {
    timedOut = cmd;
    break;
  }
  // On time-out the whole process tree is killed (the shell's own timeout leaves the test run going on Windows).
  const r = await runLimited(cmd, { cwd: root, timeout: left });
  if (r.timedOut) {
    timedOut = cmd;
    break;
  }
  if (r.error) done(); // could not start: not a verdict
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  if (/is not recognized as an internal or external command|: command not found|^\S*sh: \d+: .+: not found$|executable file not found/im.test(out)) {
    notRun.push({ cmd, line: out.trim().split("\n").find((l) => /not (recognized|found)/i.test(l)) ?? "" });
    continue;
  }
  if (r.status !== 0) {
    failure = { cmd, tail: out.trimEnd().split("\n").slice(-40).join("\n") };
    break;
  }
}

// Recorded for this exact state of the code either way, so a check that is too slow is not run again (240 s each time) until
// the code changes.
saveState({ fingerprint, head: head.stdout.trim(), ok: failure ? false : timedOut || notRun.length ? null : true, notRun: notRun.map((n) => n.cmd), timedOut: timedOut ?? undefined, when: new Date().toISOString() });
// A check that ran out of time is not a failure of the code: the turn may end (as before), the state is recorded as not passed.
if (timedOut && !failure) done();
if (!failure && notRun.length) {
  // Said once for this state of the code (the saved fingerprint), so it never loops.
  process.stderr.write(
    "These project checks could not run, so they have not passed:\n" +
      notRun.map((n) => `- ${n.cmd}${n.line ? ` (${n.line.trim().slice(0, 160)})` : ""}`).join("\n") +
      "\nUsually the project's dependencies are not installed here (a fresh worktree has none), or the command in .claude/kit.json is wrong. " +
      "Install the dependencies or correct the command, and run the checks again. Until they run, report these checks to the user as not run, never as passed.\n",
  );
  process.exit(2);
}
if (!failure) done();

process.stderr.write(
  `The project's checks are failing, so this turn is not finished.\n$ ${failure.cmd}\n${failure.tail}\n\n` +
    "Fix the cause (never weaken or delete a test to get past this) and run the check again. If it was already " +
    "failing before your changes, or you cannot fix it, stop and tell the user in plain words what is broken and what you recommend.\n",
);
process.exit(2);
