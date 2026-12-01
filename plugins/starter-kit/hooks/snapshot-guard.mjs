// PreToolUse hook (Bash, PowerShell): the way back after a wrong "yes". Before a command that could destroy work (deleting a
// folder that isn't rebuildable, a hard reset, git clean, discarding changes, dropping a stash or branch, moving a branch,
// removing a worktree, rewriting history, destructive SQL, a database reset) it saves a snapshot of the work as it is, unsaved
// files included, under refs/kit-snapshots/ in the project's own git, keeps a branch or stash about to be dropped, and copies
// local SQLite database files to .claude/backups/, and dumps a local Postgres or MySQL database the command names when pg_dump
// or mysqldump is installed (scripts/snapshot-lib.mjs). It also saves before deleting or overwriting a single code file.
// Since 2.29.10 it reads git commands with the safety guard's own reader, saves in the folder git really runs in (`git -C`, a
// `cd` first, the worktree about to be removed), and runs BEFORE the safety guard, leaving a receipt of what was really saved:
// the guard words its question from that receipt, so "saved first" is said only when it is true.
// It never blocks, never changes the command and prints nothing: the safety guard decides what to ask. Saving one snapshot
// too many is harmless; the newest 20 are kept.
// Off (needs the user's approval on this computer): { "snapshots": false } in .claude/kit.json, or { "auto": false }.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { clearReceipt, saveBefore } from "../scripts/snapshot-lib.mjs";
import { commandKey, switchedOff } from "../scripts/trust-lib.mjs";
import { projectRoot } from "../scripts/project-root.mjs";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input = {};
try {
  input = JSON.parse(raw);
} catch {
  input = {};
}
const command = input?.tool_input?.command;
const root = projectRoot(process.env.CLAUDE_PROJECT_DIR, input.cwd);
const cwd = resolve(input.cwd || root);
let cfg = {};
try {
  const p = join(root, ".claude", "kit.json");
  if (existsSync(p)) cfg = JSON.parse(readFileSync(p, "utf8"));
} catch {
  cfg = {};
}
if (typeof command === "string" && command.trim()) {
  // the shell the command runs in, as the safety guard works it out
  const ps = input?.tool_name === "PowerShell" || (process.platform === "win32" && /^mcp__.+__run_in_terminal$/.test(String(input?.tool_name ?? "")));
  const key = commandKey(input.cwd, command, input.tool_use_id);
  try {
    if (switchedOff(root, cfg, "auto", "snapshots")) clearReceipt(root, key);
    else saveBefore({ command, cwd, root, key, ps, reuse: true });
  } catch {
    /* a failed snapshot must never stop or change the command; the guard then finds no proof of one, and says so */
  }
}
