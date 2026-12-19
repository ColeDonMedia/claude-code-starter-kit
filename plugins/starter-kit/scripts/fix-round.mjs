// After a failed review: wake the builder that built the feature, or start a fresh one in its worktree? Costs no tokens.
// A woken builder keeps everything it read, which is worth having while it is small. But an agent's cache lasts five minutes
// and a review takes longer, so a builder that ended with a large context is sent all of it again at full price and then carries
// it through every step of the fix. Measured on one project's whole history (291 agent runs): 41 builders were woken cold with
// a median 145,000 tokens of context and ran a median 46 more turns at that size. A fresh builder starts near 19,000 and reads
// only what the findings name. So: large and cold, start fresh with a written brief; otherwise wake the same one, as before.
// Run: node fix-round.mjs --project <dir>     (prints RESUME, FRESH BUILDER with the brief to fill in, or STOP past the round cap; changes nothing)
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readState, roundCapRefusal } from "./build-state.mjs";
import { CACHE_MINUTES, readLog } from "./flight-lib.mjs";

// Below this a resumed builder is about as cheap as a fresh one that has to read its way back in, and it knows more.
export const FRESH_FROM = 80000;
const n = (v) => Math.round(v).toLocaleString("en-US");

export function decide({ context, idleMin }) {
  if (!(context > 0) || idleMin == null) return { pick: "RESUME", why: "the last builder's size was not recorded" };
  if (context < FRESH_FROM) return { pick: "RESUME", why: `it holds ${n(context)} tokens of context, little enough that what it already knows is worth keeping` };
  if (idleMin < CACHE_MINUTES) return { pick: "RESUME", why: `it stopped ${Math.round(idleMin)} minute(s) ago, so its ${n(context)} tokens are still cached` };
  return { pick: "FRESH", why: `the last builder holds ${n(context)} tokens of context and stopped ${Math.round(idleMin)} minutes ago, so its cache is gone: waking it would send all of that again and carry it through every step of the fix` };
}

const git = (cwd, ...a) => {
  const r = spawnSync("git", ["-C", cwd, ...a], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\n").filter(Boolean) : [];
};
const cut = (list, max) => (list.length > max ? [...list.slice(0, max), `… and ${list.length - max} more`] : list);

export function fixRound(root, { now = Date.now() } = {}) {
  // Past the hard stop neither answer applies: the kit refuses both a new builder and a message to the old one (agent-route.mjs).
  const stop = roundCapRefusal(root);
  if (stop) return { pick: "STOP", why: stop, lines: [`STOP: do not send these findings to any builder. ${stop}`] };
  const s = readState(root);
  if (!s?.worktree || !s?.branch) return { pick: "RESUME", lines: ["RESUME: message the same builder with the findings (no build state for this project, so nothing to decide from)."] };
  const since = Date.parse(s.started) || 0;
  const last = readLog(root).filter((e) => e.ev === "use" && /(^|:)implementer$/.test(e.agent ?? "") && Date.parse(e.t) >= since).pop();
  const context = last ? Number(last.end) || Number(last.peak) || null : null;
  const idleMin = last ? (now - Date.parse(last.t)) / 60000 : null;
  const d = decide({ context, idleMin });
  if (d.pick === "RESUME") return { ...d, lines: [`RESUME: message the same builder with the findings (${d.why}).`] };
  const base = s.base || s.main;
  const commits = base ? git(s.worktree, "log", "--oneline", "--reverse", `${base}..${s.branch}`) : [];
  const files = base ? git(s.worktree, "diff", "--stat", `${base}...${s.branch}`) : [];
  const round = Number(s.round) || 2;
  return {
    ...d,
    lines: [
      `FRESH BUILDER: ${d.why}.`,
      `Start a new implementer (model: ${s.builder || "the one the first builder had"}, unless the stronger-builder rule names another) with the brief below, every <PASTE …> filled in. If it cannot be started, message the same builder instead.`,
      "",
      `FOLLOW-UP ROUND ${round}, in an existing worktree. Another builder built this feature; you fix what review found.`,
      `Work in ${s.worktree} on branch ${s.branch}: name that path in every command (\`git -C <path> …\`, or \`cd "<path>" && <command>\` as one command; a lone cd is lost) and ignore the worktree you were started in. Dependencies are already installed there; do not set it up again.`,
      `Item: ${s.item ?? "(see the findings)"}`,
      `What exists (${commits.length} commit(s) since ${String(base).slice(0, 9)}):`,
      ...cut(commits, 20).map((l) => "  " + l),
      "Files changed:",
      ...cut(files, 30).map((l) => "  " + l.trim()),
      "Read the lines each finding names before changing them, and what calls them; read by range, not whole files. Change nothing a finding does not name.",
      "Fix every finding below, each with a test that fails first. The full suite, types and lint must pass before you hand back.",
      "Findings:",
      "  <PASTE every BLOCKS finding in full, with its file and line and the reviewer's reasoning>",
      "What the first builder handed back (each criterion and its test), so you know what must keep passing:",
      "  <PASTE the first builder's hand-back>",
    ],
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--project");
  console.log(fixRound(resolve(i > 0 ? process.argv[i + 1] : ".")).lines.join("\n"));
}
