// Script-first gate before any review agent. The feature workflow used to launch the reviewer, challenger and others at once, so an
// agent spent tokens finding what a script finds for free (a weakened test, a leftover debugger, a copied block, an open API route).
// This runs the checks the changed files call for, with no model, and says whether to launch agents at all:
//   node prereview.mjs --project <worktree> --base <main ref> [--test "<test command>"] [--json]
//   With --test it also makes small deliberate mistakes in the changed lines (mutate.mjs) and lists the ones no test noticed: that is the
//   challenger's starting list ("tests that could not fail"), so it checks those instead of searching. Never blocks; needs a git worktree.
//   exit 0 nothing blocks (prints which agents to launch), 1 something blocks (fix first, launch no agent), 2 bad usage
// A check that could not be measured (exit 2, for example no browser checkpoint yet) is listed, never silently passed.
// A check script that crashed ("could not run", with its error) is told apart from one that found a problem: Node exits with 1
// on a crash, the same code a check uses for "blocking", and it must not be read as one.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mutate } from "./mutate.mjs";
import { RISKY } from "./model-route.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const UI = /\.(tsx|jsx|vue|svelte|html|css|scss|astro)$/i;
const CODE = /\.(m?[jt]sx?|py|php|rb|go|java|cs|rs|vue|svelte)$/i;
const TEST = /(^|\/)(e2e|tests?|__tests__|spec)\/|\.(test|spec)\.[a-z]+$/i;
const MIGRATION = /(^|\/)(migrations?|migrate)\/|\.sql$/i;

// Each check: name, script, how to call it, and when the changed files call for it.
const CHECKS = [
  { name: "tests-guard", script: "test-guard.mjs", args: (p, b) => ["--project", p, "--base", b], when: () => true, settles: "no test deleted or weakened" },
  { name: "lean", script: "lean-check.mjs", args: (p, b) => ["--project", p, "--base", b], when: () => true, settles: "no debugger, focused test, conflict marker or unused package" },
  { name: "secrets", script: "secret-scan.mjs", args: (p, b) => ["--range", `${b}..HEAD`], when: () => true, settles: "no key or password committed" },
  { name: "dup", script: "dup-check.mjs", args: (p, b) => ["--project", p, "--base", b], when: (f) => f.some((x) => CODE.test(x) && !TEST.test(x)), settles: "no copied block of code" },
  { name: "api", script: "api-check.mjs", args: (p, b) => ["--project", p, "--base", b], when: (f) => f.some((x) => CODE.test(x) && !TEST.test(x) && !UI.test(x)), settles: "no open or unvalidated route" },
  { name: "migrations", script: "migration-check.mjs", args: (p, b) => ["--project", p, "--base", b], when: (f) => f.some((x) => MIGRATION.test(x)), settles: "no migration that locks or loses data" },
  { name: "access", script: "access-check.mjs", args: (p) => ["--project", p], when: (f) => f.some((x) => MIGRATION.test(x) || /polic|rls|rules/i.test(x)), settles: "no data rule left open" },
  { name: "ui", script: "ui-check.mjs", args: (p) => ["--project", p], when: (f) => f.some((x) => UI.test(x)), settles: "the measured part of the UI checklist" },
  { name: "a11y", script: "a11y-check.mjs", args: (p) => ["--project", p], when: (f) => f.some((x) => UI.test(x)), settles: "the measured accessibility part" },
  { name: "icons", script: "icon-check.mjs", args: (p) => ["--project", p], when: (f) => f.some((x) => UI.test(x)), settles: "icon sets and credits" },
];

export const plan = (files) => CHECKS.filter((c) => c.when(files));

// Reviewer and challenger always (the feature workflow's rule); the others only when the changed files call for them.
export function agentsFor(files) {
  const out = ["reviewer", "challenger"];
  if (files.some((f) => UI.test(f))) out.push("ui-reviewer");
  if (files.some((f) => RISKY.test(f))) out.push("security-reviewer");
  return out;
}

function changedFiles(project, base) {
  const r = spawnSync("git", ["-C", project, "diff", "--name-only", `${base}...HEAD`], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\n").map((s) => s.trim()).filter(Boolean) : null;
}

// The error a crashed script left, or null when the script ran and gave a result: it could not start, was killed, or ended on an
// uncaught error (a stack trace on stderr).
export function crashOf(r) {
  const err = String(r.stderr ?? "");
  if (r.error) return String(r.error.message ?? r.error);
  if (r.status === null) return `it was stopped (${r.signal ?? "no exit code"})`;
  if (!/^\s+at .+:\d+:\d+\)?\s*$/m.test(err) && !/node:internal/.test(err)) return null;
  return (/^\s*([A-Za-z]*Error\b.*)$/m.exec(err)?.[1] ?? err.split("\n").find((l) => l.trim()) ?? "it stopped with an error").trim().slice(0, 200);
}

export function prereview(project, base, { test = null, max = 20, dir = HERE } = {}) {
  const files = changedFiles(project, base);
  if (!files) return null;
  const results = plan(files).map((c) => {
    const r = spawnSync(process.execPath, [join(dir, c.script), ...c.args(project, base)], { cwd: project, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const crash = crashOf(r);
    const status = crash ? "could not run" : r.status === 0 ? "ok" : r.status === 1 ? "blocking" : "not measured";
    const lines = crash ? [`could not run: ${crash}`] : `${r.stdout}${r.stderr}`.split("\n").map((s) => s.trim()).filter(Boolean);
    return { name: c.name, status, settles: c.settles, detail: status === "ok" ? [] : lines.slice(0, 12) };
  });
  const hasCode = files.some((f) => CODE.test(f) && !TEST.test(f));
  const mutation = test && hasCode ? mutate({ project, test, base, max }) : undefined;
  return {
    files: files.length,
    results,
    blocking: results.filter((r) => r.status === "blocking").map((r) => r.name),
    unmeasured: results.filter((r) => r.status === "not measured" || r.status === "could not run").map((r) => r.name),
    launch: agentsFor(files),
    ...(mutation ? { mutation } : {}),
  };
}

function main() {
  const a = process.argv.slice(2);
  const val = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : null);
  const project = val("--project") && resolve(val("--project"));
  const base = val("--base");
  const r = project && base ? prereview(project, base, { test: val("--test") }) : null;
  if (!r) {
    console.error("usage: node prereview.mjs --project <worktree> --base <main ref> [--test \"<test command>\"] [--json]");
    process.exitCode = 2;
    return;
  }
  if (a.includes("--json")) console.log(JSON.stringify(r, null, 2));
  else {
    console.log(`Script checks on ${r.files} changed file(s), no tokens spent:`);
    for (const c of r.results) console.log(`  ${c.status === "ok" ? "ok         " : c.status === "blocking" ? "BLOCKING   " : c.status === "could not run" ? "could not run" : "not measured"} ${c.name}${c.status === "ok" ? ` (${c.settles})` : ""}`);
    for (const c of r.results.filter((x) => x.status !== "ok")) for (const l of c.detail) console.log(`    ${c.name}: ${l}`);
    if (r.blocking.length) console.log(`STOP: ${r.blocking.join(", ")} blocks. Send these to the builder first and launch no reviewer until they pass; an agent would only find them again at full price.`);
    else {
      console.log(`Launch: ${r.launch.join(", ")}`);
      const ok = r.results.filter((c) => c.status === "ok").map((c) => c.settles);
      console.log(`Settled by scripts (tell each agent not to re-check): ${ok.join("; ") || "nothing"}.`);
      if (r.mutation?.error) console.log(`Mutation test did not run: ${r.mutation.error}`);
      else if (r.mutation) {
        console.log(`Mutation test: tried ${r.mutation.tried}, tests caught ${r.mutation.killed}, missed ${r.mutation.survived.length}.`);
        for (const m of r.mutation.survived) console.log(`MISSED ${m.file}:${m.line} (${m.change})  was: ${m.was}`);
        if (r.mutation.survived.length) console.log("Give the MISSED lines to the challenger as its starting list: each is behaviour no test checks.");
      }
      if (r.unmeasured.length) console.log(`Not measured (the agent must cover these): ${r.unmeasured.join(", ")}.`);
    }
  }
  process.exitCode = r.blocking.length ? 1 : 0;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
