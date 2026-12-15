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
  " (3) Lookups that do not depend on each other go in one message, not one per turn.";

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
      additionalContext: `KIT SCRIPTS: ${SCRIPTS}. Wherever your instructions say \${CLAUDE_PLUGIN_ROOT}/scripts, this is that folder. If a script there is missing, say so and skip that step; never guess another path.${input.agent_type === "starter-kit:implementer" ? BUILDER : ""}`,
    },
  }),
);
