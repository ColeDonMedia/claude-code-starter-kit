// Tests for perf-budget.mjs and disk-free.mjs. Run: node --test plugins/starter-kit/scripts/perf-budget.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { measure, judge } from "./perf-budget.mjs";
import { freeMb } from "./disk-free.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PERF = join(HERE, "perf-budget.mjs");
const DISK = join(HERE, "disk-free.mjs");
const BUDGET = { js: 300, css: 100, image: 500, total: 2000 };

function build(files) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "perf-")));
  for (const [rel, bytes] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, bytes);
  }
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
const text = (kb) => Buffer.from("const a = 1;\n".repeat(Math.ceil((kb * 1024) / 13)));

test("a small build is within budget", () => {
  const b = build({ "app.js": text(50), "style.css": text(5), "logo.svg": Buffer.from("<svg/>") });
  try {
    assert.deepEqual(judge(measure(b.dir), BUDGET), []);
  } finally {
    b.cleanup();
  }
});

test("compressed size is what counts: repetitive code is cheap, random data is not", () => {
  const b = build({ "repeat.js": text(900), "random.js": randomBytes(400 * 1024) });
  try {
    const m = measure(b.dir);
    const rep = m.files.find((f) => f.file === "repeat.js").kb;
    const rnd = m.files.find((f) => f.file === "random.js").kb;
    assert.ok(rep < 50, `repetitive 900 KB file should compress small, got ${rep}`);
    assert.ok(rnd > 390, `random 400 KB file stays big, got ${rnd}`);
    assert.match(judge(m, BUDGET).join("\n"), /JavaScript is \d+ KB compressed/);
  } finally {
    b.cleanup();
  }
});

test("source maps and node_modules are ignored; big single images and big CSS are flagged", () => {
  const b = build({ "app.js": text(10), "app.js.map": randomBytes(900 * 1024), "node_modules/x/index.js": randomBytes(900 * 1024), "hero.png": randomBytes(700 * 1024), "main.css": randomBytes(150 * 1024) });
  try {
    const m = measure(b.dir);
    assert.ok(!m.files.some((f) => f.file.endsWith(".map") || f.file.includes("node_modules")));
    const p = judge(m, BUDGET).join("\n");
    assert.match(p, /Image hero\.png is 7\d\d KB/);
    assert.match(p, /CSS is 1\d\d KB/);
  } finally {
    b.cleanup();
  }
});

// Games ship 3D models and sound: they are measured and get their own budgets (each model file, all audio together), but stay
// out of the first-load total, so a site with one audio file is not suddenly over a budget it used to meet.
test("3D models and audio are measured with their own budgets, outside the first-load total", () => {
  const b = build({ "app.js": text(10), "assets/ship.glb": randomBytes(6000 * 1024), "assets/level.gltf": text(40), "assets/level.bin": randomBytes(100 * 1024), "assets/tex.ktx2": randomBytes(50 * 1024), "music/theme.ogg": randomBytes(7000 * 1024), "sfx/hit.wav": randomBytes(4000 * 1024) });
  try {
    const m = measure(b.dir);
    assert.deepEqual(m.files.filter((f) => f.kind === "model").map((f) => f.file).sort(), ["assets/level.bin", "assets/level.gltf", "assets/ship.glb", "assets/tex.ktx2"]);
    assert.deepEqual(m.files.filter((f) => f.kind === "audio").map((f) => f.file).sort(), ["music/theme.ogg", "sfx/hit.wav"]);
    assert.ok(m.model > 6100 && m.audio > 10900, `model ${m.model}, audio ${m.audio}`);
    assert.ok(m.total < 50, `models and audio stay out of the first-load total, got ${m.total}`);
    assert.ok(m.files.find((f) => f.file === "assets/level.gltf").kb < 10, ".gltf is JSON, measured compressed");
    const p = judge(m, { ...BUDGET, model: 5000, audio: 10000 }).join("\n");
    assert.match(p, /3D model assets\/ship\.glb is 6\d\d\d KB/);
    assert.match(p, /Audio is 1\d\d\d\d KB/);
    assert.doesNotMatch(p, /level\.bin/);
    assert.deepEqual(judge(m, BUDGET), [], "no model or audio budget given: none applied");
    const r = spawnSync("node", [PERF, "--dir", b.dir], { encoding: "utf8" });
    assert.equal(r.status, 1, "the command line applies the default model and audio budgets");
    assert.match(r.stdout, /models 6\d\d\d KB, audio 1\d\d\d\d KB/);
    assert.equal(spawnSync("node", [PERF, "--dir", b.dir, "--max-model-kb", "8000", "--max-audio-kb", "20000"], { encoding: "utf8" }).status, 0);
  } finally {
    b.cleanup();
  }
});

test("the command line exits 1 over budget with the biggest files named, 0 within, and honest errors otherwise", () => {
  const over = build({ "big.js": randomBytes(400 * 1024) });
  const ok = build({ "a.js": text(20) });
  try {
    const r = spawnSync("node", [PERF, "--dir", over.dir], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /OVER BUDGET/);
    assert.match(r.stdout, /Biggest files: big\.js/);
    assert.equal(spawnSync("node", [PERF, "--dir", ok.dir], { encoding: "utf8" }).status, 0);
    assert.equal(spawnSync("node", [PERF, "--dir", ok.dir, "--max-js-kb", "0"], { encoding: "utf8" }).status, 1, "budgets are adjustable");
    assert.match(spawnSync("node", [PERF, "--dir", join(ok.dir, "missing")], { encoding: "utf8" }).stdout, /Build the project first/);
    assert.equal(spawnSync("node", [PERF], { encoding: "utf8" }).status, 64);
  } finally {
    over.cleanup();
    ok.cleanup();
  }
});

test("disk-free reports real free space and compares it with what is needed", () => {
  assert.ok(freeMb(tmpdir()) > 0);
  const ok = spawnSync("node", [DISK, "--path", tmpdir(), "--need-mb", "1"], { encoding: "utf8" });
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /^OK: \d+ MB free/);
  const low = spawnSync("node", [DISK, "--path", tmpdir(), "--need-mb", "999999999"], { encoding: "utf8" });
  assert.equal(low.status, 1);
  assert.match(low.stdout, /NOT ENOUGH/);
});

test("a limit that is not a number is refused with a plain message, never read as 'Within budget'", () => {
  const ok = build({ "a.js": text(20) });
  try {
    for (const bad of ["1kb", "abc", "", "-5", "NaN"]) {
      const r = spawnSync("node", [PERF, "--dir", ok.dir, "--max-js-kb", bad], { encoding: "utf8" });
      assert.equal(r.status, 64, `${JSON.stringify(bad)}: ${r.stdout}${r.stderr}`);
      assert.doesNotMatch(r.stdout, /Within budget/);
      assert.match(`${r.stdout}${r.stderr}`, /--max-js-kb must be a number/);
    }
    const last = spawnSync("node", [PERF, "--dir", ok.dir, "--max-css-kb"], { encoding: "utf8" });
    assert.equal(last.status, 64, "a limit flag with nothing after it");
  } finally {
    ok.cleanup();
  }
});
