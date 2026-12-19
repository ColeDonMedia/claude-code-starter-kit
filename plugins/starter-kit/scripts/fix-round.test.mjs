// Tests for fix-round.mjs: after a failed review, wake the same builder or start a fresh one?
// Run: node --test plugins/starter-kit/scripts/fix-round.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decide, fixRound } from "./fix-round.mjs";
import { setFields } from "./build-state.mjs";
import { record } from "./flight-lib.mjs";

const data = mkdtempSync(join(tmpdir(), "fixround-data-"));
const logs = mkdtempSync(join(tmpdir(), "fixround-logs-"));
process.env.KIT_DATA_DIR = data;
process.env.STARTER_KIT_FLIGHT_DIR = logs;
test.after(() => [data, logs].forEach((d) => rmSync(d, { recursive: true, force: true })));

test("a builder holding a lot of context whose cache has expired is replaced; anything else is woken as before", () => {
  assert.equal(decide({ context: 145000, idleMin: 23 }).pick, "FRESH");
  assert.equal(decide({ context: 80000, idleMin: 5 }).pick, "FRESH");
  assert.equal(decide({ context: 79999, idleMin: 23 }).pick, "RESUME"); // small: what it already knows is worth more than it costs
  assert.equal(decide({ context: 145000, idleMin: 4 }).pick, "RESUME"); // cache still warm
  assert.equal(decide({ context: null, idleMin: 23 }).pick, "RESUME"); // nothing recorded: no guessing
  assert.equal(decide({ context: 145000, idleMin: null }).pick, "RESUME");
  assert.match(decide({ context: 145000, idleMin: 23 }).why, /145,000 tokens.*23 minutes/);
});

function project() {
  const dir = mkdtempSync(join(tmpdir(), "fixround-"));
  const git = (...a) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  writeFileSync(join(dir, "a.js"), "export const a = 1;\n");
  git("add", "a.js");
  git("commit", "-q", "-m", "start");
  const base = git("rev-parse", "HEAD").stdout.trim();
  git("checkout", "-q", "-b", "feat/tags");
  writeFileSync(join(dir, "tags.js"), "export const tags = [];\n");
  git("add", "tags.js");
  git("commit", "-q", "-m", "Add tags to a deal");
  setFields(dir, ["item=Tags on deals", "stage=review", "round=2", `main=${base}`, `base=${base}`, "branch=feat/tags", `worktree=${dir}`, "builder=sonnet"]);
  return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const use = (dir, agent, aid, end, minutesAgo, now) => record(dir, { t: new Date(now - minutesAgo * 60000).toISOString(), ev: "use", agent, aid, end, peak: end, turns: 90 });

test("FRESH prints a brief a new builder can work from: where, what exists, and where the findings and hand-back go", () => {
  const p = project();
  try {
    const now = Date.now() + 3600000; // an hour on, so the state's own start time is before every line
    use(p.dir, "starter-kit:reviewer", "r1", 30000, 1, now); // a reviewer finishing later is not the builder
    use(p.dir, "starter-kit:implementer", "b1", 151000, 31, now);
    const r = fixRound(p.dir, { now });
    assert.equal(r.pick, "FRESH");
    const out = r.lines.join("\n");
    assert.match(out, /^FRESH BUILDER/);
    assert.match(out, /FOLLOW-UP ROUND 2/);
    assert.ok(out.includes(p.dir) && out.includes("feat/tags"));
    assert.match(out, /Add tags to a deal/); // what the first builder committed
    assert.match(out, /tags\.js/); // the files it changed
    assert.match(out, /already installed/);
    assert.match(out, /<PASTE every BLOCKS finding/);
    assert.match(out, /<PASTE the first builder's hand-back/);
    assert.match(out, /model.*sonnet/);
  } finally {
    p.done();
  }
});

test("RESUME says why, and the command line prints the same answer", () => {
  const p = project();
  try {
    const now = Date.now() + 3600000;
    use(p.dir, "starter-kit:implementer", "b1", 42000, 31, now);
    const r = fixRound(p.dir, { now });
    assert.equal(r.pick, "RESUME");
    assert.match(r.lines[0], /^RESUME: message the same builder/);
    assert.match(r.lines[0], /42,000/);
    const cli = spawnSync(process.execPath, [fileURLToPath(new URL("./fix-round.mjs", import.meta.url)), "--project", p.dir], { encoding: "utf8", env: { ...process.env } });
    assert.equal(cli.status, 0);
    assert.match(cli.stdout, /^RESUME: message the same builder/);
  } finally {
    p.done();
  }
});

// 2.48.0: fix-round printed RESUME at any round, so "do what it prints" woke the builder past the hard stop at round 6.
test("from round 6 on, without the owner's go-ahead, it prints STOP and how to ask the owner, not RESUME or a brief", () => {
  const p = project();
  try {
    const now = Date.now() + 3600000;
    use(p.dir, "starter-kit:implementer", "b1", 151000, 31, now);
    setFields(p.dir, ["round=6"]);
    const r = fixRound(p.dir, { now });
    assert.equal(r.pick, "STOP");
    assert.match(r.lines[0], /^STOP: /);
    assert.match(r.lines.join("\n"), /owner/i);
    assert.match(r.lines.join("\n"), /worth-it\.mjs/);
    assert.doesNotMatch(r.lines.join("\n"), /RESUME|FRESH BUILDER|<PASTE/);
    const cli = spawnSync(process.execPath, [fileURLToPath(new URL("./fix-round.mjs", import.meta.url)), "--project", p.dir], { encoding: "utf8", env: { ...process.env } });
    assert.match(cli.stdout, /^STOP: /);
    setFields(p.dir, ["ownerRound=6"]);
    assert.equal(fixRound(p.dir, { now }).pick, "FRESH", "with the owner's KEEP GOING for round 6 the usual answer comes back");
  } finally {
    p.done();
  }
});

test("a builder from an earlier item is not counted, and no build state means RESUME", () => {
  const p = project();
  try {
    const now = Date.now() + 3600000;
    record(p.dir, { t: new Date(Date.now() - 86400000).toISOString(), ev: "use", agent: "starter-kit:implementer", aid: "old", end: 190000, peak: 190000 });
    assert.equal(fixRound(p.dir, { now }).pick, "RESUME");
    assert.equal(fixRound(mkdtempSync(join(tmpdir(), "fixround-none-")), { now }).pick, "RESUME");
  } finally {
    p.done();
  }
});
