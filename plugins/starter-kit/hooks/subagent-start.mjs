// SubagentStart hook: tells every starter-kit subagent (builder, reviewers, red team, researcher) where the kit's helper scripts
// are, as a real path. Subagents do not see the main session's note, and their instructions name the scripts as
// `${CLAUDE_PLUGIN_ROOT}/scripts/…`; this line makes sure they can find them either way. Prints nothing for other agents, or
// when the project has switched the kit off with { "auto": false }.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { switchedOff } from "../scripts/trust-lib.mjs";
import { projectRoot } from "../scripts/project-root.mjs";

const SCRIPTS = fileURLToPath(new URL("../scripts", import.meta.url));
// Said to the builder only, here and not in implementer.md: every turn re-reads the whole context, so these three habits are
// what keep a long build cheap (measured over 37 builder runs: whole-file reads and one-command turns were the largest cost).
const BUILDER =
  " SPEND LESS, SAME WORK: (1) In a long file read the lines you need with offset and limit (the brief's pointers, Grep or" +
  " `code-index.mjs --find <name>` give the lines); a long file opened whole is answered with its outline." +
  " (2) Stage, commit and check in ONE command, naming the files: `git add <files> && git commit -m \"<message>\" && git status --short`;" +
  " after a test run that must pass, chain it in front: `<test command> && git add <files> && git commit -m \"<message>\"`." +
  " (3) Lookups that do not depend on each other go in one message, not one per turn." +
  " (4) Read code with Read, Grep and Glob, never `cat`, `sed -n`, `head` or `grep` in the shell: shell reads skip the outline." +
  " (5) Commands the worktree accepts first time: one plain command or an `&&` chain, run from your worktree (in a" +
  " follow-up round, the one the brief names: put its path in each command, as `git -C <path>` or `cd \"<path>\" && <command>`;" +
  " a lone `cd` is lost). No heredocs and no `cd` anywhere else: a helper script goes in a file with Write, then `node <file>`; never commit it." +
  " (6) Before you hand back, read your own diff once against every acceptance criterion and rule in the brief: what you catch" +
  " now costs minutes, what a reviewer catches costs a whole fix round.";
// Said to every agent that reads and judges (measured: 294 reviewer and 254 security-reviewer turns were one lookup straight after another).
const BATCH = " FEWER TURNS: every turn re-reads everything so far, so lookups that do not depend on each other (Read, Grep, Glob, read-only git) go in ONE message.";
// The launching agent re-reads each report on every later turn (measured: 280 reports, about 554,000 tokens, in the conductor's context).
const REPORT =
  " SHORT REPORT: keep everything your instructions require in the report and add nothing else. Each BLOCKS finding in full with" +
  " file:line and its evidence; each LATER finding in one line; test results as counts plus the failing names. No restated diff, no pasted passing output.";
// Review agents each ran the full suite on the same commit (scripts/test-once.mjs).
const ONCE = (scripts) =>
  ` TESTS ONCE: run a full test suite as \`node "${scripts}/test-once.mjs" --project <worktree> -- <test command>\`. At a commit where it` +
  " already ran with no unsaved changes it prints that run's real result instead of running again; add --fresh when you have a reason to doubt it.";
const JUDGES = ["reviewer", "challenger", "security-reviewer", "ui-reviewer"];
const WRITES_REPORT = ["implementer", ...JUDGES, "red-team", "user-tester", "investigator"];
function extra(role, scripts) {
  return (role === "implementer" ? BUILDER : "") + (role !== "implementer" && WRITES_REPORT.includes(role) ? BATCH : "") + (WRITES_REPORT.includes(role) ? REPORT : "") + (JUDGES.includes(role) ? ONCE(scripts) : "");
}

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input = {};
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}
if (!/^starter-kit:/.test(String(input.agent_type ?? ""))) process.exit(0);

const root = projectRoot(process.env.CLAUDE_PROJECT_DIR, input.cwd);
let off = false;
try {
  const p = join(root, ".claude", "kit.json");
  if (existsSync(p)) off = switchedOff(root, JSON.parse(readFileSync(p, "utf8")), "auto"); // counts only once the owner approved it
} catch {
  /* bad json: still say where the scripts are */
}
if (off) process.exit(0);

process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "SubagentStart",
      additionalContext: `KIT SCRIPTS: ${SCRIPTS}. Wherever your instructions say \${CLAUDE_PLUGIN_ROOT}/scripts, this is that folder. If a script there is missing, say so and skip that step; never guess another path.${extra(String(input.agent_type).replace("starter-kit:", ""), SCRIPTS)}`,
    },
  }),
);
