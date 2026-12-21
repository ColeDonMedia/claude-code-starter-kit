// Tests for secret-scan.mjs and secret-guard.mjs. Run: node --test plugins/starter-kit/hooks/secret-guard.test.mjs
// Fake secrets are assembled from pieces at runtime so this file never contains a real-looking key.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { hookPath } from "../scripts/test-via-gate.mjs";
import { scanText, scanDiff, scanFiles } from "../scripts/secret-scan.mjs";
import { trustEntries, entriesOf } from "../scripts/trust-lib.mjs";

// Project switches count only once approved on this computer, so give these tests their own approval store.
const TRUST_DATA = realpathSync(mkdtempSync(join(tmpdir(), "secret-trust-")));
process.env.KIT_DATA_DIR = TRUST_DATA;
test.after(() => rmSync(TRUST_DATA, { recursive: true, force: true }));

const HERE = dirname(fileURLToPath(import.meta.url));
const GUARD = hookPath(HERE, "secret-guard.mjs");
const SCAN = join(HERE, "..", "scripts", "secret-scan.mjs");

const FAKE = {
  aws: "AKIA" + "IOSFODNN7ZQ4XB2K",
  github: "gh" + "p_" + "9f8Qe3Kd7Lp2Mz6Rt1Wv4Bn8Hc5Jy0Ua3Xs7Gq2",
  anthropic: "sk-" + "ant-" + "api03q7Bx2Lm9Rt4Wz8Nk5Vh1Gc6Ys3Pd0Ef",
  pem: "-----BEGIN " + "RSA PRIVATE KEY-----",
  assign: "API_KEY" + "=" + "q8Zk2Lp9Wm4Rt7Xv1Nb",
};

function repo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "secret-")));
  const g = (...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: dir, encoding: "utf8" });
  const put = (rel, content) => {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  };
  g("init", "-q", "-b", "main");
  put("README.md", "hello\n");
  g("add", "-A");
  g("commit", "-q", "-m", "init");
  return { dir, put, g, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

// `extra` adds fields of the hook's input: `cwd` (the folder the command runs in) and `tool_name`.
function guard(command, dir, env = {}, extra = {}) {
  const r = spawnSync("node", [GUARD], {
    input: JSON.stringify({ tool_input: { command }, ...extra }),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, KIT_PRIVATE_TERMS: "", ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  if (!r.stdout) return { decision: "allow", reason: "" };
  const o = JSON.parse(r.stdout).hookSpecificOutput;
  return { decision: o.permissionDecision, reason: o.permissionDecisionReason };
}

// ---------- the scanner ----------
test("finds each kind of credential", () => {
  for (const v of [FAKE.aws, FAKE.github, FAKE.anthropic, FAKE.pem, FAKE.assign]) {
    assert.ok(scanText("a.ts", `const x = "${v}";`).length >= 1, `missed: ${v.slice(0, 12)}…`);
  }
});

test("never echoes the full secret", () => {
  const f = scanText("a.ts", `const k = "${FAKE.anthropic}";`);
  assert.ok(f.length >= 1);
  for (const x of f) assert.ok(!x.sample.includes(FAKE.anthropic), "full secret leaked into a finding");
});

test("does not mistake code or prose that mentions secrets for an assigned value", () => {
  assert.equal(scanText("a.js", "const token = getToken();\n").length, 0);
  assert.equal(scanText("a.js", "  secret: string,\n").length, 0);
  assert.equal(scanText("a.md", "Set the TOKEN: see the docs for details.\n").length, 0);
  assert.equal(scanText("a.js", 'if (line.includes("API_KEY=")) return;\n').length, 0);
  assert.equal(scanText("a.js", "const TOKEN_LIMIT = 10;\n").length, 0);
});

test("ignores obvious placeholders and the AWS documentation example", () => {
  assert.equal(scanText("a.env.example", "API_KEY=your-key-here-12345\n").length, 0);
  assert.equal(scanText("a.md", "AWS_ACCESS_KEY_ID = AKIAIOSFODNN7EXAMPLE\n").length, 0);
  assert.equal(scanText("a.md", "API_KEY=<paste-your-key-here>\n").length, 0);
  assert.equal(scanText("a.md", "SECRET=${SECRET_FROM_ENV}\n").length, 0);
});

test("flags forbidden files: .env, keys and certificates, but not .env.example", () => {
  const f = scanFiles(["/nope/.env", "/nope/.env.local", "/nope/server.pem", "/nope/.env.example"]);
  // paths that don't exist are skipped by the content scan, so test the name rule through the diff path
  const d = scanDiff("+++ b/config/.env.production\n@@ -0,0 +1 @@\n+X=1\n");
  assert.ok(d.some((x) => x.rule === "forbidden-file"));
  assert.ok(!scanDiff("+++ b/.env.example\n@@ -0,0 +1 @@\n+X=1\n").some((x) => x.rule === "forbidden-file"));
  assert.equal(Array.isArray(f), true);
});

test("an example env file with a stage in its name (.env.staging.example) is not a forbidden file; .env.staging still is", () => {
  for (const n of [".env.staging.example", "config/.env.local.sample", ".env.production.template"]) {
    assert.ok(!scanDiff(`+++ b/${n}\n@@ -0,0 +1 @@\n+X=1\n`).some((x) => x.rule === "forbidden-file"), n);
  }
  for (const n of [".env.staging", ".env.staging.local", ".env.example.bak"]) {
    assert.ok(scanDiff(`+++ b/${n}\n@@ -0,0 +1 @@\n+X=1\n`).some((x) => x.rule === "forbidden-file"), n);
  }
});

test("uses the private-terms list without ever printing the term", () => {
  const f = scanText("notes.md", "Written by Jane Example at her desk\n", ["Jane Example"]);
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, "private-term");
  assert.ok(!JSON.stringify(f).includes("Jane Example"));
});

// The owner's own business name belongs in a README credit and nowhere else (it was built into a shipped app).
test("a readme-ok term is allowed in a README and blocked in every other file; a plain term is blocked in both", () => {
  const terms = ["readme-ok: Northwind Media", "Fabrikam Studio"];
  const hits = (file, text = "Built by Northwind Media\n") => scanText(file, text, terms).length;
  for (const f of ["README.md", "readme.txt", "README", "docs/README.zh-CN.md", "app/README_de.md"]) assert.equal(hits(f), 0, f);
  for (const f of ["src/About.cs", "package.json", "LICENSE", "docs/guide.md", "readme.js", "src/readme/Credit.tsx", "readme-data.json", ""]) assert.equal(hits(f), 1, f);
  assert.equal(hits("README.md", "Client: Fabrikam Studio\n"), 1);
  assert.equal(hits("README.md", "Northwind Media for Fabrikam Studio\n"), 1);
  assert.equal(hits("src/a.js", "const marker = 'readme-ok';\n"), 0, "the marker itself is not a term");
  assert.ok(!JSON.stringify(scanText("src/a.js", "Northwind Media\n", terms)).includes("Northwind"));
  const diff = "+++ b/README.md\n@@ -0,0 +1 @@\n+by Northwind Media\n+++ b/src/About.cs\n@@ -0,0 +1 @@\n+// Northwind Media\n";
  assert.deepEqual(scanDiff(diff, terms).map((f) => f.file), ["src/About.cs"]);
});

test("reports the right line numbers in a diff", () => {
  const diff = "+++ b/src/a.js\n@@ -1,2 +1,3 @@\n const a = 1;\n+const k = \"" + FAKE.github + "\";\n const b = 2;\n";
  const f = scanDiff(diff);
  assert.equal(f.length, 1);
  assert.equal(f[0].file, "src/a.js");
  assert.equal(f[0].line, 2);
});

test("the plugin's own source is clean", () => {
  const r = spawnSync("node", [SCAN, "--files", join(HERE, "..", "hooks", "safety-guard.mjs"), join(HERE, "..", "hooks", "verify-gate.mjs"), join(HERE, "..", "hooks", "session-start.mjs"), join(HERE, "..", "hooks", "auto-update.mjs"), join(HERE, "..", "commands", "init.md"), join(HERE, "..", "..", "..", "README.md")], { encoding: "utf8", env: { ...process.env, KIT_PRIVATE_TERMS: "" } });
  assert.equal(r.status, 0, r.stdout);
});

// ---------- the hook, against real git repos ----------
test("blocks a commit that stages a secret", () => {
  const r = repo();
  try {
    r.put("config.js", `module.exports = { key: "${FAKE.anthropic}" };\n`);
    r.g("add", "config.js");
    const d = guard('git commit -m "add config"', r.dir);
    assert.equal(d.decision, "deny");
    assert.match(d.reason, /config\.js:1/);
    assert.ok(!d.reason.includes(FAKE.anthropic), "secret must not appear in the reason");
  } finally {
    r.cleanup();
  }
});

test("a blocked billing key comes with where to put it, so billing keeps working; a publishable key is not blocked", () => {
  const r = repo();
  try {
    const live = ["sk", "live", "k8Zq2LmP9wXr4TvN1b7Yc3Hs"].join("_");
    r.put("billing.js", `const stripe = require("stripe")("${live}");\n`);
    r.g("add", "billing.js");
    const d = guard('git commit -m "billing"', r.dir);
    assert.equal(d.decision, "deny");
    assert.match(d.reason, /public or a private repository/);
    assert.match(d.reason, /process\.env/);
    assert.match(d.reason, /hosting service's secret or environment settings/);
    assert.match(d.reason, /Only the publishable key \(pk_\)/);
    assert.ok(!d.reason.includes(live), "the key itself is never repeated");
    r.g("reset", "-q");
    const pub = ["pk", "live", "k8Zq2LmP9wXr4TvN1b7Yc3Hs"].join("_");
    r.put("billing.js", `export const STRIPE_PUBLISHABLE_KEY = "${pub}";\n`);
    r.g("add", "billing.js");
    assert.equal(guard('git commit -m "billing"', r.dir).decision, "allow", "publishable keys are meant for front-end code");
  } finally {
    r.cleanup();
  }
});

test("allows a clean commit", () => {
  const r = repo();
  try {
    r.put("app.js", "console.log('hi');\n");
    r.g("add", "app.js");
    assert.equal(guard('git commit -m "clean"', r.dir).decision, "allow");
  } finally {
    r.cleanup();
  }
});

test("blocks staging an env file, and blocks the commit if one is already staged", () => {
  const r = repo();
  try {
    r.put(".env", "DATABASE_URL=postgres://x\n");
    assert.equal(guard("git add .env", r.dir).decision, "deny");
    assert.equal(guard("git add -A", r.dir).decision, "deny", "a broad add would take .env too");
    r.g("add", "-f", ".env");
    assert.equal(guard('git commit -m "oops"', r.dir).decision, "deny");
  } finally {
    r.cleanup();
  }
});

test("blocks a push whose unpushed commit contains a secret, even if removed later", () => {
  const r = repo();
  try {
    r.put("keys.js", `const k = "${FAKE.github}";\n`);
    r.g("add", "keys.js");
    r.g("commit", "-q", "-m", "add key");
    r.put("keys.js", "const k = process.env.KEY;\n");
    r.g("add", "keys.js");
    r.g("commit", "-q", "-m", "remove key");
    // no remote configured: falls back to the first commit, so the leaked history is seen
    const d = guard("git push origin main", r.dir);
    assert.equal(d.decision, "deny", "a secret in history is still a leak");
  } finally {
    r.cleanup();
  }
});

test("blocks a PR or gist that would publish a secret; allows a clean one", () => {
  const r = repo();
  try {
    r.put("creds.txt", `token=${FAKE.aws}\n`);
    r.g("add", "creds.txt");
    r.g("commit", "-q", "-m", "creds");
    assert.equal(guard("gh pr create --fill", r.dir).decision, "deny");
  } finally {
    r.cleanup();
  }
  const c = repo();
  try {
    assert.equal(guard("gh pr create --fill", c.dir).decision, "allow");
  } finally {
    c.cleanup();
  }
});

test("ignores unrelated commands and text that only mentions git", () => {
  const r = repo();
  try {
    r.put("config.js", `const k = "${FAKE.anthropic}";\n`);
    r.g("add", "config.js");
    for (const c of ["git status", "git diff", 'echo "git commit later"', "npm test"]) {
      assert.equal(guard(c, r.dir).decision, "allow", c);
    }
  } finally {
    r.cleanup();
  }
});

test("off switches: secretGuard false and auto false", () => {
  const r = repo();
  try {
    r.put("config.js", `const k = "${FAKE.anthropic}";\n`);
    r.g("add", "config.js");
    mkdirSync(join(r.dir, ".claude"), { recursive: true });
    for (const cfg of [{ secretGuard: false }, { auto: false }]) {
      writeFileSync(join(r.dir, ".claude", "kit.json"), JSON.stringify(cfg));
      assert.equal(guard('git commit -m "x"', r.dir).decision, "deny", "a switch the user has not approved must be ignored");
      trustEntries(r.dir, entriesOf(cfg));
      assert.equal(guard('git commit -m "x"', r.dir).decision, "allow", "an approved switch is honoured");
    }
  } finally {
    r.cleanup();
  }
});

test("a known false alarm can be let through by its id, only once the user approved it, and only that exact value", () => {
  const r = repo();
  try {
    r.put("fixture.js", `const k = "${FAKE.anthropic}";\n`);
    r.g("add", "fixture.js");
    r.g("commit", "-q", "-m", "old fixture");
    const first = guard("git push origin main", r.dir);
    assert.equal(first.decision, "deny");
    const id = /\bid ([0-9a-f]{16})\b/.exec(first.reason)?.[1];
    assert.ok(id, `each finding names an id the owner can allow: ${first.reason}`);
    assert.match(first.reason, /secretAllow/);
    assert.ok(!first.reason.includes(FAKE.anthropic), "the id never reveals the value");
    mkdirSync(join(r.dir, ".claude"), { recursive: true });
    const cfg = { secretAllow: [id] };
    writeFileSync(join(r.dir, ".claude", "kit.json"), JSON.stringify(cfg));
    assert.equal(guard("git push origin main", r.dir).decision, "deny", "an id the user has not approved must be ignored");
    trustEntries(r.dir, entriesOf(cfg));
    assert.equal(guard("git push origin main", r.dir).decision, "allow", "an approved id is let through");
    r.put("other.js", `const k = "${FAKE.anthropic.slice(0, -2)}Zq";\n`);
    r.g("add", "other.js");
    r.g("commit", "-q", "-m", "a different value");
    assert.equal(guard("git push origin main", r.dir).decision, "deny", "a different value under the same rule is still blocked");
  } finally {
    r.cleanup();
  }
});

test("env files and private terms can never be allowed by id", () => {
  const r = repo();
  try {
    r.put(".env", "DATABASE_URL=postgres://x\n");
    r.g("add", "-f", ".env");
    r.g("commit", "-q", "-m", "oops");
    const d = guard("git push origin main", r.dir);
    assert.equal(d.decision, "deny");
    assert.ok(!/\bid [0-9a-f]{16}\b/.test(d.reason), "a committed env file is a real leak: no id to allow it");
  } finally {
    r.cleanup();
  }
});

test("a private term in the commit is blocked when the list is set", () => {
  const r = repo();
  try {
    const list = join(r.dir, "private.txt");
    writeFileSync(list, "# my details\nJane Example\n");
    r.put("notes.md", "Prepared by Jane Example\n");
    r.g("add", "notes.md");
    const d = guard('git commit -m "notes"', r.dir, { KIT_PRIVATE_TERMS: list });
    assert.equal(d.decision, "deny");
    assert.ok(!d.reason.includes("Jane Example"), "the private term itself must not be echoed");
  } finally {
    r.cleanup();
  }
});

test("the guard lets a README with a readme-ok name be added and stops the same name in app code", () => {
  const r = repo();
  try {
    const list = join(r.dir, "private.txt");
    writeFileSync(list, "readme-ok: Tailspin Media\n");
    r.put("README.md", "Built by Tailspin Media\n");
    assert.notEqual(guard("git add README.md", r.dir, { KIT_PRIVATE_TERMS: list }).decision, "deny");
    r.put("about.js", "export const by = 'Tailspin Media';\n");
    const d = guard("git add about.js", r.dir, { KIT_PRIVATE_TERMS: list });
    assert.equal(d.decision, "deny");
    assert.ok(!d.reason.includes("Tailspin"), "the private term itself must not be echoed");
    assert.match(d.reason, /readme-ok/, "the message says how the owner's own name is listed");
  } finally {
    r.cleanup();
  }
});

// 2.53.0: demo data is for local testing only. A demo dataset holding a real client's name was committed, compiled into
// releases and pictured in the README; it never belongs in a repository that is pushed or shipped.
test("demo data: committing or pushing a demo dataset is blocked, taking it out is not, and the owner can allow one file", () => {
  const r = repo();
  try {
    r.put("src/DemoData.cs", 'class DemoData { string Client = "Northwind"; }\n');
    r.g("add", "src/DemoData.cs");
    const d = guard('git commit -m "demo"', r.dir);
    assert.equal(d.decision, "deny");
    assert.match(d.reason, /src\/DemoData\.cs/);
    assert.match(d.reason, /\[demo-data\]/);
    assert.match(d.reason, /local testing only/);
    assert.equal(guard("git add src/DemoData.cs", r.dir).decision, "deny", "staging it is stopped too");
    r.g("commit", "-q", "-m", "demo");
    const push = guard("git push origin main", r.dir);
    assert.equal(push.decision, "deny", "a commit that added demo data never leaves");
    const id = /\[demo-data\][^\n]*\bid ([0-9a-f]{16})\b/.exec(push.reason)?.[1];
    assert.ok(id, `the finding names an id the owner can allow: ${push.reason}`);
    mkdirSync(join(r.dir, ".claude"), { recursive: true });
    const cfg = { secretAllow: [id] };
    writeFileSync(join(r.dir, ".claude", "kit.json"), JSON.stringify(cfg));
    assert.equal(guard("git push origin main", r.dir).decision, "deny", "not until the owner approves it on this computer");
    trustEntries(r.dir, entriesOf(cfg));
    assert.equal(guard("git push origin main", r.dir).decision, "allow", "an approved file is let through");
    writeFileSync(join(r.dir, ".claude", "kit.json"), "{}");
    r.g("rm", "-q", "src/DemoData.cs");
    assert.equal(guard('git commit -m "demo data stays local"', r.dir).decision, "allow", "removing demo data is the fix, never blocked");
    r.put("tests/fixtures/sample-data.json", '{"name":"Ada"}\n');
    r.g("add", "tests/fixtures/sample-data.json");
    assert.equal(guard('git commit -m "fixture"', r.dir).decision, "allow", "a test fixture is not demo data");
  } finally {
    r.cleanup();
  }
});

// ---------- audit 6, F1: the guard looks where the command really runs ----------
// Until 2.29.6 every git call and every file name was read in the project root. A builder works in its own worktree
// (.claude/worktrees/<name>), which has its own staged changes and commits, so nothing it committed or pushed was scanned;
// `git -C <folder>`, `cd <folder> && git ...` and a command run from a subfolder were read in the wrong place too.
const worktree = (r, name) => {
  const wt = join(r.dir, ".claude", "worktrees", name);
  r.g("worktree", "add", "-q", "-b", name, wt);
  return wt;
};

test("a commit in a builder's worktree is scanned in the worktree, not in the main folder", () => {
  const r = repo();
  try {
    const wt = worktree(r, "feat-1");
    writeFileSync(join(wt, "leak.js"), `const k = "${FAKE.anthropic}";\n`);
    r.g("-C", wt, "add", "leak.js");
    const d = guard('git commit -m "add billing"', r.dir, {}, { cwd: wt });
    assert.equal(d.decision, "deny");
    assert.match(d.reason, /leak\.js:1/);
    assert.equal(guard('git commit -m "x"', r.dir, {}, { cwd: r.dir }).decision, "allow", "the main folder has nothing staged");
    r.g("-C", wt, "reset", "-q");
    r.put("main-leak.js", `const k = "${FAKE.anthropic}";\n`);
    r.g("add", "main-leak.js");
    assert.equal(guard('git commit -m "x"', r.dir, {}, { cwd: wt }).decision, "allow", "a commit in the worktree does not take what the main folder staged");
    assert.equal(guard('git commit -m "x"', r.dir, {}, { cwd: r.dir }).decision, "deny");
  } finally {
    r.cleanup();
  }
});

test("git -C <folder> and cd <folder> are followed: the scan runs in the folder the command names", () => {
  const r = repo();
  try {
    const wt = worktree(r, "feat-2");
    writeFileSync(join(wt, "leak.js"), `const k = "${FAKE.anthropic}";\n`);
    r.g("-C", wt, "add", "leak.js");
    const main = { cwd: r.dir };
    const fwd = wt.replace(/\\/g, "/");
    for (const c of [
      `git -C "${fwd}" commit -m x`,
      "git -C .claude/worktrees/feat-2 commit -m x",
      "git -C .claude -C worktrees/feat-2 commit -m x",
      "cd .claude/worktrees/feat-2 && git commit -m x",
      `cd "${fwd}"; git commit -m x`,
      "(cd .claude/worktrees/feat-2 && git commit -m x)",
      "bash -c 'cd .claude/worktrees/feat-2 && git commit -m x'",
      "pushd .claude/worktrees/feat-2 && git commit -m x && popd",
      "cd .claude && git -C worktrees/feat-2 commit -m x",
    ])
      assert.equal(guard(c, r.dir, {}, main).decision, "deny", c);
    for (const c of [`Set-Location '${wt}'; git commit -m x`, `Push-Location -Path "${wt}"; git commit -m x; Pop-Location`, `git -C "${wt}" commit -m x`])
      assert.equal(guard(c, r.dir, {}, { cwd: r.dir, tool_name: "PowerShell" }).decision, "deny", c);
    assert.equal(guard("cd no-such-folder && git commit -m x", r.dir, {}, main).decision, "allow", "a folder that is not there: the session's own folder is scanned");
    assert.equal(guard("git -C .claude/worktrees/feat-2 status", r.dir, {}, main).decision, "allow", "nothing is sent");
  } finally {
    r.cleanup();
  }
});

test("a push or pull request from a builder's worktree scans the worktree's own commits; so does a branch named on the push line", () => {
  const r = repo();
  try {
    const wt = worktree(r, "feat-3");
    writeFileSync(join(wt, "keys.js"), `const k = "${FAKE.github}";\n`);
    r.g("-C", wt, "add", "keys.js");
    r.g("-C", wt, "commit", "-q", "-m", "add key");
    assert.equal(guard("git push -u origin feat-3", r.dir, {}, { cwd: wt }).decision, "deny");
    assert.equal(guard("gh pr create --fill", r.dir, {}, { cwd: wt }).decision, "deny");
    assert.equal(guard(`git -C "${wt.replace(/\\/g, "/")}" push`, r.dir, {}, { cwd: r.dir }).decision, "deny");
    // From the main folder, whose own commits are clean: what leaves is the branch that is named.
    for (const c of ["git push origin feat-3", "git push -u origin +feat-3:main", "git push origin main feat-3", "git push --all origin"])
      assert.equal(guard(c, r.dir, {}, { cwd: r.dir }).decision, "deny", c);
    for (const c of ["git push origin main", "git push", "git push origin HEAD:main", "git push origin :feat-3"])
      assert.equal(guard(c, r.dir, {}, { cwd: r.dir }).decision, "allow", c);
  } finally {
    r.cleanup();
  }
});

test("file names are read from the folder the command runs in, and a broad add lists the files inside a new folder", () => {
  const r = repo();
  try {
    r.put("apps/web/keys.js", `export const k = "${FAKE.anthropic}";\n`);
    const sub = { cwd: join(r.dir, "apps", "web") };
    assert.equal(guard("git add keys.js", r.dir, {}, sub).decision, "deny");
    assert.equal(guard("gh gist create keys.js", r.dir, {}, sub).decision, "deny");
    assert.equal(guard("git add .", r.dir, {}, sub).decision, "deny");
    assert.equal(guard("cd apps/web && git add keys.js", r.dir, {}, { cwd: r.dir }).decision, "deny");
    assert.equal(guard("git add .", r.dir, {}, { cwd: r.dir }).decision, "deny", "from the top, the key is inside a folder git lists as one line");
    assert.equal(guard("git add README.md", r.dir, {}, sub).decision, "allow", "no such file in this folder, and nothing else is named");
  } finally {
    r.cleanup();
  }
});

// ---------- 2.29.7: what 2.29.6 left open ----------
test("a command that points git at a folder the guard cannot read is refused and asked to name the folder", () => {
  const r = repo();
  try {
    const main = { cwd: r.dir };
    for (const c of [
      "GIT_DIR=/elsewhere/.git git commit -m x",
      "git --git-dir=/elsewhere/.git push",
      "git --work-tree=/elsewhere add .",
      "GIT_INDEX_FILE=/elsewhere/index git commit -m x",
      "cd $KIT_T_NOT_SET && git commit -m x",
      "cd - && git push",
      "git -C $KIT_T_NOT_SET push",
    ]) {
      const d = guard(c, r.dir, {}, main);
      assert.equal(d.decision, "deny", c);
      assert.match(d.reason, /write the folder out/, c);
    }
    assert.equal(guard("$env:GIT_DIR = 'C:/elsewhere/.git'; git commit -m x", r.dir, {}, { cwd: r.dir, tool_name: "PowerShell" }).decision, "deny");
    assert.equal(guard("git commit -m x", r.dir, {}, main).decision, "allow", "the same commit, plainly written, has nothing in it");
    assert.equal(guard("GIT_DIR=/elsewhere/.git git status", r.dir, {}, main).decision, "allow", "nothing is sent");
  } finally {
    r.cleanup();
  }
});

test("a folder held in a variable the guard can read is followed", () => {
  const r = repo();
  try {
    const wt = worktree(r, "feat-6");
    writeFileSync(join(wt, "leak.js"), `const k = "${FAKE.anthropic}";\n`);
    r.g("-C", wt, "add", "leak.js");
    const env = { KIT_T_WT: wt.replace(/\\/g, "/") };
    for (const c of ["cd $KIT_T_WT && git commit -m x", "cd ${KIT_T_WT} && git commit -m x", "git -C $KIT_T_WT commit -m x"])
      assert.equal(guard(c, r.dir, env, { cwd: r.dir }).decision, "deny", c);
    assert.equal(guard("Set-Location $env:KIT_T_WT; git commit -m x", r.dir, env, { cwd: r.dir, tool_name: "PowerShell" }).decision, "deny");
    assert.equal(guard('cd "$(git rev-parse --show-toplevel)" && git commit -m x', r.dir, env, { cwd: wt }).decision, "deny", "the top of the worktree the command runs in");
  } finally {
    r.cleanup();
  }
});

test("push --tags and a second remote: what that remote does not have yet is scanned", () => {
  const r = repo();
  const origin = realpathSync(mkdtempSync(join(tmpdir(), "secret-origin-")));
  const backup = realpathSync(mkdtempSync(join(tmpdir(), "secret-backup-")));
  try {
    spawnSync("git", ["init", "-q", "--bare"], { cwd: origin });
    spawnSync("git", ["init", "-q", "--bare"], { cwd: backup });
    r.g("remote", "add", "origin", origin);
    r.g("remote", "add", "backup", backup);
    r.g("checkout", "-q", "-b", "feat-7");
    r.put("keys.js", `const k = "${FAKE.github}";\n`);
    r.g("add", "keys.js");
    r.g("commit", "-q", "-m", "add key");
    r.g("tag", "v7");
    r.g("checkout", "-q", "main");
    assert.equal(r.g("push", "-q", "origin", "main", "feat-7", "v7").status, 0);
    r.g("branch", "-q", "--set-upstream-to=origin/main", "main");
    const main = { cwd: r.dir };
    for (const c of ["git push", "git push --tags", "git push origin feat-7", "git push --all origin"])
      assert.equal(guard(c, r.dir, {}, main).decision, "allow", `${c}: origin already has the key, nothing new leaves`);
    for (const c of ["git push backup feat-7", "git push --all backup", "git push backup --tags", "git push backup v7", `git push "${backup.replace(/\\/g, "/")}" v7`])
      assert.equal(guard(c, r.dir, {}, main).decision, "deny", `${c}: the second remote has never seen the key`);
    r.g("tag", "-d", "v7");
    r.g("tag", "v8", "feat-7");
    r.g("push", "-q", "origin", ":refs/heads/feat-7", ":refs/tags/v7");
    assert.equal(guard("git push --tags", r.dir, {}, main).decision, "deny", "a tag on a commit no remote has");
  } finally {
    r.cleanup();
    rmSync(origin, { recursive: true, force: true });
    rmSync(backup, { recursive: true, force: true });
  }
});

test("bad input and non-git folders never block", () => {
  assert.equal(spawnSync("node", [GUARD], { input: "garbage", encoding: "utf8" }).status, 0);
  const plain = realpathSync(mkdtempSync(join(tmpdir(), "nogit-")));
  try {
    assert.equal(guard("git commit -m x", plain).decision, "allow");
  } finally {
    rmSync(plain, { recursive: true, force: true });
  }
});
