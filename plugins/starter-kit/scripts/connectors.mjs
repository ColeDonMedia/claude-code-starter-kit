// Which of your own connectors (MCP servers) load in this project, and switching off the ones a milestone does not need, so
// their tool lists stop filling every chat here. Measured: two unused connectors switched off saved about 37,000 characters
// per chat. Your other projects are untouched.
//   node connectors.mjs                                   list your connectors and whether each loads here
//   node connectors.mjs --milestone "<name>"              what the milestone's "Connectors:" line in ROADMAP.md would change
//   node connectors.mjs --milestone "<name>" --apply      do it, and give each "(agent)" connector to one agent of its own
//   node connectors.mjs --off <name> | --on <name>        switch one off or back on here
// It changes only this project's "disabledMcpServers" in ~/.claude.json, the list Claude Code itself keeps, after copying the
// file to ~/.claude.json.kit-backup. A change takes effect in the next chat. Never run from a hook: the owner or a workflow
// step runs it, at a milestone boundary.
// Not switched from here: connectors added in your Claude account (claude.ai) and the app's own plugins; only the app does that.
// Exit 0: done or nothing to do; 1: could not (it says why); 2: wrong arguments.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findSection } from "./section.mjs";

export const configFile = (home = homedir()) => join(process.env.CLAUDE_CONFIG_DIR || home, ".claude.json");

// Claude Code keys a project by its full path with forward slashes. If an entry already exists under another spelling (Windows
// paths ignore case), that entry is the one to change, never a second one beside it.
export function projectKey(project, cfg) {
  const want = resolve(project).replace(/\\/g, "/");
  const keys = Object.keys(cfg?.projects ?? {});
  if (keys.includes(want)) return want;
  if (process.platform === "win32") return keys.find((k) => k.toLowerCase() === want.toLowerCase()) ?? want;
  return want;
}

const typeOf = (s) => s?.type || (s?.command ? "stdio" : "http");

export function listConnectors(project, cfg) {
  const entry = cfg?.projects?.[projectKey(project, cfg)] ?? {};
  const off = new Set(entry.disabledMcpServers ?? []);
  const row = (scope) => ([name, s]) => ({ name, type: typeOf(s), scope, on: !off.has(name) });
  let shared = [];
  try {
    shared = Object.keys(JSON.parse(readFileSync(join(project, ".mcp.json"), "utf8")).mcpServers ?? {});
  } catch {
    /* none */
  }
  return { user: Object.entries(cfg?.mcpServers ?? {}).map(row("user")), local: Object.entries(entry.mcpServers ?? {}).map(row("local")), shared, off: [...off] };
}

// "Connectors: imagegen (agent), modeler" under a milestone's heading. "none" means it needs none. No line: not planned yet.
export function readNeeds(roadmap, milestone) {
  const { section } = findSection(roadmap, milestone);
  if (!section) return { found: false, chat: [], agent: [] };
  const lines = roadmap.split(/\r?\n/).slice(section.start, section.end);
  const line = lines.find((l) => /^\s*[-*]?\s*Connectors:/i.test(l));
  if (!line) return { found: false, chat: [], agent: [] };
  const value = line.replace(/^\s*[-*]?\s*Connectors:/i, "").trim();
  const items = /^(none|-|)$/i.test(value) ? [] : value.split(",").map((x) => x.trim()).filter(Boolean);
  const agent = items.filter((x) => /\(agent\)$/i.test(x)).map((x) => x.replace(/\s*\(agent\)$/i, ""));
  return { found: true, chat: items.filter((x) => !/\(agent\)$/i.test(x)), agent };
}

// Every one of your connectors the milestone does not need in the main chat goes on this project's off list; one it needs comes
// off it. Names on the list that are not yours (switched off by hand in Claude Code) stay as they are. Only user-wide connectors
// are switched: that is what was proven live; one added for this project only (claude mcp add -s local) is left alone.
// A roadmap says "ImageGen", Claude Code stores "imagegen": the exact name wins, otherwise the same name in other capitals.
const realName = (names, n) => names.find((x) => x === n) ?? names.find((x) => x.toLowerCase() === String(n).toLowerCase());
export function planSwitch(project, cfg, needs) {
  const l = listConnectors(project, cfg);
  const mine = l.user.map((c) => c.name);
  const unknown = [...needs.chat, ...needs.agent].filter((n) => !realName(mine, n));
  const wanted = needs.chat.map((n) => realName(mine, n)).filter(Boolean);
  const after = [...new Set([...l.off.filter((n) => !mine.includes(n)), ...mine.filter((n) => !wanted.includes(n))])];
  return { off: after.filter((n) => !l.off.includes(n)), on: l.off.filter((n) => !after.includes(n)), after, unknown };
}

// Re-reads the file at the last moment (Claude Code rewrites it while a chat is open), changes one key, writes it whole, and
// reads it back to confirm.
export function applySwitch(project, list, file = configFile()) {
  let raw;
  let cfg;
  try {
    raw = readFileSync(file, "utf8");
    cfg = JSON.parse(raw);
  } catch {
    return { ok: false, reason: `Could not read ${file}. Nothing was changed.` };
  }
  const key = projectKey(project, cfg);
  if (!cfg.projects?.[key]) return { ok: false, reason: "Claude Code has no record of this folder yet: open Claude Code in this folder once, then run this again. Nothing was changed." };
  const keys = Object.keys(cfg.projects).length;
  writeFileSync(`${file}.kit-backup`, raw);
  cfg.projects[key].disabledMcpServers = list;
  const tmp = `${file}.kit-tmp`;
  writeFileSync(tmp, JSON.stringify(cfg, null, 2));
  renameSync(tmp, file);
  const back = JSON.parse(readFileSync(file, "utf8"));
  const same = JSON.stringify(back.projects?.[key]?.disabledMcpServers) === JSON.stringify(list) && Object.keys(back.projects).length === keys;
  return same ? { ok: true, key, backup: `${file}.kit-backup` } : { ok: false, reason: `The file did not read back as written; the copy from before is ${file}.kit-backup.` };
}

// A project agent that has one connector of its own, so only that agent loads its tools. Only a web (http) connector with no
// headers: the file is committed, so a key in it would be published, and a program in it would run for anyone who clones.
export function agentFile(asked, cfg) {
  const name = realName(Object.keys(cfg?.mcpServers ?? {}), asked) ?? asked;
  const s = cfg?.mcpServers?.[name];
  if (!s) return { ok: false, reason: `"${name}" is not one of your connectors (claude mcp list shows them).` };
  if (typeOf(s) === "stdio" || s.command) return { ok: false, reason: `"${name}" runs a program on this computer; a committed agent file would run it for anyone who clones the project. Make the agent in ~/.claude/agents/ by hand instead.` };
  if (s.headers || s.env) return { ok: false, reason: `"${name}" sends headers (usually a key); a committed agent file would publish them. Leave it on in the chat instead.` };
  if (!/^https?:\/\/[^\s#]+$/.test(s.url ?? "")) return { ok: false, reason: `"${name}" has no plain web address.` };
  const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-connector`;
  const text = [
    "---",
    `name: ${id}`,
    `description: Has the ${name} connector, which the main chat here does not load. Give it one task that needs ${name}; it returns the result. Written by the starter kit's connectors.mjs.`,
    "mcpServers:",
    `  - ${name}:`,
    `      type: ${typeOf(s)}`,
    `      url: ${s.url}`,
    "---",
    "",
    `You do one task with the ${name} connector and report back in a few lines: what you did, what it returned (file paths or`,
    "links, never large dumps), and anything that cost money or credits. Ask before any step that spends money, publishes,",
    "or deletes, unless the task you were given says so in plain words.",
    "",
  ].join("\n");
  return { ok: true, id, text };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  const known = new Set(["--project", "--milestone", "--apply", "--on", "--off"]);
  const bad = a.find((x, i) => x.startsWith("--") && !known.has(x)) ?? (a.length && !a[0].startsWith("--") ? a[0] : null);
  if (bad) {
    console.log(`Unknown argument: ${bad}. Use --milestone "<name>" [--apply], --on <name>, --off <name>, --project <dir>.`);
    process.exit(2);
  }
  const arg = (n) => (a.includes(n) ? a[a.indexOf(n) + 1] : undefined);
  const project = resolve(arg("--project") ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd());
  const file = configFile();
  let cfg = {};
  try {
    cfg = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    console.log(`Could not read ${file}.`);
    process.exit(1);
  }
  const NEXT = "It takes effect in a new chat in this folder (a chat already open keeps what it loaded).";
  const write = (list, what) => {
    const r = applySwitch(project, list, file);
    if (!r.ok) {
      console.log(r.reason);
      process.exit(1);
    }
    console.log(`${what}\n${NEXT} The file as it was before: ${r.backup}`);
  };

  const one = arg("--on") ?? arg("--off");
  if (one !== undefined) {
    const off = listConnectors(project, cfg).off;
    const list = a.includes("--on") ? off.filter((n) => n !== one) : [...new Set([...off, one])];
    write(list, a.includes("--on") ? `Switched on here: ${one}.` : `Switched off here: ${one}.`);
    process.exit(0);
  }

  const milestone = arg("--milestone");
  if (milestone === undefined) {
    const l = listConnectors(project, cfg);
    const row = (c) => `  ${c.name} (${c.type}${c.scope === "local" ? ", this project only" : ""}): ${c.on ? "on here" : "off here"}`;
    console.log(
      [
        l.user.length || l.local.length ? "Your connectors:" : "You have no connectors of your own (claude mcp list).",
        ...[...l.user, ...l.local].map(row),
        l.shared.length ? `Shared with the project in .mcp.json, left alone: ${l.shared.join(", ")}.` : "",
        "Connectors added in your Claude account (claude.ai) and the app's own plugins are not switched from here. They often",
        "cost the most: switch off the ones you don't use in the app's settings (Connectors, Plugins).",
      ]
        .filter(Boolean)
        .join("\n"),
    );
    process.exit(0);
  }

  let roadmap;
  try {
    roadmap = readFileSync(join(project, "ROADMAP.md"), "utf8");
  } catch {
    console.log("No ROADMAP.md here.");
    process.exit(1);
  }
  const needs = readNeeds(roadmap, milestone);
  if (!needs.found) {
    console.log(`The milestone "${milestone}" has no "Connectors:" line in ROADMAP.md (or no heading matches), so nothing was changed. Add one, e.g. "Connectors: none".`);
    process.exit(1);
  }
  const p = planSwitch(project, cfg, needs);
  const lines = [];
  if (p.unknown.length) lines.push(`Not your connectors, so not switched (an account connector, or a typo?): ${p.unknown.join(", ")}.`);
  if (!a.includes("--apply")) {
    lines.push(p.off.length ? `Would switch off here: ${p.off.join(", ")}.` : "", p.on.length ? `Would switch back on: ${p.on.join(", ")}.` : "");
    if (!p.off.length && !p.on.length) lines.push("Nothing to change.");
    if (needs.agent.length) lines.push(`Would give an agent of its own: ${needs.agent.join(", ")}.`);
    console.log(lines.filter(Boolean).join("\n") + (p.off.length || p.on.length ? "\nAdd --apply to do it." : ""));
    process.exit(0);
  }
  if (lines.length) console.log(lines.splice(0).join("\n"));
  // The settings first: if that write fails, no agent file is left behind.
  if (p.off.length || p.on.length) write(p.after, [p.off.length ? `Switched off here: ${p.off.join(", ")}.` : "", p.on.length ? `Switched back on: ${p.on.join(", ")}.` : ""].filter(Boolean).join(" "));
  else console.log("Connectors: nothing to change.");
  for (const n of needs.agent) {
    const f = agentFile(n, cfg);
    if (!f.ok) {
      lines.push(`No agent made for ${n}: ${f.reason}`);
      continue;
    }
    const path = join(project, ".claude", "agents", `${f.id}.md`);
    if (existsSync(path)) {
      lines.push(`The agent ${f.id} already exists; left as it is.`);
      continue;
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, f.text);
    lines.push(`Made the agent ${f.id} (.claude/agents/${f.id}.md): hand it the ${n} work; the main chat does not load ${n}.`);
  }
  if (lines.length) console.log(lines.join("\n"));
}
