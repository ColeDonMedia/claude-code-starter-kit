// Round 8 (2.27.0): holes named by the research on what vibe-coded apps ship with. Every case here got through before this release:
// Claude's own Read and Grep tools could open a key file that every shell command was asked about (an agent once found a
// full-access token in an unrelated file and deleted a production database with it), and the secret guard let a commit or push
// through when git could not show it what was leaving.
// Run: node --test plugins/starter-kit/hooks/research-gaps.test.mjs (and again with KIT_VIA_GATE=1).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hookPath } from "../scripts/test-via-gate.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA = realpathSync(mkdtempSync(join(tmpdir(), "research-data-")));
const temps = [DATA];
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const g = (dir, ...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: dir, encoding: "utf8" });

function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "research-")));
  temps.push(dir);
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src", "app.js"), "export const a = 1;\n");
  writeFileSync(join(dir, "CLAUDE.md"), "<!-- starter-kit:managed -->\n");
  g(dir, "init", "-q", "-b", "main");
  g(dir, "add", "-A");
  g(dir, "commit", "-q", "-m", "first");
  return dir;
}

function hook(file, dir, payload, env = {}) {
  const r = spawnSync(process.execPath, [hookPath(HERE, file)], {
    input: JSON.stringify({ cwd: dir, session_id: "s", hook_event_name: "PreToolUse", tool_use_id: "t", ...payload }),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, KIT_DATA_DIR: DATA, STARTER_KIT_FLIGHT_DIR: DATA, ...env },
  });
  let decision = r.status === 2 ? "block" : "allow";
  try {
    decision = JSON.parse(r.stdout).hookSpecificOutput?.permissionDecision ?? decision;
  } catch {
    /* nothing printed */
  }
  return { decision, out: r.stdout + r.stderr };
}

test("setup's deny rules keep Claude's file tools out of key files anywhere in the project, at no cost per read", async () => {
  // Deny rules hold in every permission mode and Claude Code applies Read rules to Grep and Glob too (best effort, per its docs),
  // with no hook process per read. Until 2.27.0 they covered only the top folder's .env files, .pem and .key.
  const { CREDENTIAL_DENY } = await import("../scripts/doctor.mjs");
  for (const rule of ["Read(./**/.env)", "Read(./**/.env.*)", "Read(./**/*.tfstate)", "Read(./**/*service-account*.json)", "Read(./**/*.p12)", "Read(./**/*.pfx)"])
    assert.ok(CREDENTIAL_DENY.includes(rule), `${rule} is not in setup's list`);
  const pre = JSON.parse(readFileSync(join(HERE, "hooks.json"), "utf8")).hooks.PreToolUse;
  // No GUARD runs for reads: the deny rules do that work. The one Read hook (2.40.0, read-outline.mjs) saves context, guards nothing.
  assert.ok(!pre.some((g) => g.matcher.split("|").includes("Read") && g.hooks.some((h) => /gate\.mjs/.test(h.command))), "no guard process runs for reads");
});

test("the shell guard uses the one shared list of key files: a private key file asks", () => {
  const dir = project();
  const shell = (command) => hook("safety-guard.mjs", dir, { tool_name: "Bash", tool_input: { command } }).decision;
  assert.equal(shell("cat certs/server.pem"), "ask");
  assert.equal(shell("cat ~/.config/gcloud/application_default_credentials.json"), "ask");
  assert.equal(shell("cat .env.example"), "allow");
});

test("the pre-ship pass is not recorded while a key would reach the browser, a table is open, or a test was deleted", () => {
  const SHIP_MARK = join(HERE, "..", "scripts", "ship-mark.mjs");
  const mark = (dir) => spawnSync(process.execPath, [SHIP_MARK, "--project", dir], { encoding: "utf8", env: { ...process.env, KIT_DATA_DIR: DATA } });
  const commit = (dir, msg) => (g(dir, "add", "-A"), g(dir, "commit", "-q", "-m", msg));

  const keyDir = project();
  mkdirSync(join(keyDir, "src"), { recursive: true });
  writeFileSync(join(keyDir, "src", "pay.js"), "export const k = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;\n");
  commit(keyDir, "pay");
  assert.match(mark(keyDir).stdout, /NOT RECORDED[\s\S]*NEXT_PUBLIC_STRIPE_SECRET_KEY/);

  const dbDir = project();
  mkdirSync(join(dbDir, "supabase", "migrations"), { recursive: true });
  writeFileSync(join(dbDir, "supabase", "migrations", "1.sql"), "create table notes (id int, user_id uuid);\n");
  commit(dbDir, "notes");
  assert.match(mark(dbDir).stdout, /NOT RECORDED[\s\S]*row-level security/);

  const testDir = project();
  mkdirSync(join(testDir, "tests"), { recursive: true });
  writeFileSync(join(testDir, "tests", "a.test.js"), 'test("a", () => { expect(1).toBe(1); });\n');
  commit(testDir, "a test");
  g(testDir, "tag", "v1");
  g(testDir, "rm", "-q", "tests/a.test.js");
  commit(testDir, "drop it");
  assert.match(mark(testDir).stdout, /NOT RECORDED[\s\S]*tests\/a\.test\.js/);

  const clean = project();
  assert.match(mark(clean).stdout, /^RECORDED/m, "a clean project is still recorded");
});

test("the secret guard asks when git cannot show it what is about to leave", () => {
  const dir = project();
  writeFileSync(join(dir, "src", "b.js"), "export const b = 2;\n");
  g(dir, "add", "src/b.js");
  const ok = hook("secret-guard.mjs", dir, { tool_name: "Bash", tool_input: { command: 'git commit -m "b"' } });
  assert.equal(ok.decision, "allow", "a clean commit passes when git works");
  for (const command of ['git commit -m "b"', "git push origin main"]) {
    const r = hook("secret-guard.mjs", dir, { tool_name: "Bash", tool_input: { command } }, { KIT_TEST_GUARD_FAULT: "1" });
    assert.equal(r.decision, "ask", command);
    assert.match(r.out, /could not/i);
  }
});
