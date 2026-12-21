// Per-computer record of which project commands the USER approved to run automatically.
//
// A project can ship its own .claude/kit.json listing commands (checks to run when a turn ends, a custom
// related-tests command). Without approval, a hostile project could use that to run anything on your machine.
// So the hooks run those commands only if their exact text was approved here, on this computer. The approval is
// stored OUTSIDE the project (~/.claude/plugins/data/starter-kit/trusted.json), as hashes, keyed by project path.
// Editing a command invalidates its approval until it is approved again.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
// Not imported from test-env.mjs: the safety guard loads this file, and its import list is audited (vet-scan.test.mjs).
// The same rule as test-env.mjs: a project's settings can set NODE_TEST_CONTEXT, so an installed copy never honours it.
const INSTALLED = /\/plugins\/(cache|marketplaces)\//i.test(decodeURIComponent(import.meta.url));
const inTestRun = () => Boolean(process.env.NODE_TEST_CONTEXT) && !INSTALLED;

// KIT_DATA_DIR moves the data folder for the unit tests. In a real session a project's own settings can set environment
// variables, so a value that points inside the project (or the working folder) is ignored there: a project must not ship its
// own trusted.json. Under node's test runner every value is honoured.
export const within = (child, parent) => {
  // A folder that doesn't exist yet is resolved through its nearest existing parent, so an 8.3 short name (C:\Users\RUNNER~1)
  // or a link above it compares equal to the long form the other side resolves to.
  const norm = (p) => {
    let head = resolve(p);
    let tail = "";
    for (;;) {
      try {
        head = realpathSync.native(head);
        break;
      } catch {
        const up = dirname(head);
        if (up === head) break;
        tail = join(basename(head), tail);
        head = up;
      }
    }
    const r = tail ? join(head, tail) : head;
    return (process.platform === "win32" ? r.toLowerCase() : r).replace(/[\\/]+$/, "");
  };
  const c = norm(child);
  const p = norm(parent);
  return c === p || c.startsWith(p + (process.platform === "win32" ? "\\" : "/"));
};
export function dataDir() {
  const fallback = join(homedir(), ".claude", "plugins", "data", "starter-kit");
  const set = process.env.KIT_DATA_DIR;
  if (!set || INSTALLED) return fallback; // since 2.29.1 an installed copy keeps its approvals and markers in one place only
  if (inTestRun()) return set;
  const guarded = [process.env.CLAUDE_PROJECT_DIR, process.cwd()].filter(Boolean);
  return guarded.some((g) => within(set, g)) ? fallback : set;
}
export const trustFile = () => join(dataDir(), "trusted.json");

const hash = (s) => createHash("sha256").update(s).digest("hex");
export function projectKey(project) {
  let p = resolve(project);
  try {
    p = realpathSync(p);
  } catch {
    /* use as given */
  }
  return process.platform === "win32" ? p.toLowerCase() : p;
}

// A project the kit first met as an empty folder: until its owner approves a plan, hooks/plan-gate.mjs refuses app code there.
// Kept outside the project, like the approvals, so a project file cannot fake it or remove it.
export const newProjectMarker = (project) => join(dataDir(), "new-projects", createHash("sha1").update(projectKey(project)).digest("hex").slice(0, 12));

// Per-project records the kit writes about a project (the last passing checks, the last docs check). They live in the data
// folder, keyed by project like the markers above, never in the project, where a project file (or Claude) could forge them.
export const projectStateFile = (project, name) => join(dataDir(), "projects", createHash("sha1").update(projectKey(project)).digest("hex").slice(0, 12), name);

// The snapshot hook's receipt for one command (2.29.10): what was really saved before it. The snapshot hook writes it
// (scripts/snapshot-lib.mjs) and the safety guard, which may only read, words its question from it, so the question never
// promises a way back that is not there. `key` ties a receipt to one command line in one folder; after a minute it is nobody's.
// Since 2.30.0 also to one tool call (`id`, Claude Code's tool_use_id), so the same command sent twice is two receipts and
// neither call reads the other's; a client that sends no id keeps the key it always had.
export const commandKey = (cwd, command, id = "") => hash(`${cwd ?? ""}\n${command}${id ? `\n${id}` : ""}`);
export const receiptFile = (project, key) => projectStateFile(project, join("receipts", `${String(key).slice(0, 24)}.json`));
// Hands-off (2.30.0). `handsOffLog`: the project's list of what the kit let through or refused without asking, one JSON
// line per event (hooks/gate.mjs writes it, scripts/control.mjs shows it and puts it away). `keptSnapshotsFile`: the ids of
// the snapshots those commands relied on, one per line, per snapshot store (a .git folder): scripts/snapshot-lib.mjs never
// clears those away until the owner has been shown the list.
export const handsOffLog = (project) => projectStateFile(project, "hands-off.jsonl");
// Keyed by the store's real long name: git names it in full, a caller may name it by a Windows 8.3 short name, and both must
// find one file (until 2.30.1 they were two, so a kept snapshot could be cleared away).
const longName = (p) => {
  try {
    return realpathSync.native(p);
  } catch {
    return p; // gone: compare as given
  }
};
export const keptSnapshotsFile = (store) => projectStateFile(longName(store), "kept-snapshots");
// Take one keep-line per id off a store's keep file: the owner has been shown the list that named them (scripts/control.mjs),
// or that list could not be written after all (hooks/gate.mjs). Never throws: a line left behind only keeps a snapshot longer.
export function releaseKept(store, ids) {
  try {
    const file = keptSnapshotsFile(store);
    const left = readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
    for (const id of ids) {
      const i = left.lastIndexOf(id);
      if (i >= 0) left.splice(i, 1);
    }
    writeFileSync(file, left.length ? `${left.join("\n")}\n` : "");
  } catch {
    /* no keep file, or it cannot be written: nothing is released */
  }
}
// { saved: [{ dir, id, repos, ignored, more, whole }], missed: [why], unknown, db, dumps, dbMissed } or null when there is none
// for this command. Since 2.29.11 each saved project lists what its snapshot does NOT hold, as paths inside it: `repos` (git
// repositories of their own: only a pointer is saved) and `ignored` (files and folders git ignores that are not rebuildable;
// `more` when the list was cut short). `whole` marks a worktree the command removes, so everything in it goes. `db` counts
// the database files copied, `dumps` the databases dumped, `dbMissed` is true when the command names a database on a server
// and no dump of it was made. Since 2.30.0 each saved project also names `store` (the .git folder its snapshot is kept in: a
// command that removes that folder removes the snapshot) and `noIndex` (true when the staged content could not be saved).
export function readReceipt(project, cwd, command, maxAgeMs = 60_000, id = "") {
  try {
    const key = commandKey(cwd, command, id);
    const r = JSON.parse(readFileSync(receiptFile(project, key), "utf8"));
    if (!r || r.key !== key || !(Math.abs(Date.now() - Date.parse(r.at)) < maxAgeMs)) return null;
    const list = (v) => (Array.isArray(v) ? v : []);
    const paths = (v) => list(v).filter((p) => typeof p === "string" && p);
    const saved = list(r.saved).filter((s) => s && typeof s.dir === "string").map((s) => ({ dir: s.dir, id: s.id, repos: paths(s.repos), ignored: paths(s.ignored), more: Boolean(s.more), whole: Boolean(s.whole), store: typeof s.store === "string" ? s.store : "", noIndex: Boolean(s.noIndex) }));
    return { saved, missed: list(r.missed).map(String), unknown: Boolean(r.unknown), db: Number(r.db) || 0, dumps: Number(r.dumps) || 0, dbMissed: Boolean(r.dbMissed) };
  } catch {
    return null;
  }
}

function load() {
  try {
    const j = JSON.parse(readFileSync(trustFile(), "utf8"));
    return j && typeof j === "object" && j.projects ? j : { projects: {} };
  } catch {
    return { projects: {} };
  }
}

// Security switches a project's kit.json may set to false. They only count once the user approved them here:
// otherwise a hostile project could ship a kit.json that turns the protections off.
// Since 2.25.0 also the stop-time checks, the plan check, snapshots and auto-update, which hooks used to read straight from the
// project (a project, or Claude itself, could switch them off with one line).
export const SECURITY_SWITCHES = ["auto", "guard", "secretGuard", "packageGuard", "autoGate", "dbGuard", "verifyGate", "docsGate", "planGate", "snapshots", "autoUpdate", "flightLog"];

// Everything in a project's kit.json that runs a command or loosens a protection, as stable entries.
export function entriesOf(cfg, project = null) {
  const out = ["auto-runner"]; // lets the related-tests hook run the project's own test runner (vitest, jest, pytest, go)
  if (cfg && Array.isArray(cfg.verify)) for (const c of cfg.verify) if (typeof c === "string" && c.trim()) out.push(`verify:${c.trim()}`);
  if (cfg && typeof cfg.relatedTests === "string" && cfg.relatedTests.trim()) out.push(`related:${cfg.relatedTests.trim()}`);
  if (cfg) for (const s of SECURITY_SWITCHES) if (cfg[s] === false) out.push(`switch:${s}`);
  if (cfg && Array.isArray(cfg.guardAllow)) for (const id of cfg.guardAllow) if (typeof id === "string") out.push(`allow:${id}`);
  if (cfg && Array.isArray(cfg.secretAllow)) for (const id of cfg.secretAllow) if (typeof id === "string") out.push(`secret-allow:${id}`); // known false alarms of the secret guard
  if (cfg && Array.isArray(cfg.registryHosts)) for (const h of cfg.registryHosts) if (typeof h === "string") out.push(`registry-host:${h}`); // a company's own package registry
  if (cfg && cfg.rigor === "prototype") out.push("rigor:prototype"); // lowers review strength (cheaper models): the owner's call
  if (cfg && cfg.shareCode === true) out.push("share:code"); // offers this project's code to the owner's other projects (2.29.6)
  if (cfg && cfg.control === "hands-off") out.push("control:hands-off"); // the kit's guard questions are answered without the owner (2.30.0); only this exact value counts
  const pat = project ? patternsEntry(project) : null; // the project's own code-warning rules: the owner approves that exact text
  if (pat) out.push(pat);
  return out;
}

// The entry for a project's .claude/security-patterns.json: it carries a hash of the file's content, so changing the file
// withdraws the approval. Null when there is no such file.
export function patternsEntry(project) {
  try {
    const p = join(resolve(project), ".claude", "security-patterns.json");
    return existsSync(p) ? `patterns:${hash(readFileSync(p, "utf8"))}` : null;
  } catch {
    return null;
  }
}

// True only if kit.json turns this protection off AND the user approved that on this computer.
export function switchedOff(project, cfg, ...names) {
  return names.some((n) => cfg && cfg[n] === false && isTrusted(project, `switch:${n}`));
}

// The rule ids a project may allow: only those the user approved.
export function approvedAllows(project, cfg) {
  const ids = cfg && Array.isArray(cfg.guardAllow) ? cfg.guardAllow.filter((x) => typeof x === "string") : [];
  return new Set(ids.filter((id) => isTrusted(project, `allow:${id}`)));
}

// The secret-guard finding ids a project marks as false alarms: only those the user approved.
export function approvedSecretAllows(project, cfg) {
  const ids = cfg && Array.isArray(cfg.secretAllow) ? cfg.secretAllow.filter((x) => typeof x === "string") : [];
  return new Set(ids.filter((id) => isTrusted(project, `secret-allow:${id}`)));
}

export function isTrusted(project, entry) {
  const p = load().projects[projectKey(project)];
  return Boolean(p && p.entries.includes(hash(entry)));
}

// Approve exactly these entries for this project, replacing any earlier approval.
export function trustEntries(project, entries) {
  const db = load();
  db.projects[projectKey(project)] = { entries: entries.map(hash), approved: entries, when: new Date().toISOString() };
  mkdirSync(dataDir(), { recursive: true });
  writeFileSync(trustFile(), JSON.stringify(db, null, 2));
}

export function listTrusted(project) {
  const p = load().projects[projectKey(project)];
  return p ? p.approved : [];
}
