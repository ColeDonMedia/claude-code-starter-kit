// PreToolUse hook (Write | Edit | MultiEdit, and shell commands): in a project the kit first met as an empty folder, no app code may
// be written until the owner has approved a plan. The first live trial showed why: told to plan first, Claude judged the request
// complete enough and built the whole app with no questions, no plan and no independent review. Setup, records, project settings
// and test configuration may still be written. Existing projects are never affected. Off, only when the owner says so in their own
// words, with { "planGate": false } in .claude/kit.json (it counts once approved with trust.mjs).
// "Approved" means plan-approve.mjs recorded the owner's yes in the kit's data folder (outside the project): a ROADMAP.md that
// Claude wrote itself does not open the gate. Shell commands are covered too: a redirect or Set-Content / tee / cp into a file that
// is not setup, and project scaffolders (npm create, npx create-*, cargo new, rails new ...). Code written by a script Claude runs
// (node -e, python -c) cannot be seen from the command line; the reviewers still see it in the diff.
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { newProjectMarker, switchedOff } from "../scripts/trust-lib.mjs";
import { isPlanApproved } from "../scripts/plan-approve.mjs";
import { commandsIn } from "../scripts/shell-lib.mjs";
import { projectRoot } from "../scripts/project-root.mjs";

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input = {};
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}
const tool = String(input.tool_name ?? "");
const ti = input.tool_input ?? {};
const isShell = tool === "Bash" || tool === "PowerShell" || tool === "Monitor" || /^mcp__.+__run_in_terminal$/.test(tool);
const isEdit = ["Write", "Edit", "MultiEdit"].includes(tool) && typeof ti.file_path === "string";
if (!isEdit && !(isShell && typeof ti.command === "string")) process.exit(0);

const root = projectRoot(process.env.CLAUDE_PROJECT_DIR, input.cwd);
if (!existsSync(newProjectMarker(root)) || isPlanApproved(root)) process.exit(0);
let cfg = {};
try {
  const p = join(root, ".claude", "kit.json");
  if (existsSync(p)) cfg = JSON.parse(readFileSync(p, "utf8"));
} catch {
  /* unreadable: the gate stays on */
}
if (switchedOff(root, cfg, "auto", "planGate")) process.exit(0); // counts only once the owner approved it on this computer

const relOf = (file) => {
  const f = String(file ?? "").replace(/^["']|["']$/g, "");
  if (!f || /^(\/dev\/|nul$|\$null$)/i.test(f) || f.startsWith("&")) return null;
  const rel = relative(root, resolve(input.cwd || root, f)).replace(/\\/g, "/");
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return null; // not this project's file
  return rel;
};

// What setup and planning write before any app code: hidden folders and settings, records and docs, licences, package manifests,
// and the browser-test scaffolding init copies in.
const SETUP = [
  /^\./, // .claude/, .github/, .gitignore, .vscode/ ...
  /\.md$/i,
  /^(license|licence|notice|copying)(\.[a-z]+)?$/i,
  /^(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|requirements[\w.-]*\.txt|pyproject\.toml|go\.mod|Cargo\.toml|Gemfile)$/i,
  // the other major languages' project and lock files (Python, Go, Rust, Ruby, Java/Kotlin, .NET, PHP, Dart/Flutter, Swift, C/C++, Elixir)
  /^(go\.sum|Cargo\.lock|poetry\.lock|uv\.lock|Pipfile(\.lock)?|setup\.cfg|Gemfile\.lock|pom\.xml|(build|settings)\.gradle(\.kts)?|gradle\.(properties|lockfile)|global\.json|Directory\.(Build|Packages)\.(props|targets)|nuget\.config|composer\.(json|lock)|pubspec\.(yaml|lock)|analysis_options\.yaml|Package\.(swift|resolved)|CMakeLists\.txt|mix\.(exs|lock))$/i,
  /^[\w.-]+\.(csproj|fsproj|vbproj|sln)$/i,
  /^tsconfig[\w.-]*\.json$/i,
  /^[\w.-]+\.config\.(js|cjs|mjs|ts)$/i,
  /^(e2e|docs)\//i,
];
const isAppCode = (rel) => rel !== null && !SETUP.some((r) => r.test(rel));

// ---- shell: which project files would this command write, and does it start a new project? ----
const FLAG = /^-/;
const PATH_PARAM = /^-(path|literalpath|filepath|destination|name)$/i;
const WRITERS = new Set(["set-content", "sc", "add-content", "ac", "out-file", "new-item", "ni", "clear-content", "clc"]); // first path
const MULTI = new Set(["tee", "touch", "tee-object"]); // every plain argument is a file
const COPIERS = new Set(["cp", "mv", "copy", "move", "copy-item", "cpi", "move-item", "mi", "install"]); // the last argument is the target
const FETCHERS = new Set(["npx", "pnpx", "bunx"]);
const SCAFFOLD_SUB = { cargo: ["new", "init"], rails: ["new"], "django-admin": ["startproject", "startapp"], dotnet: ["new"], flutter: ["create"], composer: ["create-project"], laravel: ["new"], poetry: ["new"], uv: ["init"], ng: ["new"], nest: ["new"], expo: ["init"] };
const PKG = new Set(["npm", "pnpm", "yarn", "bun"]);

function scaffolds({ cmd, args }) {
  const plain = args.filter((a) => !FLAG.test(a));
  if (PKG.has(cmd)) {
    if (plain[0] === "create") return true;
    if (plain[0] === "init") return plain.length > 1; // `npm init -y` only writes package.json; `npm init vite` makes an app
    if (["dlx", "exec"].includes(plain[0]) && /^(@[\w.-]+\/)?create-/.test(plain[1] ?? "")) return true;
    return false;
  }
  if (FETCHERS.has(cmd)) return plain.some((a, i) => i < 2 && /^(@[\w.-]+\/)?create-[\w.@-]+$/.test(a));
  const subs = SCAFFOLD_SUB[cmd];
  return Boolean(subs && subs.includes(plain[0]));
}

function targetsOf({ cmd, args }) {
  const out = [];
  const plain = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (PATH_PARAM.test(a) && args[i + 1]) {
      out.push(args[i + 1]);
      i++;
    } else if (!FLAG.test(a)) plain.push(a);
  }
  if (WRITERS.has(cmd) && !out.length && plain[0]) out.push(plain[0]);
  else if (MULTI.has(cmd)) out.push(...plain);
  else if (COPIERS.has(cmd) && !out.length && plain.length > 1) out.push(plain[plain.length - 1]);
  // redirects: `> file`, `>> file`, `>file`, `1>file`, `&> file` (`2>&1` writes nowhere)
  for (let i = 0; i < args.length; i++) {
    const m = /^(?:\d|&)?>>?\|?(.*)$/.exec(args[i]);
    if (!m || m[1].startsWith("&")) continue;
    const t = m[1] || args[i + 1];
    if (t) out.push(t);
  }
  return out;
}

let blocked = null; // what was found, in words for the reason
if (isEdit) {
  const rel = relOf(ti.file_path);
  if (isAppCode(rel)) blocked = `no app code (${rel}) yet`;
} else {
  // read the command both ways: a Bash line can hold PowerShell and the reverse
  for (const c of [...commandsIn(ti.command, false), ...commandsIn(ti.command, true)]) {
    if (scaffolds(c)) {
      blocked = `no new project scaffolding (${c.cmd} ${c.args.filter((a) => !FLAG.test(a)).slice(0, 2).join(" ")}) yet`;
      break;
    }
    const bad = targetsOf(c).map(relOf).find(isAppCode);
    if (bad) {
      blocked = `no app code (${bad}) yet`;
      break;
    }
  }
}
if (!blocked) process.exit(0);

const reason = existsSync(join(root, "ROADMAP.md"))
  ? "a ROADMAP.md exists but the owner's yes to it was not recorded, which is what opens this check"
  : "this is a new project and the owner has not approved a plan yet";
process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason:
        `Blocked by the starter-kit plan check: ${reason}, so ${blocked}. ` +
        "Run /starter-kit:spec first. For a small app it is short: one batch of questions with defaults and a one-screen plan to approve; " +
        "it records the owner's approval once they say yes. If they already approved a plan earlier, ask them to confirm it in plain words, then run " +
        '`node "${CLAUDE_PLUGIN_ROOT}/scripts/plan-approve.mjs" --project .`. ' +
        "Setup files, records and test configuration can still be written. Only if the owner says in their own words to skip the plan, set " +
        '{ "planGate": false } in .claude/kit.json and tell them what that skips.',
    },
  }),
);
process.exit(0);
