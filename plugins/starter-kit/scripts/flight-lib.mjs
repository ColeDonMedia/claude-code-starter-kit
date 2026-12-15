// Flight recorder storage: a small local log of WHAT the kit did in a session, so a person (or the next session)
// can see where a workflow went wrong without anyone having to describe it.
// It records names only: event, tool name, which workflow or agent ran, the program a shell command started (never its
// arguments), a time. Never prompts, file contents, command arguments, paths or secrets. The log lives in the user's own
// folder (not in the project), so it can never be committed or pushed by accident.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const MAX_BYTES = 1_000_000;

export function logDir() {
  return process.env.STARTER_KIT_FLIGHT_DIR || join(homedir(), ".claude", "plugins", "data", "starter-kit", "flight");
}

export function logPath(root) {
  const id = createHash("sha1").update(resolve(root).toLowerCase()).digest("hex").slice(0, 12);
  return join(logDir(), `${id}.jsonl`);
}

// Model names are recorded only when they look like one: an alias the Agent tool takes, or a Claude model id. Anything else
// (a mistake, or text that should never be in a log) becomes "other", so a model field can never carry a secret.
const ALIASES = new Set(["haiku", "sonnet", "opus", "fable", "inherit", "default", "best"]);
export function modelName(v) {
  const s = typeof v === "string" ? v : typeof v?.id === "string" ? v.id : null;
  if (!s) return undefined;
  const m = s.trim().toLowerCase();
  if (ALIASES.has(m)) return m;
  return /^claude-[a-z]+(-[0-9]+){1,3}(-[0-9]{8})?(\[[0-9a-z]+\])?$/.test(m) ? m : "other";
}
export const effortName = (v) => (["low", "medium", "high", "xhigh", "max"].includes(v) ? v : undefined);
export const count = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined);

// What one agent used, read from its own transcript when it finishes: the model and four token counts, nothing else. A message
// with several parts is written as several lines carrying the same usage, so each message id is counted once. An agent started in
// the background returns at once, so its launch never reports this; its transcript always does.
export const CACHE_MINUTES = 5; // how long an unused prompt cache lasts for an agent by default
export function transcriptUsage(path) {
  const seen = new Map();
  const at = [];
  let model;
  try {
    for (const line of readFileSync(path, "utf8").split("\n")) {
      if (!line.includes('"usage"')) continue;
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      const msg = e?.message;
      if (e?.type !== "assistant" || !msg?.usage) continue;
      const id = msg.id ?? e.uuid ?? seen.size;
      if (!seen.has(id)) at.push(Date.parse(e.timestamp)); // a message is logged once per part: its first line has its start time
      seen.set(id, msg.usage);
      if (typeof msg.model === "string" && !msg.model.startsWith("<")) model = msg.model;
    }
  } catch {
    return null;
  }
  if (!seen.size) return null;
  // turns: how many messages it wrote; peak: the largest context any one of them read (what makes long runs dear).
  // cold, gaps (2.41.0): tokens written to the cache by a message that began more than CACHE_MINUTES after the one before it,
  // and how many such pauses. The cache had expired by then, so the whole context was sent again at full price. end: the context
  // the run finished with, which is what waking it again would start from.
  const sum = { out: 0, inp: 0, cw: 0, cr: 0, turns: seen.size, peak: 0, cold: 0, gaps: 0, end: 0 };
  let i = 0;
  for (const u of seen.values()) {
    sum.end = (count(u.input_tokens) ?? 0) + (count(u.cache_creation_input_tokens) ?? 0) + (count(u.cache_read_input_tokens) ?? 0);
    sum.peak = Math.max(sum.peak, sum.end);
    if (i > 0 && at[i] - at[i - 1] > CACHE_MINUTES * 60000) {
      sum.gaps++;
      sum.cold += count(u.cache_creation_input_tokens) ?? 0;
    }
    i++;
    sum.out += count(u.output_tokens) ?? 0;
    sum.inp += count(u.input_tokens) ?? 0;
    sum.cw += count(u.cache_creation_input_tokens) ?? 0;
    sum.cr += count(u.cache_read_input_tokens) ?? 0;
  }
  return { model: modelName(model), ...sum };
}

// The program a shell command starts: its first bare word, without the folder. A command that starts with anything else is
// logged by its shape only (`& "…"` is ":call", a quoted program ":string", `$x` ":var", `[Type]::…` ":type", `(…)` or `{…}`
// ":expr"), never by its text: a quoted path can hold a user name, and what follows the first word is never read at all.
export function progName(command) {
  const c = typeof command === "string" ? command.trim() : "";
  const word = (c.match(/^[\w./\\:-]+/) ?? [""])[0].split(/[\\/]/).pop();
  if (word) return word;
  const shape = { "&": ":call", '"': ":string", "'": ":string", $: ":var", "[": ":type", "(": ":expr", "{": ":expr" };
  return shape[c[0]] ?? "";
}

// Keep only harmless fields. Anything not on this list is dropped.
export function sanitize(e) {
  const out = { t: e.t ?? new Date().toISOString() };
  for (const k of ["ev", "tool", "skill", "agent", "prog", "src", "id", "sid", "stop", "item", "ask", "eff", "ran", "tok", "model", "miss", "ok", "bad", "lines", "kept", "rw", "res", "mt", "mk", "aid", "out", "inp", "cw", "cr", "turns", "peak", "cold", "gaps", "end"]) {
    if (e[k] !== undefined && e[k] !== null) out[k] = String(e[k]).replace(/[^\w:.\-/ ]/g, "").slice(0, 60);
  }
  return out;
}

export function record(root, event) {
  try {
    const p = logPath(root);
    mkdirSync(logDir(), { recursive: true });
    if (existsSync(p) && statSync(p).size > MAX_BYTES) renameSync(p, p + ".old");
    appendFileSync(p, JSON.stringify(sanitize(event)) + "\n");
  } catch {
    /* recording must never break a session */
  }
}

export function readLog(root) {
  try {
    return readFileSync(logPath(root), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}
