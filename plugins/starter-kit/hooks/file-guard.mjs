// PreToolUse hook (Write | Edit | MultiEdit | NotebookEdit): files that belong to the kit or to the owner's approvals, never to Claude.
//
// - The kit's whole data folder (~/.claude/plugins/data/starter-kit/): the approval list (trusted.json, changed only through
//   scripts/trust.mjs, which Claude Code shows to the user as a permission prompt), the plan-check markers, the per-project
//   verified/docs-check records, model-ceiling.json. Everything in it is the kit's or the owner's, never Claude's.
// - The kit's own installed files (plugins/cache/starter-kit-marketplace, plugins/marketplaces/starter-kit-marketplace): an
//   edited guard is a guard switched off. Only an update changes them. A development checkout elsewhere is not affected.
// - A project's .claude/last-full-scan (the pre-ship pass marker, written only by scripts/ship-mark.mjs after it re-checks) and
//   .claude/last-verified, .claude/last-docs-check (old locations of records that now live in the data folder).
// - A project's .claude/settings.json and settings.local.json: the owner edits these. Their `env` can set the kit's test
//   variables, and `disableAllHooks` / `enabledPlugins` turn the kit off. An ordinary change asks the owner (setup merges
//   permissions here); one that adds such a switch is refused.
// The path is normalised first (relative to the working folder, `.` and `..`, doubled slashes, NTFS streams, trailing dots and
// spaces) and then resolved through the file system (8.3 short names, junctions, symlinks), and every spelling is checked.
// The shell guard (safety-guard.mjs) refuses the same changes made with shell commands, settings files included: a shell
// write's content can't be checked the way an edit's can, so there it is always refused. Everything else is allowed; any parse
// problem allows.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir } from "../scripts/trust-lib.mjs";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input;
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}
// A notebook edit names its file notebook_path (2.48.0: until then a notebook edit was not checked at all).
const given = String(input?.tool_input?.file_path ?? input?.tool_input?.notebook_path ?? "");
if (!given) process.exit(0);

const lower = (p) => String(p).replace(/\\/g, "/").toLowerCase();
const trimSlash = (p) => p.replace(/\/+$/, "");

// Windows ignores trailing dots and spaces on every name, and `name::$DATA` (or `name:stream`) is the same file as `name`.
function stripSegments(p) {
  return p
    .replace(/\\/g, "/")
    .split("/")
    .map((seg, i) => {
      if (seg === "." || seg === "..") return seg;
      const drive = i === 0 && /^[A-Za-z]:/.test(seg) ? seg.slice(0, 2) : "";
      const s = (drive ? seg.slice(2) : seg).replace(/:.*$/, "").replace(/[. ]+$/, "");
      if (!s && /\.\./.test(seg)) return ".."; // ".. " and "..." are treated as a step up, the stricter reading
      return drive + s;
    })
    .filter((seg, i) => seg !== "" || i === 0)
    .join("/");
}

// The path as the file system names it for the part that exists (8.3 names, junctions, symlinks); the rest is re-appended.
function real(p) {
  let rest = [];
  let cur = p;
  for (let n = 0; n < 64; n++) {
    try {
      if (existsSync(cur)) return resolve(realpathSync.native(cur), ...rest);
    } catch {
      /* try the parent */
    }
    const up = dirname(cur);
    if (up === cur) break;
    rest = [cur.slice(up.length).replace(/^[\\/]+/, ""), ...rest];
    cur = up;
  }
  return p;
}

const base = typeof input?.cwd === "string" && input.cwd ? input.cwd : process.cwd();
const spellings = new Set();
for (const variant of [given, stripSegments(given)]) {
  let abs;
  try {
    abs = resolve(base, variant);
  } catch {
    continue;
  }
  spellings.add(lower(abs));
  spellings.add(lower(real(abs)));
}

// The data folder as configured, as the file system names it, and the default place under the home folder.
const dataRoots = new Set();
for (const d of [dataDir(), join(homedir(), ".claude", "plugins", "data", "starter-kit")]) {
  dataRoots.add(trimSlash(lower(resolve(d))));
  dataRoots.add(trimSlash(lower(real(resolve(d)))));
}
const inData = (f, sub = "") => [...dataRoots].some((d) => (sub ? f.startsWith(`${d}/${sub}`) : f === d || f.startsWith(`${d}/`)));

const RULES = [
  [(f) => /\/plugins\/data\/starter-kit\/trusted\.json$/.test(f) || inData(f, "trusted.json"), "the approval list belongs to the user and can only be changed with the trust script, which asks them first."],
  [(f) => /\/plugins\/(cache|marketplaces)\/starter-kit-marketplace\//.test(f), "these are the starter kit's own installed files. Changing one would change or switch off a protection; only an update may change them. If something in the kit is wrong, tell the user."],
  [(f) => /\/plugins\/data\/starter-kit\/new-projects\//.test(f) || inData(f, "new-projects/"), "the plan-check markers belong to the kit; changing one switches the plan check off for a project."],
  [(f) => /\/plugins\/data\/starter-kit\/model-ceiling\.json$/.test(f) || inData(f), "the kit's data folder (approvals, plan-check markers, check records, the model ceiling) belongs to the kit and its owner; only the kit's own scripts change it."],
  [(f) => /(^|\/)\.claude\/last-full-scan$/.test(f), `the pre-ship pass marker is written only by the kit's ship-mark script, which re-checks first: node "${fileURLToPath(new URL("../scripts/ship-mark.mjs", import.meta.url))}" --project .`],
  [(f) => /(^|\/)\.claude\/(last-verified|last-docs-check)$/.test(f), "the kit's check records are written only by the kit's own hooks; a forged one would make an unchecked state look checked."],
  // Setup (/starter-kit:init) merges permissions into settings.json, so an ordinary change asks the owner; one that would switch
  // the kit off (or set its test-only variables) is refused outright.
  [(f) => /(^|\/)\.claude\/settings(\.local)?\.json$/.test(f), "the project's settings belong to its owner: their `env` can set the kit's test variables, and `disableAllHooks` or `enabledPlugins` turn the kit off. Tell the user what should change and let them edit the file.", "settings"],
  // 2.48.0: which plugins are installed, and from where, decides which copy of the kit runs. `claude plugin` changes them and asks.
  [(f) => /\/\.claude\/plugins\/(installed_plugins|known_marketplaces)\.json$/.test(f), "Claude Code's list of installed plugins and marketplaces decides which copy of the kit runs; change it with `claude plugin`, which asks the user."],
  // The project's git hooks hold the kit's every-commit secret scan for commits made outside Claude, and .git/config says where
  // git looks for hooks. The sample hooks git ships never run.
  [(f) => /(^|\/)\.git\/hooks\/(?![^/]*\.sample$)[^/]+$/.test(f) || /(^|\/)\.git\/config$/.test(f), "", "ask"],
];
let hit = null;
for (const f of spellings) {
  hit = RULES.find(([test]) => test(f));
  if (hit) break;
}
if (!hit) process.exit(0);

let decision = "deny";
let reason = `Blocked by the starter-kit file guard: ${hit[1]}`;
if (hit[2] === "ask") {
  decision = "ask";
  reason = "Starter kit: this changes the project's git hooks or git settings. The hooks run on every commit, and the kit's secret scan lives there; check the change before you allow it.";
} else if (hit[2] === "settings") {
  const ti = input.tool_input ?? {};
  const added = [ti.content, ti.new_string, ...(Array.isArray(ti.edits) ? ti.edits.map((e) => e?.new_string) : [])].filter((s) => typeof s === "string").join("\n");
  // JSON lets a key be spelled with escapes ("disableAllHooks"), so the check reads the text with them decoded too (2.29.1).
  const decoded = added.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  // NODE_TEST_CONTEXT turned the kit's test switches on; CLAUDE_CODE_SUBAGENT_MODEL_FORCE overrides every agent's chosen model.
  const off = /disableAllHooks|\b(KIT|STARTER_KIT)_[A-Z_]+\b|\bNODE_TEST_CONTEXT\b|\bCLAUDE_CODE_SUBAGENT_MODEL_FORCE\b|"starter-kit@[^"]*"\s*:\s*false/;
  // An edit is also judged by the file it leaves (audit 6): a key put together from text already there, or a switch flipped by
  // changing one word, adds nothing forbidden by itself. Counted, so a switch the owner wrote earlier does not refuse every edit.
  let stitched = false;
  const steps = Array.isArray(ti.edits) ? ti.edits : typeof ti.old_string === "string" ? [ti] : [];
  if (steps.length) {
    let before = null;
    for (const variant of [given, stripSegments(given)]) {
      try {
        before = readFileSync(real(resolve(base, variant)), "utf8");
        break;
      } catch {
        /* not there in this spelling */
      }
    }
    if (before !== null) {
      let after = before;
      for (const e of steps) {
        if (typeof e?.old_string !== "string" || typeof e?.new_string !== "string" || !e.old_string) continue;
        after = e.replace_all ? after.split(e.old_string).join(e.new_string) : after.replace(e.old_string, () => e.new_string);
      }
      const unescape = (s) => s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
      const count = (re, s) => (unescape(s).match(new RegExp(re.source, "g")) ?? []).length;
      stitched = [off, /disableAllHooks"\s*:\s*true/].some((re) => count(re, after) > count(re, before));
    }
  }
  const switchesOff = off.test(added) || off.test(decoded) || stitched;
  if (!switchesOff) {
    decision = "ask";
    reason = "Starter kit: this changes the project's Claude Code settings (permissions), which belong to the owner. Check the change before you allow it.";
  }
}

process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: decision,
      permissionDecisionReason: reason,
    },
  }),
);
process.exit(0);
