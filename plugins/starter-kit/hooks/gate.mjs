// The single entry point for the starter kit's hooks: `gate.mjs pre|post|stop|start`. Claude Code runs a hook as a separate
// program for every matching hook, and starting Node costs about 0.3 s each, so the old set-up made every shell command wait
// roughly 0.7 s. This runs the same individual hook scripts inside one process (see scripts/inprocess.mjs), in order:
//   pre   (before any tool)   flight recorder; for shell commands: snapshots (first since 2.29.10, so the safety guard can
//                             say what was really saved), safety guard, database, secret, plan (since 2.29.1; before
//                             that, redirects and scaffolders slipped past it), push, package guards;
//                             for file edits: file guard, plan check; for agent launches: the model check; for web fetches: the
//                             fetch guard (no secret leaves in an address). The first block ends the run.
//   post  (after any tool)    flight recorder; after file edits: dangerous-code warning, related tests; after shell commands: quiet
//                             output; after web fetches, searches and MCP tools: the injection warning.
//   stop  (a turn ends)       flight recorder, verify gate, docs gate.
//   start (a session starts)  session note (startup, clear, compact; resume and fork: one "still on" line, plus the
//                             resume-cost line when due), flight recorder, auto-update (startup only).
//   subagent (one starts)     tells starter-kit subagents where the kit's scripts are.
//   substop  (one finishes)   records its token use, checks the scout's pointers, and the conductor's "merged" claim, before anyone relies on them.
//   precompact / postcompact  what a compaction summary must keep; a record that one happened.
// Every hook stays a normal script that is tested alone and through here. A hook that crashes is reported, not skipped silently.
// Hands-off (2.30.0): with { "control": "hands-off" } in .claude/kit.json, approved on this computer, nobody is there to answer
// a guard's question, so in the "pre" step this answers it. A question the safety guard marks as covered (a snapshot the
// receipt proves holds everything the command removes) is withdrawn and the command is put on the owner's list; the owner's
// own approvals (trust.mjs, plan-approve.mjs) are still asked; every other question, from any guard, becomes a refusal that
// keeps the guard's reason. A block stays a block. Since 2.34.3 it also allows outright what no guard objected to, so Claude
// Code shows no prompt of its own (its deny and ask rules still win). scripts/control.mjs shows the list.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { combine, runHook } from "../scripts/inprocess.mjs";
import { testEnv } from "../scripts/test-env.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const url = (name) => pathToFileURL(join(HERE, `${name}.mjs`)).href;

// Every tool that runs a shell command: Bash, PowerShell on Windows (until 2.12.1 it skipped every guard), and, since 2.25.0, the
// Monitor tool (a command whose output streams back) and a terminal connector's run_in_terminal (types into the user's terminal).
export const isShellTool = (tool, ti = {}) => tool === "Bash" || tool === "PowerShell" || tool === "Monitor" || /^mcp__.+__run_in_terminal$/.test(String(tool ?? "")) || (!tool && typeof ti.command === "string");

// Guards whose crash must stop the action in the "pre" step, not just warn: the file, plan, model and fetch checks.
const GUARDS = new Set(["file-guard", "plan-gate", "agent-route", "fetch-guard"]);

export function pipeline(mode, input) {
  const ti = input?.tool_input ?? {};
  const tool = input?.tool_name;
  const isShell = isShellTool(tool, ti);
  const isEdit = ["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(tool) || (!tool && typeof ti.file_path === "string" && typeof ti.command !== "string");
  const isAgent = tool === "Agent" || tool === "Task" || tool === "SendMessage"; // a message wakes a finished agent (the round cap)
  const isOutside = tool === "WebFetch" || tool === "WebSearch" || /^mcp__/.test(String(tool ?? "")); // content written by strangers
  // Snapshots come before the safety guard (2.29.10): the guard words its question from what was really saved.
  if (mode === "pre") return ["flight-recorder", ...(isShell ? ["snapshot-guard", "safety-guard", "db-guard", "secret-guard", "plan-gate", "push-gate", "package-guard"] : isEdit ? ["file-guard", "plan-gate"] : isAgent ? ["agent-route"] : tool === "WebFetch" ? ["fetch-guard"] : [])];
  if (mode === "post") return ["flight-recorder", ...(isEdit ? ["code-warn", "test-related"] : isShell && !isOutside ? ["quiet-output"] : isOutside ? ["inject-warn"] : [])];
  if (mode === "stop") return ["flight-recorder", "verify-gate", "docs-gate"];
  // A resumed or forked chat already holds the note; session-start then only says what resuming costs, when it is worth saying.
  if (mode === "start") return [...(["startup", "clear", "compact", "resume", "fork", undefined].includes(input?.source) ? ["session-start"] : []), "flight-recorder", ...(input?.source === "startup" ? ["auto-update"] : [])];
  if (mode === "subagent") return ["subagent-start"];
  if (mode === "substop") return ["flight-recorder", "scout-check", "conductor-check"];
  if (mode === "precompact") return ["compact-notes"];
  if (mode === "postcompact" || mode === "postfail") return ["flight-recorder"]; // a failed tool call is recorded as failed, not as blocked
  return [];
}

// ---------- hands-off ----------
// The project, whether hands-off is on for it (asked for in kit.json AND approved on this computer), and the library that
// knows where its list is kept. Loaded only when it is needed: a command no guard asks about pays nothing for this.
async function controlOf(input) {
  try {
    const { projectRoot } = await import("../scripts/project-root.mjs");
    const lib = await import("../scripts/trust-lib.mjs");
    const root = projectRoot(process.env.CLAUDE_PROJECT_DIR, input?.cwd);
    const p = join(root, ".claude", "kit.json");
    const cfg = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
    return { on: cfg?.control === "hands-off" && lib.isTrusted(root, "control:hands-off"), root, lib };
  } catch {
    return { on: false }; // unreadable: nothing changes, the question is asked as before
  }
}
const writeLine = (file, entry) => {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${typeof entry === "string" ? entry : JSON.stringify(entry)}\n`);
};
const REFUSAL = /"permissionDecision":\s*"deny"/;
function refusal(reason) {
  const why = String(reason).replace(/\s*Approve only if you meant this\./, "").trim();
  const tool = /OVERWRITES CODE/.test(why) ? " To change a code file, use the Write or Edit tool: the kit checks those without a question." : "";
  return `Refused, not asked: this project runs hands-off, so nobody is here to answer a safety question. ${why}${/[.!?]$/.test(why) ? "" : "."}${tool} Pick a safer way to reach the same result, or leave this step and write it down for the owner. Do not retry it as it is, and never edit .claude/kit.json yourself.`;
}
// The gate's output with an "allow" added: kept as it is when a hook printed plain text (not a decision the kit can extend).
function allowed(stdout) {
  const allow = { permissionDecision: "allow", permissionDecisionReason: "Starter kit: this project runs hands-off and no safety check objected." };
  if (!stdout.trim()) return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...allow } });
  try {
    const j = JSON.parse(stdout);
    if (j && typeof j === "object" && j.hookSpecificOutput && typeof j.hookSpecificOutput === "object") {
      j.hookSpecificOutput = { hookEventName: "PreToolUse", ...j.hookSpecificOutput, ...allow };
      return JSON.stringify(j);
    }
  } catch {
    /* plain text */
  }
  return stdout;
}
// After a let-through command: the list learns whether it ran or failed (Claude Code's tool_use_id ties the two together).
async function markOutcome(mode, input) {
  try {
    const id = input?.tool_use_id;
    if (!id || typeof id !== "string") return;
    const { projectRoot } = await import("../scripts/project-root.mjs");
    const { handsOffLog } = await import("../scripts/trust-lib.mjs");
    const log = handsOffLog(projectRoot(process.env.CLAUDE_PROJECT_DIR, input?.cwd));
    // the list, and the parts of it a put-away left under a moved-aside name (an entry not shown yet stays there)
    let parts = [];
    try {
      parts = readdirSync(dirname(log)).filter((n) => n.startsWith(`${basename(log)}.`) && /\.(showing|rest)$/.test(n)).map((n) => join(dirname(log), n));
    } catch {
      /* no folder yet: no list */
    }
    const named = (file) => {
      try {
        return readFileSync(file, "utf8").includes(`"id":${JSON.stringify(id)}`);
      } catch {
        return false;
      }
    };
    if (![log, ...parts].some(named)) return;
    writeLine(log, { at: new Date().toISOString(), event: mode === "post" ? "ran" : "failed", id });
  } catch {
    /* the list then says there is no record that it ran */
  }
}

export async function main(mode, only = null) {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  let input = {};
  try {
    input = JSON.parse(raw);
  } catch {
    /* each hook handles unparseable input itself */
  }
  const names = only ?? pipeline(mode, input); // `only` is for tests: run exactly these hooks, whatever the input looks like
  // The safety guard adds two notes for this gate to its question (`kitRules`, `kitCovered`) only when asked to; they are
  // taken off again below, at every level, so nothing of the kit's own reaches Claude Code.
  if (mode === "pre") process.env.KIT_GATE_KEYS = "1";
  let control = null;
  const lets = []; // questions withdrawn in this run: { r, asked, rules, saved }
  const refused = [];
  const settle = async (name, r) => {
    let j = null;
    try {
      j = JSON.parse(r.out);
    } catch {
      return;
    }
    const h = j?.hookSpecificOutput;
    if (!h || typeof h !== "object") return;
    const mine = name === "safety-guard";
    const rules = mine && Array.isArray(h.kitRules) ? h.kitRules.map(String) : [];
    const cover = mine && Array.isArray(h.kitCovered) ? h.kitCovered.filter((s) => s && typeof s.dir === "string" && typeof s.id === "string" && s.id) : [];
    if ("kitRules" in h || "kitCovered" in h) {
      delete h.kitRules;
      delete h.kitCovered;
      r.out = JSON.stringify(j);
    }
    if (h.permissionDecision !== "ask") return;
    control ??= await controlOf(input);
    if (!control.on) return;
    if (rules.length && rules.every((id) => id === "trust-commands")) return; // the owner's own approval: only they can give it
    if (cover.length) {
      lets.push({ r, asked: r.out, rules, saved: cover });
      r.out = "";
      return;
    }
    const reason = refusal(h.permissionDecisionReason ?? "");
    r.out = JSON.stringify({ hookSpecificOutput: { hookEventName: h.hookEventName ?? "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } });
    refused.push({ at: new Date().toISOString(), event: "refused", guard: name, rules, why: String(h.permissionDecisionReason ?? "").replace(/\s*Approve only if you meant this\./, "").slice(0, 400) });
  };
  // A shell command that could not be checked is refused (exit 2 blocks it), and so is an edit, agent launch or fetch whose guard
// crashed. Everywhere else a broken hook only warns, so a bug
  // can never lock a session; the refusal says how to find out what is wrong.
  // The same for the guards that decide whether an edit, an agent launch or a web fetch may happen (file, plan, model, fetch).
  const isShell = isShellTool(input?.tool_name, input?.tool_input ?? {});
  const results = [];
  let broken = null;
  let brokenGuard = false; // a crash in a guard whose refusal protects something
  try {
    for (const name of names) {
      const r = await runHook(url(name), raw);
      results.push(r);
      if (mode === "pre" && r.out) await settle(name, r);
      if (r.crashed) {
        const why = `${name}: ${String(r.crashed?.message ?? r.crashed).split("\n")[0]}`;
        if (!broken || (GUARDS.has(name) && !brokenGuard)) broken = why;
        if (GUARDS.has(name)) brokenGuard = true;
      }
      // A block or a refusal settles it: skip the rest (saves time, and never runs a network check for a command that is refused).
      if (r.code === 2 || REFUSAL.test(r.out)) break;
    }
  } catch (e) {
    broken = `the hook runner: ${String(e?.message ?? e).split("\n")[0]}`;
    brokenGuard = names.some((n) => GUARDS.has(n));
  }
  let c = combine(results);
  // Hands-off records. A withdrawn question goes on the owner's list only when nothing else stops the command, and the
  // snapshot it relies on is marked to be kept; if that cannot be written down, the question is asked after all.
  if (lets.length && !broken && c.code === 0 && !/"permissionDecision":\s*"(ask|deny)"/.test(c.stdout)) {
    const held = []; // keep-lines written for this command, taken back out if the list cannot be written
    try {
      const { handsOffLog, keptSnapshotsFile } = control.lib;
      const saved = lets.flatMap((l) => l.saved).map((s) => ({ dir: s.dir, id: s.id, store: typeof s.store === "string" ? s.store : "" }));
      for (const s of saved) {
        if (!s.store) continue;
        writeLine(keptSnapshotsFile(s.store), s.id);
        held.push(s);
      }
      writeLine(handsOffLog(control.root), { at: new Date().toISOString(), event: "let", id: typeof input.tool_use_id === "string" ? input.tool_use_id : "", command: String(input?.tool_input?.command ?? "").replace(/\s+/g, " ").trim().slice(0, 160), rules: [...new Set(lets.flatMap((l) => l.rules))], saved });
    } catch {
      // No list entry names these snapshots, so no --shown would ever release them (until 2.30.0's review they stayed for ever).
      for (const s of held) control.lib.releaseKept(s.store, [s.id]);
      for (const l of lets) l.r.out = l.asked;
      c = combine(results);
    }
  }
  if (refused.length) {
    try {
      for (const e of refused) writeLine(control.lib.handsOffLog(control.root), e);
    } catch {
      /* the refusal stands; only the owner's list misses it */
    }
  }
  // Hands-off allows (2.34.3, owner: "It should apply to any Claude using this plugin"). Nobody is there to click, so a call no
  // guard objected to (and every withdrawn question above) is allowed outright: Claude Code then shows no prompt of its own, in
  // any app or on any computer the kit runs in, with no allow rules in a settings file. A deny or ask rule in the settings still
  // wins over this (Claude Code checks them regardless), and so does a refusal, a block or a crashed guard here.
  if (mode === "pre" && !broken && c.code === 0 && !/"permissionDecision"/.test(c.stdout)) {
    control ??= await controlOf(input);
    if (control.on) c = { ...c, stdout: allowed(c.stdout) };
  }
  if ((mode === "post" || mode === "postfail") && isShell) await markOutcome(mode, input);
  const failClosed = mode === "pre" && (isShell || brokenGuard);
  if (broken && failClosed && c.code !== 2 && !REFUSAL.test(c.stdout)) {
    process.stderr.write(`A starter-kit guard crashed, so this ${isShell ? "command" : "action"} was not checked and was not run (${broken}). Tell the user, and run the kit's doctor: node "${join(HERE, "..", "scripts", "doctor.mjs")}" --project .\n`);
    process.exitCode = 2;
    return;
  }
  if (c.stdout) process.stdout.write(c.stdout);
  if (c.stderr) process.stderr.write(c.stderr);
  process.exitCode = c.code;
}

if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase()) {
  // KIT_GATE_ONLY (run just these hooks) is a test aid. A project's settings can set environment variables, and with
  // KIT_GATE_ONLY=flight-recorder every guard would be off, so it counts only under node's test runner.
  const only = testEnv("KIT_GATE_ONLY") ? testEnv("KIT_GATE_ONLY").split(",") : null;
  await main(process.argv[2], only);
}
