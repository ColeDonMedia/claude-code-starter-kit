// Cheap, fast GitHub checks: stops the project's GitHub Actions checks getting slower and more expensive build after build.
// It reads every file in .github/workflows and reports, in plain words, what wastes time or money: a job with no time limit
// (a stuck one bills for up to 6 hours), checks that start again on every push while the last run is still going, commits on a
// pull request that are checked twice, dependencies downloaded fresh on every run, very wide test matrices and schedules that
// run many times a day. With --runs it also reads the recent run times from GitHub (read-only, through the gh command, no
// tokens spent) and compares them with the project's budget ("CI budget: <n> minutes" in CLAUDE.md, default 10).
// Each finding is one line: "FIX <file>[: <job>]: <what is wrong> — <what to change>" (exit 1) or "NOTE ..." (advice only).
// It reads only; it changes nothing. The workflow files are read line by line, with no YAML library: good enough for normal files.
// Run: node ci-check.mjs --project <dir> [--runs] [--json]
//
// On purpose there is NO advice to skip the checks for docs-only changes (paths-ignore): the kit's launch check needs the
// checks to have run on the pushed commit, and a skipped run would leave that commit unproven.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_BUDGET = 10;
const MATRIX_LIMIT = 6;

// ---- reading a workflow file ------------------------------------------------------------------------------------------

const unq = (s) => String(s ?? "").trim().replace(/^(["'])(.*)\1$/s, "$2");

// A line without its comment. A quote only opens a string at the start of a value, so an apostrophe in a word is left alone.
function stripComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === q) q = null;
      continue;
    }
    if ((c === '"' || c === "'") && (i === 0 || /[\s[{,:]/.test(line[i - 1]))) q = c;
    else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

// Meaningful lines: [{ i: indent, t: trimmed text }]. Blank lines, comments and document markers are dropped.
function prep(text) {
  const out = [];
  for (const raw of String(text).split("\n")) {
    const line = stripComment(raw.replace(/\r$/, "")).replace(/\s+$/, "");
    const t = line.trim();
    if (!t || t === "---" || t === "...") continue;
    out.push({ i: line.length - line.trimStart().length, t });
  }
  return out;
}

// The lines under the key at ls[idx]: deeper ones, plus list items written at the key's own indent.
function block(ls, idx) {
  const k = ls[idx].i;
  const out = [];
  for (let j = idx + 1; j < ls.length; j++) {
    const l = ls[j];
    if (l.i > k || (l.i === k && /^-(\s|$)/.test(l.t))) out.push(l);
    else break;
  }
  return out;
}

const KEY = /^("[^"]*"|'[^']*'|[\w.][\w.-]*)\s*:(?:\s+(.*)|\s*)$/s;
function keyOf(t) {
  const m = t.match(KEY);
  return m ? [unq(m[1]), m[2] ?? ""] : null;
}

// "a, [b, c], {d: e}" -> ["a", "[b, c]", "{d: e}"] (commas inside brackets and quotes do not split).
function splitFlow(s) {
  const out = [];
  let depth = 0;
  let q = null;
  let cur = "";
  for (const c of s) {
    if (q) {
      cur += c;
      if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'") q = c;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}
const flowInner = (v) => v.trim().replace(/^[[{]/, "").replace(/[\]}]\s*$/, "");
const flowPairs = (v) => splitFlow(flowInner(v)).map((e) => e.match(/^("[^"]*"|'[^']*'|[\w.][\w.-]*)\s*:\s*(.*)$/s)).filter(Boolean).map((m) => [unq(m[1]), m[2]]);
const listLength = (v) => (v.trim().startsWith("[") ? splitFlow(flowInner(v)).length : null);

const CANCELS = /cancel-in-progress\s*:\s*(true\b|["']true["']|\$\{\{)/i; // an expression cannot be worked out here, so it is trusted
const cancels = (val, body) => CANCELS.test([val, ...body.map((l) => l.t)].join("\n"));

function addEvent(w, name, text) {
  w.events.add(name);
  if (name === "push" && /(^|[\s{,])(branches|tags)\s*:/.test(text)) w.pushHasFilter = true;
  if (name === "schedule") for (const m of text.matchAll(/cron\s*:\s*("([^"]*)"|'([^']*)'|([^,}\n]+))/g)) w.crons.push((m[2] ?? m[3] ?? m[4]).trim());
}

function parseOn(w, ls, idx, val) {
  const v = val.trim();
  if (v.startsWith("[")) {
    for (const n of splitFlow(flowInner(v))) addEvent(w, unq(n), "");
  } else if (v.startsWith("{")) {
    for (const [k, rest] of flowPairs(v)) addEvent(w, k, rest);
    for (const n of splitFlow(flowInner(v)).filter((e) => !e.includes(":"))) addEvent(w, unq(n), "");
  } else if (v) {
    addEvent(w, unq(v), "");
  } else {
    const b = block(ls, idx);
    if (!b.length) return;
    b.forEach((l, j) => {
      if (l.i !== b[0].i) return;
      const item = l.t.match(/^-\s+(.*)$/);
      if (item) return addEvent(w, unq(item[1]), "");
      const kv = keyOf(l.t);
      if (kv) addEvent(w, kv[0], [kv[1], ...block(b, j).map((x) => x.t)].join("\n"));
    });
  }
}

function parseSteps(sb) {
  if (!sb.length) return [];
  const si = sb[0].i;
  const items = [];
  for (const l of sb) {
    if (l.i === si && /^-(\s|$)/.test(l.t)) {
      const dash = l.t.match(/^-\s*/)[0].length;
      const rest = l.t.slice(dash);
      items.push(rest ? [{ i: si + dash, t: rest }] : []);
    } else if (items.length) items[items.length - 1].push(l);
  }
  return items.map((arr) => {
    const step = { uses: "", withKeys: {} };
    if (!arr.length) return step;
    const ki = arr[0].i;
    arr.forEach((l, k) => {
      if (l.i !== ki) return;
      const kv = keyOf(l.t);
      if (!kv) return;
      if (kv[0] === "uses") step.uses = unq(kv[1]);
      else if (kv[0] === "with") {
        if (kv[1].trim().startsWith("{")) for (const [a, b] of flowPairs(kv[1])) step.withKeys[a] = unq(b);
        else {
          const wb = block(arr, k);
          for (const c of wb) {
            const ck = c.i === wb[0].i ? keyOf(c.t) : null;
            if (ck) step.withKeys[ck[0]] = unq(ck[1]);
          }
        }
      }
    });
    return step;
  });
}

// Number of combinations a matrix makes: the product of each key's list length (include and exclude are ignored).
function countMatrix(val, body) {
  const entries = [];
  const v = val.trim();
  if (v.startsWith("{")) for (const [k, x] of flowPairs(v)) entries.push([k, listLength(x)]);
  else if (!v && body.length) {
    body.forEach((l, n) => {
      if (l.i !== body[0].i) return;
      const kv = keyOf(l.t);
      if (!kv) return;
      if (kv[1].trim()) return entries.push([kv[0], listLength(kv[1])]);
      const sub = block(body, n);
      entries.push([kv[0], sub.filter((x) => x.i === sub[0].i && /^-(\s|$)/.test(x.t)).length || null]);
    });
  }
  let count = 1;
  for (const [k, len] of entries) if (!/^(include|exclude)$/.test(k) && len) count *= len;
  return count;
}

function parseJob(id, arr, j) {
  const job = { id, hasTimeout: false, reusable: false, steps: [], matrixCount: 1, cancelInProgress: false };
  const jb = block(arr, j);
  if (!jb.length) return job;
  jb.forEach((l, k) => {
    if (l.i !== jb[0].i) return;
    const kv = keyOf(l.t);
    if (!kv) return;
    const [key, val] = kv;
    if (key === "timeout-minutes" && val.trim()) job.hasTimeout = true;
    else if (key === "uses" && val.trim()) job.reusable = true;
    else if (key === "steps") job.steps = parseSteps(block(jb, k));
    else if (key === "concurrency") job.cancelInProgress = cancels(val, block(jb, k));
    else if (key === "strategy") {
      const sb = block(jb, k);
      sb.forEach((m, n) => {
        const mk = m.i === sb[0].i ? keyOf(m.t) : null;
        if (mk && mk[0] === "matrix") job.matrixCount = countMatrix(mk[1], block(sb, n));
      });
    }
  });
  return job;
}

// What the workflow says: { events: Set, pushHasFilter, crons: [], hasConcurrency, cancelInProgress, jobs: [{ id, hasTimeout,
// reusable, steps: [{ uses, withKeys }], matrixCount, cancelInProgress }] }.
export function parseWorkflow(text) {
  const ls = prep(text);
  const w = { events: new Set(), pushHasFilter: false, crons: [], hasConcurrency: false, cancelInProgress: false, jobs: [] };
  ls.forEach((l, idx) => {
    if (l.i !== 0) return;
    const kv = keyOf(l.t);
    if (!kv) return;
    const [key, val] = kv;
    if (key === "on" || key === "true") parseOn(w, ls, idx, val);
    else if (key === "concurrency") {
      w.hasConcurrency = true;
      w.cancelInProgress = cancels(val, block(ls, idx));
    } else if (key === "jobs") {
      const b = block(ls, idx);
      b.forEach((jl, j) => {
        const jk = jl.i === b[0].i ? keyOf(jl.t) : null;
        if (jk) w.jobs.push(parseJob(jk[0], b, j));
      });
    }
  });
  return w;
}

// ---- the static checks ------------------------------------------------------------------------------------------------

const finding = (level, workflow, job, what, change) => ({ level, workflow, job: job ?? null, text: `${what} — ${change}`, line: `${level} ${workflow}${job ? `: ${job}` : ""}: ${what} — ${change}` });

// A schedule runs more than once a day when its hour field is anything but one plain number.
const runsOftenerThanDaily = (cron) => {
  const hour = cron.trim().split(/\s+/)[1];
  return hour !== undefined && !/^\d+$/.test(hour);
};

const CACHE_HINT = { node: 'cache: npm" (or yarn, pnpm)', python: 'cache: pip" (or pipenv, poetry)', java: 'cache: maven" (or gradle)' };

// Findings for one workflow file: [{ level: "FIX"|"NOTE", workflow, job, text, line }].
export function checkWorkflow(name, text, { defaultBranch = "main" } = {}) {
  const w = parseWorkflow(text);
  const out = [];
  const runsOnPushOrPr = w.events.has("push") || w.events.has("pull_request");
  if (runsOnPushOrPr && !(w.cancelInProgress || w.jobs.some((j) => j.cancelInProgress))) {
    out.push(finding("FIX", name, null, "no concurrency block that cancels older runs, so every push starts a full run while the last one is still going", 'add "concurrency: { group: checks-${{ github.ref }}, cancel-in-progress: true }" at the top level of the file'));
  }
  if (w.events.has("push") && w.events.has("pull_request") && !w.pushHasFilter) {
    out.push(finding("FIX", name, null, "push runs on every branch and pull_request runs too, so every commit on a pull request is checked twice", `limit push to the default branch ("push: branches: [${defaultBranch}]") and keep pull_request`));
  }
  for (const cron of w.crons) {
    if (runsOftenerThanDaily(cron)) out.push(finding("NOTE", name, null, `the schedule "${cron}" runs more than once a day`, 'run it once a day unless you really need more (for example "0 3 * * *")'));
  }
  for (const job of w.jobs) {
    if (!job.reusable && !job.hasTimeout) {
      out.push(finding("FIX", name, job.id, "no timeout-minutes, so a stuck job keeps running (and billing) for up to 6 hours", 'add "timeout-minutes: 20" (about twice its normal run time) to the job'));
    }
    if (job.matrixCount > MATRIX_LIMIT) {
      out.push(finding("NOTE", name, job.id, `the matrix makes ${job.matrixCount} combinations, and each one is a full billed run`, "cut the combinations you do not need (for example test only the oldest and newest version)"));
    }
    if (!job.steps.some((s) => /^actions\/cache(\/|@|$)/.test(s.uses))) {
      const seen = new Set();
      for (const s of job.steps) {
        const m = s.uses.match(/^actions\/setup-(node|python|java)(@|$)/);
        if (!m || seen.has(m[1]) || unq(s.withKeys.cache)) continue;
        seen.add(m[1]);
        out.push(finding("NOTE", name, job.id, `actions/setup-${m[1]} has no cache: setting, so dependencies are downloaded fresh on every run`, `add "${CACHE_HINT[m[1]]} under with:`));
      }
    }
  }
  return out;
}

// ---- run times --------------------------------------------------------------------------------------------------------

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// The project's budget in minutes: the CLAUDE.md line "CI budget: <n> minutes", else the default.
export function readBudget(project) {
  const f = join(project, "CLAUDE.md");
  const m = existsSync(f) ? readFileSync(f, "utf8").match(/CI budget:\s*(\d+(?:\.\d+)?)\s*minutes?/i) : null;
  return m ? { minutes: Number(m[1]), defaulted: false } : { minutes: DEFAULT_BUDGET, defaulted: true };
}

// The arithmetic over `gh run list` output (newest first). Finished runs only; cancelled and skipped runs are left out because
// they stop early and would make the checks look faster than they are. Pure: no gh, no files.
export function summarizeRuns(runs, budgetMinutes) {
  const done = (runs ?? [])
    .filter((r) => r && r.status === "completed" && r.conclusion !== "cancelled" && r.conclusion !== "skipped")
    .map((r) => ({ at: Date.parse(r.startedAt), minutes: (Date.parse(r.updatedAt) - Date.parse(r.startedAt)) / 60000 }))
    .filter((r) => Number.isFinite(r.minutes) && r.minutes >= 0)
    .sort((a, b) => b.at - a.at)
    .map((r) => r.minutes);
  const last10 = done.slice(0, 10);
  const newest = done.slice(0, 5);
  const previous = done.slice(5, 15);
  const medianLast10 = last10.length ? median(last10) : null;
  const newestMedian = newest.length === 5 ? median(newest) : null;
  const previousMedian = previous.length >= 5 ? median(previous) : null;
  const ratio = newestMedian !== null && previousMedian > 0 ? newestMedian / previousMedian : null;
  return {
    used: done.length,
    budgetMinutes,
    medianLast10,
    latest: done.length ? done[0] : null,
    over: medianLast10 !== null && medianLast10 > budgetMinutes,
    newestMedian,
    previousMedian,
    ratio,
    slower: ratio !== null && ratio >= 1.5,
  };
}

// gh, run in the project folder. Read-only: it only lists runs.
export function ghRunner(args, cwd) {
  return spawnSync("gh", args, { cwd, encoding: "utf8", timeout: 60000, maxBuffer: 1 << 26 });
}

// Why the run times could not be read, in plain words (or null when gh answered).
export function explainGhFailure(r) {
  if (r.error?.code === "ENOENT") return "the gh command is not installed";
  if (r.error) return `gh did not answer (${r.error.message})`;
  if (r.status === 0) return null;
  const err = String(r.stderr ?? "");
  if (/auth login|not logged in|gh_token|authentication|http 401|bad credentials/i.test(err)) return "gh is not signed in to GitHub";
  if (/git remote|not a git repository|known github host|could not resolve to a repository|no github/i.test(err)) return "this project has no GitHub remote";
  return `gh could not list the runs (${err.trim().split("\n")[0] || `exit ${r.status}`})`;
}

const fmt = (n) => Number(n.toFixed(1));

function runFindings(file, s, budget) {
  const out = [];
  if (s.over) out.push(finding("FIX", file, null, `OVER BUDGET: the median of the last ${Math.min(s.used, 10)} runs is ${fmt(s.medianLast10)} minutes, more than the ${budget}-minute budget`, 'speed it up (cache dependencies, drop slow steps or matrix entries) or, if the time is worth it, raise "CI budget" in CLAUDE.md'));
  if (s.slower) out.push(finding("NOTE", file, null, `SLOWER: the newest 5 runs take a median of ${fmt(s.newestMedian)} minutes, ${fmt(s.ratio)} times the ${fmt(s.previousMedian)} minutes of the runs before them`, "look at what changed in the last few commits (a new step, a bigger matrix, a cache that stopped working)"));
  return out;
}

// ---- the whole check --------------------------------------------------------------------------------------------------

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Everything in one object. Options: runs (read run times through gh), runner (stand-in for gh, for tests), defaultBranch.
export function run(project, { runs = false, runner = ghRunner, defaultBranch = "main" } = {}) {
  const dir = join(project, ".github", "workflows");
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/i.test(f)).sort() : [];
  if (!files.length) {
    return { project, files: [], findings: [], fixes: 0, notes: 0, runs: null, summary: "There are no GitHub checks to look at (no workflow files in .github/workflows).", exitCode: 0 };
  }
  const findings = files.flatMap((f) => checkWorkflow(f, readFileSync(join(dir, f), "utf8"), { defaultBranch }));
  let runInfo = null;
  if (runs) {
    const budget = readBudget(project);
    runInfo = { read: true, budget, line: "", workflows: [] };
    for (const f of files) {
      const r = runner(["run", "list", "--workflow", f, "--limit", "30", "--json", "startedAt,updatedAt,status,conclusion,event,headBranch"], project);
      let list = null;
      let why = explainGhFailure(r);
      if (!why) {
        try {
          list = JSON.parse(r.stdout);
        } catch {
          why = "gh gave an answer that could not be read";
        }
      }
      if (why) {
        runInfo = { read: false, budget, line: `Run times not read: ${why}`, workflows: [] };
        break;
      }
      const s = summarizeRuns(list, budget.minutes);
      const line = s.used
        ? `${f}: median of the last ${Math.min(s.used, 10)} runs is ${fmt(s.medianLast10)} minutes, the latest took ${fmt(s.latest)} minutes (budget ${budget.minutes} minutes).`
        : `${f}: no finished runs to measure yet.`;
      runInfo.workflows.push({ file: f, line, summary: s });
      findings.push(...runFindings(f, s, budget.minutes));
    }
  }
  const fixes = findings.filter((x) => x.level === "FIX").length;
  const notes = findings.length - fixes;
  const where = `in ${plural(files.length, "workflow file", "workflow files")}`;
  const summary = fixes
    ? `${plural(fixes, "thing", "things")} to fix${notes ? ` and ${plural(notes, "piece", "pieces")} of advice` : ""} ${where}.`
    : `Nothing to fix ${where}${notes ? `; ${plural(notes, "piece", "pieces")} of advice` : ""}.`;
  return { project, files, findings, fixes, notes, runs: runInfo, summary, exitCode: fixes ? 1 : 0 };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  const val = (flag) => (a.includes(flag) ? a[a.indexOf(flag) + 1] : undefined);
  const r = run(resolve(val("--project") ?? "."), { runs: a.includes("--runs") });
  if (a.includes("--json")) console.log(JSON.stringify(r, null, 2));
  else {
    for (const f of r.findings) console.log(f.line);
    if (r.runs) {
      if (r.runs.read) {
        const b = r.runs.budget;
        console.log(`CI budget: ${b.minutes} minutes${b.defaulted ? ' (the default: CLAUDE.md has no "CI budget: <n> minutes" line)' : ""}.`);
        for (const w of r.runs.workflows) console.log(w.line);
      } else console.log(r.runs.line);
    }
    console.log(r.summary);
  }
  process.exit(r.exitCode);
}
