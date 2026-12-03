// Tests for ci-check.mjs: the static checks on GitHub workflow files, the run-time arithmetic, and the command line.
// No test calls gh; the run-time reading is tested with a stand-in runner.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkWorkflow, parseWorkflow, readBudget, run, summarizeRuns } from "./ci-check.mjs";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "ci-check.mjs");
const REF = "$" + "{{ github.ref }}"; // written this way so the template literals below do not try to fill it in
const SHA = "a".repeat(40);

const findings = (text, name = "checks.yml") => checkWorkflow(name, text);
const fixes = (text) => findings(text).filter((f) => f.level === "FIX");
const notes = (text) => findings(text).filter((f) => f.level === "NOTE");

// A workflow that is fine apart from what a test changes.
const GOOD_HEAD = `name: checks
on:
  push:
    branches: [main]
  pull_request:
concurrency:
  group: checks-${REF}
  cancel-in-progress: true
`;
const GOOD_JOB = `jobs:
  checks:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - run: echo hi
`;
const CANCEL = "concurrency:\n  group: x\n  cancel-in-progress: true\n";

function project(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "kit-ci-"));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  return dir;
}
const cli = (dir, ...args) => spawnSync(process.execPath, [CLI, "--project", dir, ...args], { encoding: "utf8" });
const runsAt = (mins) => {
  const base = Date.UTC(2026, 0, 30);
  return mins.map((m, i) => ({ status: "completed", conclusion: "success", event: "push", headBranch: "main", startedAt: new Date(base - i * 3600e3).toISOString(), updatedAt: new Date(base - i * 3600e3 + m * 60e3).toISOString() }));
};

test("the kit's own template produces no FIX and no NOTE", () => {
  const template = `name: checks
on:
  push:
    branches: [main]
  pull_request:
permissions:
  contents: read
concurrency:
  group: checks-${REF}
  cancel-in-progress: true
jobs:
  checks:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@${SHA} # v4
        with: { fetch-depth: 0, persist-credentials: false }
      - uses: actions/setup-node@${SHA} # v4
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm ci
      - run: npm test
      - run: npm audit --omit=dev --audit-level=high
      - run: node .claude/tools/secret-scan.mjs --files $(git ls-files)
`;
  assert.deepEqual(findings(template), []);
});

test("parseWorkflow reads triggers, concurrency and jobs", () => {
  const w = parseWorkflow(GOOD_HEAD + GOOD_JOB);
  assert.deepEqual([...w.events].sort(), ["pull_request", "push"]);
  assert.equal(w.pushHasFilter, true);
  assert.equal(w.cancelInProgress, true);
  assert.equal(w.jobs.length, 1);
  assert.equal(w.jobs[0].id, "checks");
  assert.equal(w.jobs[0].hasTimeout, true);
});

test("FIX: a job without timeout-minutes, named in the line", () => {
  const f = fixes(GOOD_HEAD + `jobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n`);
  assert.equal(f.length, 1);
  assert.match(f[0].line, /^FIX checks\.yml: build: .*timeout-minutes.* — /);
  assert.match(f[0].line, /6 hours/);
});

test("a job that only calls a reusable workflow needs no timeout-minutes", () => {
  const text = GOOD_HEAD + `jobs:\n  call:\n    uses: ./.github/workflows/shared.yml\n    with:\n      x: 1\n`;
  assert.deepEqual(fixes(text), []);
});

test("a timeout-minutes line inside a run script does not count", () => {
  const text = GOOD_HEAD + `jobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: |\n          echo "timeout-minutes: 5"\n`;
  assert.equal(fixes(text).length, 1);
});

test("FIX: no concurrency block, or one that does not cancel", () => {
  const head = `name: checks\non:\n  push:\n    branches: [main]\n  pull_request:\n`;
  const none = fixes(head + GOOD_JOB);
  assert.equal(none.length, 1);
  assert.match(none[0].line, /^FIX checks\.yml: .*concurrency.* — .*cancel-in-progress: true/);
  assert.equal(fixes(head + `concurrency:\n  group: x\n` + GOOD_JOB).length, 1);
  assert.equal(fixes(head + `concurrency:\n  group: x\n  cancel-in-progress: false\n` + GOOD_JOB).length, 1);
  assert.equal(fixes(head + `concurrency: { group: x, cancel-in-progress: true }\n` + GOOD_JOB).length, 0);
});

test("a cancel-in-progress expression is accepted (it cannot be worked out here)", () => {
  const head = `name: checks\non:\n  push:\n    branches: [main]\n  pull_request:\n`;
  const text = head + `concurrency:\n  group: x\n  cancel-in-progress: $` + `{{ github.ref != 'refs/heads/main' }}\n` + GOOD_JOB;
  assert.deepEqual(fixes(text), []);
});

test("a workflow that is not run by push or pull_request needs no concurrency block", () => {
  assert.deepEqual(fixes(`name: nightly\non:\n  workflow_dispatch:\n` + GOOD_JOB), []);
});

test("FIX: push without branches plus pull_request runs every pull-request commit twice (short form)", () => {
  const f = fixes(`name: c\non: [push, pull_request]\n` + CANCEL + GOOD_JOB);
  assert.equal(f.length, 1);
  assert.match(f[0].line, /^FIX checks\.yml: .*twice.* — .*push:\s*branches: \[main\]/s);
});

test("FIX: the same double run in block form and as a plain list", () => {
  const block = fixes(`name: c\non:\n  push:\n  pull_request:\n    types: [opened]\n` + CANCEL + GOOD_JOB);
  assert.equal(block.length, 1);
  assert.match(block[0].line, /twice/);
  assert.equal(fixes(`name: c\non:\n  - push\n  - pull_request\n` + CANCEL + GOOD_JOB).length, 1);
});

test("push with branches plus pull_request passes; push alone or pull_request alone is no double run", () => {
  assert.deepEqual(fixes(GOOD_HEAD + GOOD_JOB), []);
  assert.deepEqual(fixes(`name: c\non:\n  push: { branches: [main] }\n  pull_request:\n` + CANCEL + GOOD_JOB), []);
  assert.deepEqual(fixes(`name: c\non: push\n` + CANCEL + GOOD_JOB), []);
  assert.deepEqual(fixes(`name: c\non: [pull_request]\n` + CANCEL + GOOD_JOB), []);
});

test("the suggested branch follows the option", () => {
  const f = checkWorkflow("c.yml", `name: c\non: [push, pull_request]\n` + CANCEL + GOOD_JOB, { defaultBranch: "trunk" }).filter((x) => x.level === "FIX");
  assert.match(f[0].line, /branches: \[trunk\]/);
});

test("NOTE: setup-node, setup-python and setup-java without cache", () => {
  for (const [action, hint] of [["setup-node", "npm"], ["setup-python", "pip"], ["setup-java", "maven"]]) {
    const text = GOOD_HEAD + `jobs:\n  checks:\n    runs-on: ubuntu-latest\n    timeout-minutes: 20\n    steps:\n      - uses: actions/${action}@${SHA} # v5\n        with:\n          version: 1\n`;
    const n = notes(text);
    assert.equal(n.length, 1, action);
    assert.match(n[0].line, new RegExp(`^NOTE checks\\.yml: checks: actions/${action} .*cache.* — .*${hint}`));
    assert.deepEqual(fixes(text), []);
  }
});

test("no cache NOTE when the step has cache:, the job has actions/cache, or the action is setup-go", () => {
  const job = (steps) => GOOD_HEAD + `jobs:\n  checks:\n    runs-on: ubuntu-latest\n    timeout-minutes: 20\n    steps:\n${steps}`;
  assert.deepEqual(notes(job(`      - uses: actions/setup-node@${SHA}\n        with: { node-version: 20, cache: npm }\n`)), []);
  assert.deepEqual(notes(job(`      - uses: actions/setup-node@${SHA}\n      - uses: actions/cache@${SHA}\n        with:\n          path: ~/.npm\n          key: k\n`)), []);
  assert.deepEqual(notes(job(`      - uses: actions/setup-go@${SHA}\n        with:\n          go-version: 1.22\n`)), []);
  assert.equal(notes(job(`      - uses: actions/setup-node@${SHA}\n        with:\n          cache: ''\n`)).length, 1);
});

test("NOTE: a matrix of more than 6 combinations, with the count", () => {
  const job = (matrix) => GOOD_HEAD + `jobs:\n  checks:\n    runs-on: ubuntu-latest\n    timeout-minutes: 20\n    strategy:\n      matrix:\n${matrix}    steps:\n      - run: echo hi\n`;
  const n = notes(job(`        os: [ubuntu-latest, windows-latest]\n        node: [18, 20, 22, 24]\n`));
  assert.equal(n.length, 1);
  assert.match(n[0].line, /^NOTE checks\.yml: checks: .*8 combinations.* — /);
  assert.deepEqual(notes(job(`        os: [ubuntu-latest, windows-latest, macos-latest]\n        node: [18, 20]\n`)), []); // exactly 6
  const block = notes(job(`        os:\n          - a\n          - b\n        node:\n          - 1\n          - 2\n          - 3\n          - 4\n`));
  assert.equal(block.length, 1);
  assert.match(block[0].line, /8 combinations/);
  const withInclude = notes(job(`        os: [a, b]\n        node: [1, 2]\n        include:\n          - os: a\n            node: 9\n          - os: c\n            node: 9\n          - os: d\n            node: 9\n        exclude:\n          - os: a\n            node: 1\n`));
  assert.deepEqual(withInclude, []); // include and exclude are ignored: 2 x 2 = 4
});

test("NOTE: a schedule that runs more than once a day", () => {
  const sched = (cron) => `name: nightly\non:\n  schedule:\n    - cron: '${cron}'\n  workflow_dispatch:\n` + GOOD_JOB;
  for (const cron of ["0 * * * *", "30 */2 * * *", "0 6,18 * * *"]) {
    const n = notes(sched(cron));
    assert.equal(n.length, 1, cron);
    assert.match(n[0].line, /^NOTE checks\.yml: .*more than once a day.* — /, cron);
    assert.ok(n[0].line.includes(cron), cron);
  }
  assert.deepEqual(notes(sched("0 3 * * *")), []);
  assert.deepEqual(notes(sched("15 4 * * 1")), []);
});

test("nothing ever suggests paths-ignore (a skipped run would leave the launch check unproven)", () => {
  const text = `name: c\non: [push, pull_request]\njobs:\n  a:\n    runs-on: x\n    strategy:\n      matrix:\n        n: [1,2,3,4,5,6,7,8]\n    steps:\n      - uses: actions/setup-node@${SHA}\n`;
  assert.ok(findings(text).length >= 4);
  for (const f of findings(text)) assert.doesNotMatch(f.line, /paths-ignore|paths:/);
});

test("comments and a document-start line are ignored", () => {
  const text = `---\n# name\n` + GOOD_HEAD.replace("pull_request:", "pull_request: # also PRs") + `jobs:\n  checks: # the job\n    runs-on: ubuntu-latest\n    # timeout-minutes: 99\n    steps:\n      - run: echo hi\n`;
  const f = fixes(text);
  assert.equal(f.length, 1);
  assert.match(f[0].line, /timeout-minutes/);
});

test("summarizeRuns: over budget, under budget", () => {
  const over = summarizeRuns(runsAt([14, 12, 11, 13, 12, 12, 12, 12, 12, 12]), 10);
  assert.equal(over.over, true);
  assert.equal(over.medianLast10, 12);
  assert.equal(over.latest, 14);
  const under = summarizeRuns(runsAt([4, 5, 6, 5, 5, 5, 4, 5, 5, 5]), 10);
  assert.equal(under.over, false);
  assert.equal(under.medianLast10, 5);
  assert.equal(under.latest, 4);
});

test("summarizeRuns: SLOWER when the newest 5 are 1.5 times the 10 before", () => {
  const slow = summarizeRuns(runsAt([9, 9, 9, 9, 9, ...Array(10).fill(6)]), 20);
  assert.equal(slow.slower, true);
  assert.equal(slow.newestMedian, 9);
  assert.equal(slow.previousMedian, 6);
  assert.equal(slow.over, false);
  assert.equal(summarizeRuns(runsAt([8, 8, 8, 8, 8, ...Array(10).fill(6)]), 20).slower, false); // 8 / 6 is 1.33
  assert.equal(summarizeRuns(runsAt([9, 9, 9, 9, 9, 6, 6]), 20).slower, false); // not enough earlier runs to compare
});

test("summarizeRuns uses finished runs only and skips cancelled ones", () => {
  const base = Date.UTC(2026, 0, 30);
  const r = (status, conclusion, mins, i) => ({ status, conclusion, startedAt: new Date(base - i * 3600e3).toISOString(), updatedAt: new Date(base - i * 3600e3 + mins * 60e3).toISOString() });
  const s = summarizeRuns([r("in_progress", "", 99, 0), r("completed", "cancelled", 1, 1), r("completed", "success", 4, 2), r("completed", "failure", 6, 3)], 10);
  assert.equal(s.used, 2);
  assert.equal(s.latest, 4);
  assert.equal(s.medianLast10, 5);
  const none = summarizeRuns([], 10);
  assert.equal(none.used, 0);
  assert.equal(none.over, false);
  assert.equal(none.latest, null);
});

test("readBudget reads the CI budget line from CLAUDE.md, else the default", () => {
  assert.deepEqual(readBudget(project({ "CLAUDE.md": "# x\nCI budget: 7 minutes\n" })), { minutes: 7, defaulted: false });
  assert.deepEqual(readBudget(project({ "CLAUDE.md": "- CI budget: 12.5 minutes (checks)\n" })), { minutes: 12.5, defaulted: false });
  assert.deepEqual(readBudget(project({ "CLAUDE.md": "# nothing here\n" })), { minutes: 10, defaulted: true });
  assert.deepEqual(readBudget(project()), { minutes: 10, defaulted: true });
});

test("no .github/workflows folder: one plain line, nothing to fix", () => {
  const dir = project({ "README.md": "x" });
  const r = run(dir);
  assert.equal(r.exitCode, 0);
  assert.equal(r.fixes, 0);
  assert.match(r.summary, /no GitHub checks to look at/i);
  const c = cli(dir);
  assert.equal(c.status, 0);
  assert.match(c.stdout, /no GitHub checks to look at/i);
});

test("run() reads both .yml and .yaml files and counts FIX and NOTE", () => {
  const dir = project({
    ".github/workflows/a.yml": `name: a\non: [push, pull_request]\njobs:\n  x:\n    runs-on: u\n    steps:\n      - uses: actions/setup-node@${SHA}\n`,
    ".github/workflows/b.yaml": GOOD_HEAD + GOOD_JOB,
    ".github/workflows/notes.txt": "ignored",
  });
  const r = run(dir);
  assert.deepEqual(r.files, ["a.yml", "b.yaml"]);
  assert.equal(r.fixes, 3); // no timeout, no concurrency, double run
  assert.equal(r.notes, 1); // no cache
  assert.equal(r.exitCode, 1);
  assert.ok(r.findings.every((f) => f.workflow === "a.yml"));
});

test("run() with --runs: gh missing, not signed in, no remote each print one line and do not fail", () => {
  const dir = project({ ".github/workflows/checks.yml": GOOD_HEAD + GOOD_JOB });
  const cases = [
    [{ status: null, error: Object.assign(new Error("spawn gh ENOENT"), { code: "ENOENT" }) }, /Run times not read: .*gh.*not installed/i],
    [{ status: 4, stdout: "", stderr: "To get started with GitHub CLI, please run:  gh auth login" }, /Run times not read: .*not signed in/i],
    [{ status: 1, stdout: "", stderr: "none of the git remotes configured for this repository point to a known GitHub host" }, /Run times not read: .*no GitHub (remote|repository)/i],
  ];
  for (const [answer, pattern] of cases) {
    const r = run(dir, { runs: true, runner: () => answer });
    assert.equal(r.exitCode, 0);
    assert.equal(r.runs.read, false);
    assert.match(r.runs.line, pattern);
    assert.equal(r.fixes, 0);
  }
});

test("run() with --runs: a stand-in gh gives OVER BUDGET as a FIX, and the command is read-only and run in the project", () => {
  const dir = project({ ".github/workflows/checks.yml": GOOD_HEAD + GOOD_JOB, "CLAUDE.md": "CI budget: 5 minutes\n" });
  const calls = [];
  const r = run(dir, { runs: true, runner: (args, cwd) => (calls.push({ args, cwd }), { status: 0, stdout: JSON.stringify(runsAt(Array(12).fill(8))), stderr: "" }) });
  assert.equal(r.runs.read, true);
  assert.equal(r.runs.budget.minutes, 5);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args.slice(0, 5), ["run", "list", "--workflow", "checks.yml", "--limit"]);
  assert.ok(calls[0].args.includes("30") && calls[0].args.includes("--json"));
  assert.equal(calls[0].cwd, dir);
  assert.ok(r.findings.some((f) => f.level === "FIX" && /OVER BUDGET/.test(f.line) && /^FIX checks\.yml: /.test(f.line)));
  assert.equal(r.exitCode, 1);
});

test("run() with --runs: a stand-in gh with a slowdown gives a SLOWER NOTE only", () => {
  const dir = project({ ".github/workflows/checks.yml": GOOD_HEAD + GOOD_JOB });
  const r = run(dir, { runs: true, runner: () => ({ status: 0, stdout: JSON.stringify(runsAt([9, 9, 9, 9, 9, ...Array(10).fill(5)])), stderr: "" }) });
  assert.equal(r.exitCode, 0);
  assert.ok(r.findings.some((f) => f.level === "NOTE" && /SLOWER/.test(f.line)));
});

test("CLI: problems print FIX lines and exit 1, ends with one summary line", () => {
  const dir = project({ ".github/workflows/ci.yml": `name: ci\non: [push, pull_request]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/setup-node@${SHA}\n      - run: npm test\n` });
  const c = cli(dir);
  assert.equal(c.status, 1);
  assert.match(c.stdout, /^FIX ci\.yml: test: /m);
  assert.match(c.stdout, /^FIX ci\.yml: .*concurrency/m);
  assert.match(c.stdout, /^FIX ci\.yml: .*twice/m);
  assert.match(c.stdout, /^NOTE ci\.yml: test: actions\/setup-node/m);
  assert.match(c.stdout.trim().split("\n").pop(), /3 .*to fix/);
});

test("CLI: a clean project exits 0, --json prints the result object", () => {
  const dir = project({ ".github/workflows/checks.yml": GOOD_HEAD + GOOD_JOB });
  const c = cli(dir);
  assert.equal(c.status, 0);
  assert.match(c.stdout.trim().split("\n").pop(), /nothing to fix/i);
  const j = cli(dir, "--json");
  assert.equal(j.status, 0);
  const o = JSON.parse(j.stdout);
  assert.equal(o.fixes, 0);
  assert.deepEqual(o.files, ["checks.yml"]);
  assert.equal(o.exitCode, 0);
});

test("CLI: --runs without gh prints one 'Run times not read' line and still exits 0", () => {
  const dir = project({ ".github/workflows/checks.yml": GOOD_HEAD + GOOD_JOB });
  const empty = mkdtempSync(join(tmpdir(), "kit-ci-nopath-"));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^path$/i.test(k)));
  env.PATH = empty;
  const c = spawnSync(process.execPath, [CLI, "--project", dir, "--runs"], { encoding: "utf8", env });
  assert.equal(c.status, 0);
  assert.equal(c.stdout.split("\n").filter((l) => l.startsWith("Run times not read:")).length, 1);
  rmSync(empty, { recursive: true, force: true });
});

// The workflow /starter-kit:init writes must pass its own check, and the kit runs the check at setup, before shipping and in upkeep.
test("the init workflow template passes ci-check, and the check is wired into init, the pre-ship scan and maintenance", async () => {
  const { readFileSync } = await import("node:fs");
  const PLUGIN = join(dirname(fileURLToPath(import.meta.url)), "..");
  const read = (f) => readFileSync(join(PLUGIN, f), "utf8");
  const init = read("commands/init.md");
  const yml = init.match(/```yaml\n(name: checks[\s\S]*?)```/)[1]
    .replace("<default branch>", "main")
    .replace(/# <stack setup[^\n]*/, "- uses: actions/setup-node@0123456789abcdef0123456789abcdef01234567 # v4\n        with: { node-version-file: .nvmrc, cache: npm }");
  assert.deepEqual(checkWorkflow("checks.yml", yml).map((f) => f.line), []);
  assert.match(init, /ci-check\.mjs" --project \.` and fix every FIX line/);
  assert.match(init, /CI budget: <minutes/);
  assert.match(read("commands/full-scan.md"), /ci-check\.mjs" --project \.`: fix every FIX line/);
  assert.match(read("commands/maintain.md"), /ci-check\.mjs" --project \. --runs/);
});
