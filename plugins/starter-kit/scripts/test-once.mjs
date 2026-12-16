// Runs a test command once per commit. The reviewer, the challenger and the other review agents each ran the full suite on the
// same commit (measured: the challenger alone ran tests 256 times in 38 features, 17 of them over five minutes). This runs the
// command and remembers the result for that exact commit; asked again at the same commit with no unsaved changes, it prints
// that run's real result and exit code instead of running again. Anything else (a new commit, another command, unsaved changes,
// a run that itself changed tracked files, --fresh) runs it for real. The memory lives inside .git, so it is never committed.
// Run: node test-once.mjs --project <worktree> [--fresh] -- <test command>
//      exits with the command's own exit code; 2 on bad usage
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runLimited } from "./run-limited.mjs";

export const KEEP = 20; // remembered runs
export const TAIL = 60; // lines of output shown
const LIMIT = 30 * 60_000;

const git = (cwd, ...args) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
};
const tail = (r) => `${r.stdout ?? ""}${r.stderr ?? ""}`.trimEnd().split("\n").slice(-TAIL).join("\n");

export async function once(project, command, { fresh = false, run = (cmd, cwd) => runLimited(cmd, { cwd, timeout: LIMIT }), now = () => new Date() } = {}) {
  const head = git(project, "rev-parse", "HEAD");
  const common = head && git(project, "rev-parse", "--git-common-dir");
  const clean = () => git(project, "status", "--porcelain") === "";
  const file = common ? join(resolve(project, common), "kit-test-once.json") : null;
  const key = head ? createHash("sha1").update(`${head}\0${command}`).digest("hex") : null;
  let runs = [];
  try {
    runs = JSON.parse(readFileSync(file, "utf8"));
    if (!Array.isArray(runs)) runs = [];
  } catch {
    /* nothing remembered */
  }
  const before = Boolean(head) && clean();
  const hit = before && !fresh ? runs.find((r) => r.key === key) : null;
  if (hit) return { reused: true, status: hit.status, text: `ALREADY RUN at this exact commit (${head.slice(0, 7)}, no unsaved changes, ${hit.at}): exit ${hit.status}. This is that run's real output; add --fresh to run it again.\n${hit.tail}\n` };
  const r = await run(command, project);
  const status = r.error ? 1 : (r.status ?? 1);
  const out = r.error ? `could not run: ${r.error.message ?? r.error}` : tail(r);
  if (before && !r.error && clean() && git(project, "rev-parse", "HEAD") === head) {
    runs = [{ key, status, at: now().toISOString().slice(0, 16).replace("T", " "), tail: out }, ...runs.filter((x) => x.key !== key)].slice(0, KEEP);
    try {
      writeFileSync(file, JSON.stringify(runs));
    } catch {
      /* cannot remember: the next call runs again */
    }
  }
  return { reused: false, status, text: `${out}\nexit ${status}${head ? ` at ${head.slice(0, 7)}` : ""}\n` };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dash = args.indexOf("--");
  const opts = dash < 0 ? args : args.slice(0, dash);
  const command = dash < 0 ? "" : args.slice(dash + 1).join(" ");
  const p = opts.indexOf("--project");
  if (!command || p < 0 || !opts[p + 1]) {
    console.error('usage: node test-once.mjs --project <worktree> [--fresh] -- <test command>');
    process.exitCode = 2;
  } else {
    const r = await once(resolve(opts[p + 1]), command, { fresh: opts.includes("--fresh") });
    process.stdout.write(r.text);
    process.exitCode = r.status;
  }
}
