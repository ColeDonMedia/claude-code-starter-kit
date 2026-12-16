// Tests for the plan-first gate (plan-gate.mjs), found necessary by the first live trial: told to plan first, Claude built a whole
// app with no plan. Run: node --test plugins/starter-kit/hooks/plan-gate.test.mjs   (and with KIT_VIA_GATE=1)
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hookPath } from "../scripts/test-via-gate.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const GATE = hookPath(HERE, "plan-gate.mjs");
const SESSION = hookPath(HERE, "session-start.mjs");

function sandbox() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "plan-")));
  const data = mkdtempSync(join(tmpdir(), "plan-data-"));
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, KIT_DATA_DIR: data, STARTER_KIT_FLIGHT_DIR: join(data, "flight") };
  const put = (p, s = "x") => {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), s);
  };
  const run = (script, payload) => spawnSync(process.execPath, [script], { input: JSON.stringify({ cwd: dir, session_id: "s", ...payload }), encoding: "utf8", env });
  const write = (file, tool = "Write") => {
    const r = run(GATE, { hook_event_name: "PreToolUse", tool_name: tool, tool_use_id: "w", tool_input: { file_path: file, content: "x" } });
    return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : "allow";
  };
  const shell = (command, tool = "Bash") => {
    const r = run(GATE, { hook_event_name: "PreToolUse", tool_name: tool, tool_use_id: "w", tool_input: { command } });
    return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : "allow";
  };
  const approvePlan = () => spawnSync(process.execPath, [join(HERE, "..", "scripts", "plan-approve.mjs"), "--project", dir], { env, encoding: "utf8" });
  const startEmpty = () => run(SESSION, { hook_event_name: "SessionStart", source: "startup" });
  // Approves switches the way the trust script does, in this sandbox's own data folder.
  const approve = (cfg) =>
    spawnSync(process.execPath, ["--input-type=module", "-e", `const t = await import(${JSON.stringify(new URL("../scripts/trust-lib.mjs", import.meta.url).href)}); t.trustEntries(${JSON.stringify(dir)}, t.entriesOf(${JSON.stringify(cfg)}));`], { env, encoding: "utf8" });
  return { dir, data, put, write, shell, approvePlan, startEmpty, approve, done: () => [dir, data].forEach((d) => rmSync(d, { recursive: true, force: true })) };
}

test("a project born in an empty folder gets no app code until a plan exists; setup, records and test config are fine", () => {
  const s = sandbox();
  try {
    assert.match(s.startEmpty().stdout, /A hook refuses file writes and project-scaffolding commands for app code here until the owner approves the plan/);
    s.put("CLAUDE.md", "<!-- starter-kit:managed -->\n");
    for (const f of ["index.html", "src/app.js", "src/calc.js", "sw.js", "tests/calc.test.cjs", join(s.dir, "src", "styles.css")]) assert.equal(s.write(f), "deny", f);
    assert.equal(s.write("src/app.js", "Edit"), "deny");
    for (const f of ["CLAUDE.md", "PROJECT.md", "README.md", "LICENSE", ".gitignore", ".claude/kit.json", ".github/workflows/checks.yml", "package.json", "package-lock.json", "e2e/a11y.spec.js", "e2e/playwright.config.js", "playwright.config.js", "tsconfig.json", "docs/screenshot.png"]) assert.equal(s.write(f), "allow", f);
    // Every major language's project and lock files are setup, not app code
    for (const f of ["pom.xml", "build.gradle", "build.gradle.kts", "settings.gradle.kts", "gradle.properties", "App.csproj", "App.sln", "Directory.Build.props", "global.json", "composer.json", "composer.lock", "pubspec.yaml", "pubspec.lock", "analysis_options.yaml", "Package.swift", "Package.resolved", "CMakeLists.txt", "mix.exs", "mix.lock", "go.sum", "Cargo.lock", "poetry.lock", "uv.lock", "Pipfile", "Pipfile.lock", "Gemfile.lock"]) assert.equal(s.write(f), "allow", f);
    for (const f of ["src/Main.java", "lib/main.dart", "Sources/App/main.swift", "app/Program.cs", "src/index.php"]) assert.equal(s.write(f), "deny", f);
    s.put("ROADMAP.md", "## Milestone 1\nAccepted: pending\n- [ ] Quote page [S] — build quotes\n");
    assert.equal(s.write("src/app.js"), "deny", "a ROADMAP.md Claude wrote itself does not open the gate");
    assert.equal(s.approvePlan().status, 0);
    assert.equal(s.write("src/app.js"), "allow", "the owner's recorded yes opens the gate");
  } finally {
    s.done();
  }
});

test("existing projects, other folders and the owner's own switch are never blocked", () => {
  const s = sandbox();
  try {
    s.put("package.json", "{}"); // not empty: an existing project, no marker
    s.startEmpty();
    assert.equal(s.write("src/app.js"), "allow");
  } finally {
    s.done();
  }
  const t = sandbox();
  try {
    t.startEmpty();
    assert.equal(t.write(join(tmpdir(), "elsewhere.js")), "allow", "a file outside the project is not this gate's business");
    t.put(".claude/kit.json", JSON.stringify({ planGate: false }));
    assert.equal(t.write("src/app.js"), "deny", "since 2.25.0 a switch in the project file alone is ignored");
    t.approve({ planGate: false });
    assert.equal(t.write("src/app.js"), "allow", "the owner's own switch, approved on this computer");
  } finally {
    t.done();
  }
});

test("the reason tells Claude exactly what to do, and odd input never fails", () => {
  const s = sandbox();
  try {
    s.startEmpty();
    const r = spawnSync(process.execPath, [GATE], { input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Write", cwd: s.dir, tool_input: { file_path: "index.html" } }), encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: s.dir, KIT_DATA_DIR: join(dirname(s.dir), "nowhere") } });
    assert.equal(r.status, 0);
    assert.equal(spawnSync(process.execPath, [GATE], { input: "not json", encoding: "utf8" }).status, 0);
  } finally {
    s.done();
  }
});

test("shell commands are held to the same rule: redirects, PowerShell writes and scaffolders", () => {
  const s = sandbox();
  try {
    s.startEmpty();
    for (const c of ["cat > src/server.js <<EOF\nconsole.log(1)\nEOF", "echo hi >> app.js", "printf x | tee src/a.js", "cp x.js src/y.js", "npm create vite@latest app", "npx create-react-app app", "pnpm create next-app", "npm init vite", "yarn create vite", "cargo new demo", "rails new blog", "django-admin startproject site", "bash -c \"echo x > index.html\""]) assert.equal(s.shell(c), "deny", c);
    for (const c of ["Set-Content src/app.js 'x'", "'x' | Out-File index.html", "Add-Content -Path src\\a.js -Value x", "New-Item -Path src/main.py -ItemType File"]) assert.equal(s.shell(c, "PowerShell"), "deny", c);
    for (const c of ["ls src", "npm install", "npm init -y", "git status 2>&1", "echo hi > notes.md", "echo x > .gitignore", "Set-Content package.json '{}'", "node tool.mjs > /dev/null", "echo x > ../elsewhere.js", "npm test"]) assert.equal(s.shell(c), "allow", c);
    assert.equal(s.shell("Set-Content package.json '{}'", "PowerShell"), "allow");
    assert.equal(s.shell("Set-Content .claude/kit.json '{}'", "PowerShell"), "allow");
    s.put("ROADMAP.md", "## Milestone 1\n- [ ] A [S] - a\n");
    assert.equal(s.shell("npm create vite@latest app"), "deny", "a ROADMAP.md alone is not the owner's yes");
    assert.equal(s.approvePlan().status, 0);
    assert.equal(s.shell("npm create vite@latest app"), "allow");
    assert.equal(s.shell("cat > src/server.js <<EOF\nx\nEOF"), "allow");
  } finally {
    s.done();
  }
});

// Audit 5 (N-1): the tests above run the plan gate alone (or forced through the gate with KIT_GATE_ONLY), so they never saw that
// the merged gate left it out for shell tools. This one runs the real `gate.mjs pre` with its own choice of hooks.
test("the merged gate runs the plan gate for shell commands too (Bash and PowerShell)", () => {
  const s = sandbox();
  try {
    s.startEmpty();
    s.put("CLAUDE.md", "<!-- starter-kit:managed -->\n");
    const env = { ...process.env, CLAUDE_PROJECT_DIR: s.dir, KIT_DATA_DIR: s.data, STARTER_KIT_FLIGHT_DIR: join(s.data, "flight") };
    delete env.KIT_GATE_ONLY;
    const pre = (command, tool) => {
      const r = spawnSync(process.execPath, [join(HERE, "gate.mjs"), "pre"], { input: JSON.stringify({ cwd: s.dir, session_id: "s", hook_event_name: "PreToolUse", tool_name: tool, tool_input: { command } }), encoding: "utf8", env });
      return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : "allow";
    };
    for (const tool of ["Bash", "PowerShell"]) {
      assert.equal(pre("echo hi > src/app.js", tool), "deny", `${tool}: a redirect into app code`);
      assert.equal(pre("npm create vite@latest app", tool), "deny", `${tool}: a scaffolder`);
    }
    assert.equal(pre("Set-Content src/app.js 'x'", "PowerShell"), "deny");
    assert.equal(pre("ls src", "Bash"), "allow");
  } finally {
    s.done();
  }
});

test("plan-approve refuses to record a plan that has no milestone", () => {
  const s = sandbox();
  try {
    s.startEmpty();
    assert.equal(s.approvePlan().status, 1, "no ROADMAP.md");
    s.put("ROADMAP.md", "just notes\n");
    assert.equal(s.approvePlan().status, 1, "no milestone");
    assert.equal(s.write("src/app.js"), "deny");
  } finally {
    s.done();
  }
});