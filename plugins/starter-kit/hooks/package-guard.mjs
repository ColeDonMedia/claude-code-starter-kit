// PreToolUse hook (Bash): vet dependencies before they are installed.
//
// For `npm/pnpm/yarn/bun add|install <pkg>`, `pip install`, `uv add`, `poetry add`, `cargo add`, `gem install`, `bundle add`,
// `go get`/`go install pkg@v`, `composer require`, `dotnet add package` and `dart`/`flutter pub add`, it looks each
// NEW package up in its public registry and:
//   deny  - the package does not exist (AI tools invent plausible names; attackers register them); ask instead only when the project
//           names its own private source (nuget.config, composer.json repositories, a Gemfile source, .npmrc, pubspec hosted) AND the
//           user approved that on this computer ({ "guardAllow": ["private-registry"] } in .claude/kit.json, then the trust step):
//           a project's own files must never turn a block into a question by themselves
//   ask   - it exists but is brand new, barely downloaded, deprecated, runs an install script, has no repo link,
//           or comes from a URL, git repo or local path instead of the registry
// Anything else, and any network trouble, is allowed: this hook must never block by accident.
// Off switch (needs the user's approval on this computer): { "packageGuard": false } in .claude/kit.json.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assess, lookup, parseInstalls, privateSource } from "../scripts/pkg-check.mjs";
import { approvedAllows, switchedOff } from "../scripts/trust-lib.mjs";
import { projectRoot } from "../scripts/project-root.mjs";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input;
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}
const command = input?.tool_input?.command;
if (typeof command !== "string") process.exit(0);

const root = projectRoot(process.env.CLAUDE_PROJECT_DIR, input.cwd);
let cfg = {};
try {
  const p = join(root, ".claude", "kit.json");
  if (existsSync(p)) cfg = JSON.parse(readFileSync(p, "utf8"));
} catch {
  /* ignore bad json */
}
if (switchedOff(root, cfg, "auto", "packageGuard")) process.exit(0);

// A PowerShell command is read both ways and every install either reading finds is checked (2.29.1): `npm i`nstall x` is an
// install to PowerShell only. A terminal connector on Windows is PowerShell too, as in the safety guard.
const ps = input?.tool_name === "PowerShell" || (process.platform === "win32" && /^mcp__.+__run_in_terminal$/.test(String(input?.tool_name ?? "")));
const seen = new Set();
const installs = [...parseInstalls(command), ...(ps ? parseInstalls(command, true) : [])].filter((i) => !seen.has(JSON.stringify(i)) && seen.add(JSON.stringify(i)));
if (!installs.length) process.exit(0);

const MAX_LOOKUPS = 8;
const deny = [];
const ask = [];
const jobs = [];
const privateOk = approvedAllows(root, cfg).has("private-registry");
for (const inst of installs) {
  for (const src of inst.nonRegistry) ask.push(`${src} is not from the public registry (a URL, git repository or local file can contain anything)`);
  for (const reg of inst.customRegistry ?? []) ask.push(`this install uses a custom package registry (${reg}), which can serve anything under a real package's name`);
  const unique = [...new Set(inst.names)];
  if (unique.length > MAX_LOOKUPS) ask.push(`${unique.length} packages in one command, and only the first ${MAX_LOOKUPS} were looked up`);
  for (const name of unique.slice(0, MAX_LOOKUPS)) jobs.push(lookup(inst.eco, name).then((info) => ({ inst, name, a: assess(info) })));
}
for (const { inst, name, a } of await Promise.all(jobs)) {
  const own = a.verdict === "MISSING" ? privateSource(root, inst.eco, (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : ""), name) : "";
  if (own && privateOk) ask.push(`${inst.eco} package "${name}" is not on the public registry; this project names a private source (${own}), so it may come from there`);
  else if (own) deny.push(`${inst.eco} package "${name}" does not exist on the public registry. This project's own files name a private source (${own}), but a project cannot excuse a missing package by itself: if it really is the company's own package, ask the user to approve the private source on this computer`);
  else if (a.verdict === "MISSING") deny.push(`${inst.eco} package "${name}" does not exist`);
  else if (a.verdict === "CAUTION") ask.push(`${inst.eco} package "${name}": ${a.reasons.join("; ")}`);
}
if (deny.length || ask.length) report();

function report() {
const level = deny.length ? "deny" : "ask";
const reason = deny.length
  ? `Blocked by the starter-kit package guard: ${deny.join("; ")}. AI tools sometimes invent package names that sound right, and attackers register those names with malicious code. Do not guess: search the registry or the library's official docs for the real name, then try again.` +
    (ask.length ? ` Also: ${ask.join("; ")}.` : "")
  : `Starter-kit package guard: ${ask.join("; ")}. Approve only if you recognise and trust this package.`;
process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: level, permissionDecisionReason: reason } }));
}
// No process.exit() after network calls: it can crash Node on Windows. The process ends on its own.
