// PostToolUse hook: after an edit, run only the tests related to the edited file.
//
// Auto-detects Vitest, Jest, pytest, Go, RSpec, PHPUnit and dart/flutter test. Any other project can opt in with
// <project>/.claude/kit.json:
//   { "relatedTests": "bundle exec rspec {file}", "extensions": [".rb"] }
//   { "relatedTests": false }            // turn the hook off for this project
//
// On failing tests it exits 2, which feeds the output back to Claude (the edit has
// already happened, so nothing is blocked). During TDD's RED step that is expected.
// In every other case (no runner, tool missing, timeout) it stays silent and exits 0.
//
// KIT_DRY_RUN=1 prints the command it would run (and where) instead of running it.
// The tests in test-related.test.mjs use that.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { isTrusted, switchedOff } from "../scripts/trust-lib.mjs";
import { remoteDbHosts } from "../scripts/db-lib.mjs";
import { runLimited } from "../scripts/run-limited.mjs";
import { projectRoot } from "../scripts/project-root.mjs";
import { relatedNote } from "../scripts/related-note.mjs";

const done = () => process.exit(0);

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input;
try {
  input = JSON.parse(raw);
} catch {
  done();
}

const filePath = input?.tool_input?.file_path;
if (typeof filePath !== "string" || !existsSync(filePath)) done();

// The path is placed inside double quotes in a shell command. These characters would
// still be interpreted there (command substitution, variable/percent expansion).
if (/[`$"%\r\n]/.test(filePath)) done();

const root = projectRoot(process.env.CLAUDE_PROJECT_DIR, input.cwd);
const file = resolve(filePath);
const SKIP_DIRS = new Set(["node_modules", ".git", ".venv", "venv", "dist", "build", "target", "__pycache__", ".next"]);
if (file.split(/[\\/]/).some((part) => SKIP_DIRS.has(part))) done();

// Windows paths are case-insensitive ("C:\a" and "c:\a" are the same folder).
const norm = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
const isInside = (dir, parent) => norm(dir) === norm(parent) || norm(dir).startsWith(norm(parent).replace(/[\\/]$/, "") + (process.platform === "win32" ? "\\" : "/"));

const q = (s) => `"${s}"`;
const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
};

// Nearest ancestor of `start` that contains one of `names`, never going above `limit`.
function findUp(start, names, limit) {
  let dir = start;
  while (isInside(dir, limit)) {
    if (names.some((n) => existsSync(join(dir, n)))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

// The checkout the edited file belongs to: the nearest folder with a .git entry.
// A git worktree has one too, so a file edited inside a worktree is tested against
// that worktree's own files, not the main checkout's.
const checkout = findUp(dirname(file), [".git"], dirname(root)) ?? root;
const base = isInside(file, checkout) ? checkout : root;

const readText = (p) => {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return "";
  }
};

// Bounded breadth-first search of `base` for a file with one of `names`.
function findFile(names) {
  const queue = [base];
  let seen = 0;
  while (queue.length && seen < 5000) {
    const dir = queue.shift();
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      seen++;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !e.name.startsWith(".")) queue.push(join(dir, e.name));
      } else if (names.includes(e.name)) {
        return join(dir, e.name);
      }
    }
  }
  return null;
}

const cfg = readJson(join(base, ".claude", "kit.json")) ?? readJson(join(root, ".claude", "kit.json")) ?? {};
if (cfg.relatedTests === false) done();
if (switchedOff(root, cfg, "auto")) done(); // counts only once the owner approved it on this computer

// Characters a shell would act on even inside double quotes (or that end the quoting). A path with one is never given to a shell.
const SHELLY = /[`$"%\r\n&|^<>!;']/;

const ext = extname(file).toLowerCase();
let cmd = null; // the command as text (shown in the failure message and the dry run)
let argv = null; // the same command as a program and arguments, for the built-in runners: run with no shell at all
let cwd = base;

if (typeof cfg.relatedTests === "string") {
  if (Array.isArray(cfg.extensions) && !cfg.extensions.includes(ext)) done();
  if (SHELLY.test(file)) done(); // the project's command is a shell command: its {file} must not carry shell syntax
  cmd = cfg.relatedTests.replaceAll("{file}", q(file));
} else if ([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].includes(ext) && !file.endsWith(".d.ts")) {
  const dir = findUp(dirname(file), ["package.json"], base);
  const pkg = dir ? readJson(join(dir, "package.json")) : null;
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  if (dir) cwd = dir;
  // --no-install: never let npx download a test runner the project hasn't installed.
  if (deps.vitest) argv = ["npx", "--no-install", "vitest", "related", "--run", "--passWithNoTests", file];
  else if (deps.jest) argv = ["npx", "--no-install", "jest", "--findRelatedTests", "--passWithNoTests", file];
} else if (ext === ".py") {
  const name = basename(file, ".py");
  const target = /^test_|_test$/.test(name) ? file : findFile([`test_${name}.py`, `${name}_test.py`]);
  if (target) argv = ["python", "-m", "pytest", "-q", target];
} else if (ext === ".go") {
  if (findUp(dirname(file), ["go.mod"], base)) {
    cwd = dirname(file);
    argv = ["go", "test", "."];
  }
} else if (ext === ".rb") {
  const name = basename(file, ".rb");
  const target = /_(spec|test)$/.test(name) ? file : findFile([`${name}_spec.rb`]);
  if (target && /_spec\.rb$/.test(target) && /\brspec\b/.test(readText(join(base, "Gemfile")))) argv = ["bundle", "exec", "rspec", target];
} else if (ext === ".php") {
  const name = basename(file, ".php");
  const target = /Test$/.test(name) ? file : findFile([`${name}Test.php`]);
  // Pest installs phpunit too, but phpunit cannot run Pest's it()/test() files: Pest runs both kinds.
  const runner = ["pest", "phpunit"].find((r) => existsSync(join(base, "vendor", "bin", r)));
  if (target && runner) argv = ["php", join("vendor", "bin", runner), target];
} else if (ext === ".dart") {
  const name = basename(file, ".dart");
  const target = /_test$/.test(name) ? file : findFile([`${name}_test.dart`]);
  const spec = readText(join(base, "pubspec.yaml"));
  if (target && spec) argv = [/^\s+flutter:\s*$|sdk:\s*flutter/m.test(spec) ? "flutter" : "dart", "test", target];
}
// On Windows npx is a .cmd file, which cannot start without a shell: only there is the (checked) path given to one.
const needsShell = argv && process.platform === "win32" && ["npx", "bundle", "flutter", "dart"].includes(argv[0]);
if (argv && needsShell && argv.some((a) => SHELLY.test(a))) done();
if (argv) cmd = argv.map((a, i) => (i > 0 && /[\\/]/.test(a) ? q(a) : a)).join(" "); // paths are shown quoted

if (!cmd) done();

// SECURITY: a custom command comes from the project's kit.json, and even the standard test runners execute
// project code. Run them only if the user approved this on this computer (scripts/trust-lib.mjs).
const entry = typeof cfg.relatedTests === "string" ? `related:${cfg.relatedTests.trim()}` : "auto-runner";
if (!isTrusted(root, entry)) done();

// Never run tests against a database somewhere else: they can change or wipe real data (the session note says why).
if (remoteDbHosts(root).length) {
  if (process.env.KIT_DRY_RUN) process.stdout.write("SKIPPED: the project's settings point at a database that is not on this computer\n");
  done();
}

if (process.env.KIT_DRY_RUN) {
  process.stdout.write(`CMD: ${cmd}\nCWD: ${cwd}\nSHELL: ${argv && !needsShell ? "no" : "yes"}\n`);
  done();
}

// The time limit kills the whole process tree (a shell's timeout alone leaves the test run going on Windows).
const res = argv && !needsShell ? await runLimited(argv[0], { args: argv.slice(1), cwd, timeout: 110_000 }) : await runLimited(cmd, { cwd, timeout: 110_000 });
if (res.error || res.status === 0) done();

const output = `${res.stdout ?? ""}${res.stderr ?? ""}`;
// The test tool itself is missing: that is a setup problem, not a failing test.
if (/is not recognized as an internal or external command|: command not found|No module named pytest|executable file not found|npx canceled|could not determine executable/i.test(output)) {
  done();
}

const tail = output.trimEnd().split("\n").slice(-30).join("\n");
// The same failure again, to the same agent, is one line (scripts/related-note.mjs).
process.stderr.write(relatedNote(root, { session: String(input.session_id ?? ""), agent: String(input.agent_id ?? "") }, { file, cmd, tail }));
process.exit(2);
