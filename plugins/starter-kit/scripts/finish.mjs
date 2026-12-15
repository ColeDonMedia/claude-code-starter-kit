// The script-run tail of a merged feature. After the merge and the ROADMAP tick, the conductor used to run about eight commands one
// turn at a time (every turn re-reads the whole conversation), and read each output. This runs them in one go and prints only what
// needs a decision. The agent still writes the records themselves (DECISIONS, PROJECT, the summary): that is judgment.
//   node finish.mjs --project <main checkout> [--feature <F-id or name>] [--before <commit before the merge>] [--json]
//   exit 0 all clear, 1 something needs attention (listed), 2 bad usage. A due checkpoint is reported, not an error.
// Writes only what the feature workflow already says to write: cleans finished worktrees, and refreshes SCHEMA.md or the package
// guides when migrations or package.json changed since --before.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATION = /(^|\/)(migrations?|migrate)\/|\.sql$/i;

// name, script, args, what a non-zero exit means: "attention" (needs a decision), "due" (information), or "info" (never fails the run)
export function plan(files, feature) {
  const steps = [
    { name: "cleanup", script: "cleanup.mjs", args: [], bad: "info" },
    { name: "roadmap", script: "roadmap-check.mjs", args: [], bad: "attention" },
  ];
  if (feature) steps.push({ name: "gaps", script: "milestone-gaps.mjs", args: ["--feature", feature], bad: "attention" });
  steps.push({ name: "notes", script: "notes-graph.mjs", args: [], bad: "attention" });
  if (files.some((f) => MIGRATION.test(f))) steps.push({ name: "schema", script: "schema-map.mjs", args: ["--write"], bad: "info" });
  if (files.some((f) => /(^|\/)package\.json$/.test(f))) steps.push({ name: "guides", script: "package-guides.mjs", args: ["--write"], bad: "info" });
  steps.push({ name: "checkpoint", script: "checkpoint.mjs", args: [], bad: "due" });
  steps.push({ name: "status", script: "status.mjs", args: ["--line"], bad: "info" });
  return steps;
}

function changedSince(project, before) {
  if (!before) return [];
  const r = spawnSync("git", ["-C", project, "diff", "--name-only", `${before}..HEAD`], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\n").map((s) => s.trim()).filter(Boolean) : [];
}

export function finish(project, { feature = null, before = null } = {}) {
  const results = plan(changedSince(project, before), feature).map((s) => {
    const r = spawnSync(process.execPath, [join(HERE, s.script), "--project", project, ...s.args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const lines = `${r.stdout}${r.stderr}`.split("\n").map((l) => l.trim()).filter(Boolean);
    return { name: s.name, code: r.status, bad: s.bad, lines };
  });
  return {
    results,
    attention: results.filter((r) => r.code !== 0 && r.bad === "attention").map((r) => r.name),
    checkpointDue: results.some((r) => r.name === "checkpoint" && r.code === 1),
    progress: (results.find((r) => r.name === "status")?.lines ?? []).find((l) => l.startsWith("PROGRESS")) ?? null,
  };
}

function main() {
  const a = process.argv.slice(2);
  const val = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : null);
  if (!val("--project")) {
    console.error("usage: node finish.mjs --project <main checkout> [--feature <id or name>] [--before <commit>] [--json]");
    process.exitCode = 2;
    return;
  }
  const r = finish(resolve(val("--project")), { feature: val("--feature"), before: val("--before") });
  if (a.includes("--json")) console.log(JSON.stringify(r, null, 2));
  else {
    for (const c of r.results.filter((x) => x.name === "cleanup" || x.code !== 0)) {
      if (c.name === "status" || c.name === "checkpoint") continue;
      for (const l of c.lines.slice(0, 12)) console.log(`${c.name}: ${l}`);
    }
    if (r.attention.length) console.log(`ATTENTION: ${r.attention.join(", ")}. Fix these (the roadmap's own wording above) before reporting the feature done.`);
    else console.log("All clear: every script check passed.");
    if (r.checkpointDue) console.log("CHECKPOINT DUE: stop building and run the checkpoint steps in the feature procedure.");
    if (r.progress) console.log(r.progress);
  }
  process.exitCode = r.attention.length ? 1 : 0;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
