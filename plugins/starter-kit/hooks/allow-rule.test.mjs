// The allow rules for the kit's own scripts (2.29.12, run audit RA-7). Setup wrote a rule that named the kit's version folder,
// so the first update made every kit script ask for permission again, in every project. The rules are now built without the
// version, the doctor names an old one, and the session note says so once per version.
// Run: node --test plugins/starter-kit/hooks/allow-rule.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { diagnose, kitAllowRules, staleAllowRules } from "../scripts/doctor.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DOCTOR = join(HERE, "..", "scripts", "doctor.mjs");
const SESSION = join(HERE, "session-start.mjs");
const temps = [];
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tmp = (p) => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), p)));
  temps.push(d);
  return d;
};
// Where an installed kit lives: <cache>/<marketplace>/<plugin>/<version>. The paths are made up; nothing is read from them.
const WIN = "C:\\Users\\someone\\.claude\\plugins\\cache\\some-market\\starter-kit";
const NIX = "/home/someone/.claude/plugins/cache/some-market/starter-kit";

function project(allow, local) {
  const dir = tmp("allow-proj-");
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(join(dir, "package.json"), "{}");
  writeFileSync(join(dir, "CLAUDE.md"), "<!-- starter-kit:managed -->\n# Project\nSTARTER KIT WORKFLOWS\n");
  if (allow) writeFileSync(join(dir, ".claude", "settings.json"), JSON.stringify({ permissions: { allow } }));
  if (local) writeFileSync(join(dir, ".claude", "settings.local.json"), JSON.stringify({ permissions: { allow: local } }));
  return dir;
}

test("the rules name the kit's folder without its version, one per way of writing the path", () => {
  const win = kitAllowRules(`${WIN}\\2.29.4`, "win32");
  for (const r of win) {
    assert.doesNotMatch(r, /2\.29\.4/, "a version in the rule is what broke");
    assert.match(r, /^(Bash|PowerShell)\(node "[^"]+\*\)$/, r);
    assert.doesNotMatch(r, /\\\*\)$/, "a backslash right before the star could be read as an escaped star");
  }
  assert.deepEqual(win, [
    `Bash(node "${WIN}*)`,
    'Bash(node "C:/Users/someone/.claude/plugins/cache/some-market/starter-kit/*)',
    'Bash(node "/c/Users/someone/.claude/plugins/cache/some-market/starter-kit/*)',
    `PowerShell(node "${WIN}*)`,
    'PowerShell(node "C:/Users/someone/.claude/plugins/cache/some-market/starter-kit/*)',
  ]);
  assert.deepEqual(kitAllowRules(`${WIN}\\2.29.4\\`, "win32"), win, "a trailing separator changes nothing");
  assert.deepEqual(kitAllowRules(`${NIX}/2.30.0`, "linux"), [`Bash(node "${NIX}/*)`]);
  assert.deepEqual(kitAllowRules(`${NIX}/2.30.0`, "darwin"), [`Bash(node "${NIX}/*)`]);
  // a plain clone has no version folder: the rule names the plugin's own folder
  assert.deepEqual(kitAllowRules("/work/kit/plugins/starter-kit", "linux"), ['Bash(node "/work/kit/plugins/starter-kit/*)']);
  // never a rule for every command, for every node script, or for anything but node
  for (const r of [...win, ...kitAllowRules(`${NIX}/2.30.0`, "linux")]) assert.ok(r.length > 40 && /starter-kit/.test(r) && !/\(\*\)|node \*|node "\*/.test(r), r);
});

test("doctor --allow-rule prints each rule as one JSON string, ready to paste, and checks nothing else", () => {
  const r = spawnSync(process.execPath, [DOCTOR, "--allow-rule"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const printed = r.stdout.split("\n").filter((l) => l.startsWith('"')).map((l) => JSON.parse(l));
  assert.deepEqual(printed, kitAllowRules(), "the rules for this copy of the kit");
  assert.ok(printed.length >= 1);
  assert.match(r.stdout, /permissions\.allow/, "says where they go");
  assert.doesNotMatch(r.stdout, /Guards \(|Node\.js/, "it is not a health check");
});

test("an allow rule that names a version folder is found in either settings file, however the path is written", () => {
  const old = [`Bash(node "${WIN}\\2.29.4/scripts/*":*)`, "Bash(git status:*)", "Bash(npm test:*)"];
  const s = staleAllowRules(project(old, ['PowerShell(node "c:/users/someone/.claude/plugins/cache/some-market/starter-kit/2.27.0/scripts/doctor.mjs":*)']), `${WIN}\\2.30.0`);
  assert.equal(s.running, "2.30.0");
  assert.deepEqual(s.versions.sort(), ["2.27.0", "2.29.4"]);
  assert.equal(s.rules.length, 2);
  assert.equal(s.fresh, false);
  // the new rules beside an old one: nothing will ask, so nothing is stale-and-unfixed
  const mixed = staleAllowRules(project([...old, ...kitAllowRules(`${WIN}\\2.30.0`, "win32")]), `${WIN}\\2.30.0`);
  assert.equal(mixed.fresh, true);
  assert.equal(mixed.rules.length, 1);
  // only the new rules, no settings at all, another plugin's versioned folder, a plain clone: nothing found
  assert.equal(staleAllowRules(project(kitAllowRules(`${NIX}/2.30.0`, "linux")), `${NIX}/2.30.0`).rules.length, 0);
  assert.equal(staleAllowRules(project(), `${NIX}/2.30.0`).rules.length, 0);
  assert.equal(staleAllowRules(project(['Bash(node "/home/someone/.claude/plugins/cache/some-market/other-plugin/1.2.3/run.mjs":*)']), `${NIX}/2.30.0`).rules.length, 0);
  assert.equal(staleAllowRules(project(old), "/work/kit/plugins/starter-kit").rules.length, 0, "a clone has no version folder to compare with");
  // a settings file that is not JSON, or whose allow list is not a list, is skipped
  const bad = project();
  writeFileSync(join(bad, ".claude", "settings.json"), "{ not json");
  writeFileSync(join(bad, ".claude", "settings.local.json"), JSON.stringify({ permissions: { allow: "Bash(*)" } }));
  assert.equal(staleAllowRules(bad, `${NIX}/2.30.0`).rules.length, 0);
});

test("the doctor notes an allow rule that will stop matching, without calling the project unhealthy", async () => {
  const data = tmp("allow-data-");
  const saved = { ...process.env };
  Object.assign(process.env, { KIT_DATA_DIR: data, STARTER_KIT_FLIGHT_DIR: join(data, "flight") });
  try {
    const dir = project([`Bash(node "${NIX}/2.29.4/scripts/*":*)`]);
    Object.assign(process.env, { CLAUDE_PROJECT_DIR: dir });
    const r = await diagnose(dir, `${NIX}/2.29.4`);
    const note = r.checks.find((c) => c.name === "Allow rules");
    assert.ok(note, JSON.stringify(r.checks.map((c) => c.name)));
    assert.equal(note.ok, null, "a note, not a problem: the rule matches today");
    assert.match(note.detail, /2\.29\.4/);
    assert.match(note.detail, /--allow-rule/);
    assert.equal(r.healthy, true, JSON.stringify(r.checks.filter((c) => c.ok === false)));
    const clean = project(kitAllowRules(`${NIX}/2.29.4`, "linux"));
    Object.assign(process.env, { CLAUDE_PROJECT_DIR: clean });
    assert.ok(!(await diagnose(clean, `${NIX}/2.29.4`)).checks.some((c) => c.name === "Allow rules"), "nothing to say about the new rules");
  } finally {
    process.env = saved;
  }
});

test("the session note says once per version that the old rule stopped matching, and asks the owner before changing it", () => {
  const data = tmp("allow-data-");
  const note = (dir, root) => {
    const r = spawnSync(process.execPath, [SESSION], { input: JSON.stringify({ cwd: dir, source: "startup" }), encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: dir, KIT_DATA_DIR: data, STARTER_KIT_FLIGHT_DIR: join(data, "flight"), CLAUDE_PLUGIN_ROOT: root } });
    return JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  };
  const old = [`Bash(node "${NIX}/2.29.4/scripts/*":*)`];
  const dir = project(old);
  assert.doesNotMatch(note(dir, `${NIX}/2.29.4`), /ALLOW RULES/, "the rule still matches the version that runs");
  const first = note(dir, `${NIX}/2.30.0`);
  assert.match(first, /ALLOW RULES: [^\n]*2\.29\.4[^\n]*2\.30\.0/);
  assert.match(first, /doctor\.mjs" --allow-rule/);
  assert.match(first, /[Aa]sk the owner/, "permission rules are the owner's to change");
  assert.doesNotMatch(note(dir, `${NIX}/2.30.0`), /ALLOW RULES/, "said once per version, not every session");
  assert.match(note(dir, `${NIX}/2.31.0`), /ALLOW RULES/, "the next version says it again");
  assert.doesNotMatch(note(project([...old, ...kitAllowRules(`${NIX}/2.30.0`, "linux")]), `${NIX}/2.30.0`), /ALLOW RULES/, "the new rules are there: nothing asks");
  assert.doesNotMatch(note(project(), `${NIX}/2.30.0`), /ALLOW RULES/);
  assert.doesNotMatch(note(dir, ""), /ALLOW RULES/, "outside a real hook run there is nothing to compare");
});
