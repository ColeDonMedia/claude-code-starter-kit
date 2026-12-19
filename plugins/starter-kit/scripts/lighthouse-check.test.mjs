import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { LIGHTHOUSE, findChromium, lighthouseArgs, summarize } from "./lighthouse-check.mjs";

const SCRIPT = fileURLToPath(new URL("./lighthouse-check.mjs", import.meta.url));
const cat = (id, score, refs = []) => ({ id, title: id, score, auditRefs: refs.map((r) => ({ id: r })) });
const report = (scores, audits = {}) => ({
  categories: {
    performance: cat("performance", scores.performance, ["lcp"]),
    accessibility: cat("accessibility", scores.accessibility, ["color-contrast", "aria-x", "manual-a"]),
    "best-practices": cat("best-practices", scores["best-practices"], ["errors-in-console"]),
    seo: cat("seo", scores.seo, ["meta-description"]),
  },
  audits,
});
const fail = (title, score = 0, mode = "binary") => ({ title, score, scoreDisplayMode: mode });

test("good scores pass; performance below 90 is only a note, because /speed owns speed", () => {
  const r = summarize(report({ performance: 0.55, accessibility: 0.98, "best-practices": 1, seo: 0.92 }));
  assert.deepEqual(r.scores, { performance: 55, accessibility: 98, "best-practices": 100, seo: 92 });
  assert.equal(r.blocking.length, 0);
  assert.match(r.notes.join("\n"), /performance 55/i);
  assert.match(r.notes.join("\n"), /speed/i);
});

test("accessibility, best practices or SEO below 90 blocks, naming the failing audits", () => {
  const r = summarize(
    report(
      { performance: 0.95, accessibility: 0.82, "best-practices": 0.95, seo: 0.7 },
      {
        "color-contrast": fail("Background and foreground colors do not have enough contrast"),
        "aria-x": fail("Not applicable thing", null, "notApplicable"),
        "manual-a": fail("Check by hand", null, "manual"),
        "meta-description": fail("Document does not have a meta description"),
      },
    ),
  );
  const text = r.blocking.join("\n");
  assert.match(text, /accessibility 82/i);
  assert.match(text, /seo 70/i);
  assert.match(text, /enough contrast/);
  assert.match(text, /meta description/);
  assert.doesNotMatch(text, /Not applicable|Check by hand/);
  assert.doesNotMatch(text, /best-practices/);
});

test("a category Lighthouse could not score is a block, not a silent pass", () => {
  const r = summarize(report({ performance: 0.9, accessibility: null, "best-practices": 1, seo: 1 }));
  assert.match(r.blocking.join("\n"), /accessibility.*not scored/i);
});

test("a report with no categories is never treated as passing", () => {
  assert.throws(() => summarize({}), /not a Lighthouse report/i);
});

test("Lighthouse is pinned and runs headless on the four categories, writing JSON", () => {
  assert.match(LIGHTHOUSE, /^lighthouse@\d+\.\d+\.\d+$/);
  const a = lighthouseArgs("http://localhost:5173/", "out.json");
  assert.equal(a[0], "--yes");
  assert.equal(a[1], LIGHTHOUSE);
  assert.ok(a.includes("http://localhost:5173/"));
  assert.ok(a.includes("--output=json"));
  assert.ok(a.includes("--output-path=out.json"));
  assert.ok(a.includes("--only-categories=performance,accessibility,best-practices,seo"));
  assert.ok(a.some((x) => /^--chrome-flags=.*--headless/.test(x)));
});

test("Chromium is found through the project's own Playwright", () => {
  const dir = mkdtempSync(join(tmpdir(), "lh-"));
  writeFileSync(join(dir, "package.json"), "{}");
  mkdirSync(join(dir, "node_modules", "playwright"), { recursive: true });
  writeFileSync(join(dir, "node_modules", "playwright", "package.json"), '{"name":"playwright","main":"index.js"}');
  writeFileSync(
    join(dir, "node_modules", "playwright", "index.js"),
    'module.exports = { chromium: { executablePath: () => "/fake/chrome" } };',
  );
  assert.equal(findChromium(dir, {}), "/fake/chrome");
  assert.equal(findChromium(dir, { CHROME_PATH: "/set/chrome" }), "/set/chrome");
  const empty = mkdtempSync(join(tmpdir(), "lh-"));
  assert.equal(findChromium(empty, {}), null);
});

test("the command line reads a saved report and exits 1 on a block, 0 when fine", () => {
  const dir = mkdtempSync(join(tmpdir(), "lh-"));
  const bad = join(dir, "bad.json");
  const good = join(dir, "good.json");
  writeFileSync(bad, JSON.stringify(report({ performance: 1, accessibility: 0.6, "best-practices": 1, seo: 1 })));
  writeFileSync(good, JSON.stringify(report({ performance: 0.4, accessibility: 1, "best-practices": 1, seo: 1 })));
  const b = spawnSync(process.execPath, [SCRIPT, "--report", bad], { encoding: "utf8" });
  assert.equal(b.status, 1, b.stdout + b.stderr);
  assert.match(b.stdout, /BLOCKING/);
  const g = spawnSync(process.execPath, [SCRIPT, "--report", good], { encoding: "utf8" });
  assert.equal(g.status, 0, g.stdout + g.stderr);
  assert.match(g.stdout, /NOTE/);
});

test("with no Chromium and no report, it says how to fix it and exits 2", () => {
  const empty = mkdtempSync(join(tmpdir(), "lh-"));
  const r = spawnSync(process.execPath, [SCRIPT, "--url", "http://localhost:1/", "--project", empty], {
    encoding: "utf8",
    env: { ...process.env, CHROME_PATH: "" },
  });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout + r.stderr, /Playwright|CHROME_PATH/);
});

test("an address with shell characters is refused before anything runs", () => {
  const r = spawnSync(process.execPath, [SCRIPT, "--url", "http://localhost:1/&calc", "--project", "."], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /Not a plain web address/);
});

test("/launch runs the Lighthouse pass in its finishing touches", async () => {
  const { readFileSync } = await import("node:fs");
  const launch = readFileSync(fileURLToPath(new URL("../commands/launch.md", import.meta.url)), "utf8");
  const sixB = launch.slice(launch.indexOf("## 6b."), launch.indexOf("## 7."));
  assert.match(sixB, /lighthouse-check\.mjs/);
  assert.match(sixB, /BLOCKING/);
  assert.match(sixB, /COULD NOT MEASURE/);
});

test("a report with a categories list but no scores is 'nothing measured', never OK", () => {
  assert.throws(() => summarize({ categories: {} }), /nothing was measured/i);
  const dir = mkdtempSync(join(tmpdir(), "lh-"));
  const empty = join(dir, "empty.json");
  writeFileSync(empty, JSON.stringify({ categories: {} }));
  const r = spawnSync(process.execPath, [SCRIPT, "--report", empty], { encoding: "utf8" });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /OK:/);
  assert.match(r.stdout, /COULD NOT MEASURE.*nothing was measured/i);
});

test("a category missing from the report blocks instead of passing", () => {
  const r = summarize({ categories: { accessibility: cat("accessibility", 1), "best-practices": cat("best-practices", 1) } });
  assert.match(r.blocking.join("\n"), /seo not scored/i);
});
