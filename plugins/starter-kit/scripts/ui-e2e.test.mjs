// Real-browser proof of the UI checkpoint: runs templates/ui-checkpoint.js in Playwright on two fixture pages (one with every
// planted problem, one done right) and checks that ui-check.mjs blocks the first for each problem and finds nothing on the second.
// Needs Playwright with Chromium, which the kit itself does not install: set KIT_PLAYWRIGHT_DIR to a folder whose node_modules
// has @playwright/test (any project's). Skipped otherwise. Run: KIT_PLAYWRIGHT_DIR=<dir> node --test plugins/starter-kit/scripts/ui-e2e.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { judgeUi, loadResults } from "./ui-check.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PW_DIR = process.env.KIT_PLAYWRIGHT_DIR;
let pw = null;
try {
  if (PW_DIR) pw = createRequire(join(PW_DIR, "package.json")).resolve("@playwright/test").replace(/index\.js$/, "index.mjs");
} catch {
  pw = null;
}

test("the checkpoint catches every planted problem in a real browser and nothing on a page done right", { skip: pw ? false : "set KIT_PLAYWRIGHT_DIR to a folder with @playwright/test installed", timeout: 300000 }, () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ui-e2e-")));
  try {
    mkdirSync(join(dir, "e2e"));
    for (const f of readdirSync(join(HERE, "fixtures", "ui"))) copyFileSync(join(HERE, "fixtures", "ui", f), join(dir, "e2e", f));
    // The temp folder has no node_modules: point the checkpoint at that Playwright directly.
    const tpl = readFileSync(join(HERE, "..", "templates", "ui-checkpoint.js"), "utf8").replace('from "@playwright/test"', `from ${JSON.stringify(pathToFileURL(pw).href)}`);
    writeFileSync(join(dir, "e2e", "ui-checkpoint.js"), tpl);
    writeFileSync(join(dir, "package.json"), '{ "type": "module" }');
    const cli = join(dirname(pw), "cli.js");
    const r = spawnSync(process.execPath, [cli, "test", "--config", join(dir, "e2e", "playwright.config.js")], { cwd: dir, encoding: "utf8", env: { ...process.env, UI_AXE: "0" } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const records = loadResults(dir);
    const bad = judgeUi(records.filter((x) => (x.path ?? x.url ?? "").includes("/42")));
    const has = (list, c) => list.some((l) => l.endsWith(`[${c}]`));
    for (const c of ["way-back", "junk-text", "broken-image", "truncated-text", "list-no-search", "list-no-paging", "dialog-no-close", "dialog-too-tall", "page-error", "wrapped-label", "unnamed-control", "covered-control", "offscreen-control", "dialog-escape"]) assert.ok(has(bad.blocking, c), `missed ${c}:\n${bad.blocking.join("\n")}`);
    for (const c of ["title", "tiny-text", "vague-label", "small-target", "table-no-sort", "left-numbers", "dialog-no-title", "duplicate-name", "dead-link", "console-error", "crowded-targets", "input-zoom", "loud-buttons", "too-many-choices"]) assert.ok(has(bad.later, c), `missed ${c}:\n${bad.later.join("\n")}`);
    const goodRecs = records.filter((x) => (x.path ?? x.url ?? "").includes("/1042")).map((x) => ({ ...x }));
    assert.ok(goodRecs.length >= 4, "the good page was measured at both sizes, with its popup open, and Escape tried");
    const good = judgeUi([...goodRecs, ...goodRecs.map((x) => ({ ...x, data: "stress" }))]);
    assert.deepEqual([good.blocking, good.later], [[], []], `false alarms on the good page:\n${[...good.blocking, ...good.later].join("\n")}`);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});

// ---- the page measurements on small hand-written pages (one real browser, a few seconds) ----
// measurePage is the function the checkpoint runs inside the page; it is taken from the template's source and run on a page
// written for each case, so a false alarm or a missed problem shows up as a wrong list, not as a guess from reading the code.
const SRC = readFileSync(join(HERE, "..", "templates", "ui-checkpoint.js"), "utf8");
const MEASURE = SRC.slice(SRC.indexOf("function measurePage"));
async function measureAll(cases) {
  const { chromium } = await import(pathToFileURL(pw).href);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
    const out = [];
    for (const [html, mode] of cases) {
      await page.setContent(`<!doctype html><html lang="en"><head><title>Case</title></head><body style="font:16px sans-serif">${html}</body></html>`);
      out.push(await page.evaluate(`(${MEASURE})(${JSON.stringify(mode ?? "normal")})`));
    }
    return out;
  } finally {
    await browser.close();
  }
}
const SKIP = { skip: pw ? false : "set KIT_PLAYWRIGHT_DIR to a folder with @playwright/test installed", timeout: 120000 };
const ICON = '<svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12"/></svg>';
const LOUD = (bg, label) => `<button style="background:${bg};color:#fff;border:0;padding:12px 20px">${label}</button>`;

test("the checkpoint counts bright buttons in every colour form a browser reports, not only rgb()", SKIP, async () => {
  const forms = ["rgb(37, 99, 235)", "oklch(0.55 0.22 262)", "oklab(0.6 -0.1 -0.15)", "hsl(220 90% 50%)", "lab(50 40 -60)", "color(display-p3 0.2 0.4 0.9)"];
  const [m] = await measureAll([[forms.map((c, i) => LOUD(c, `Action ${i}`)).join(" ")]]);
  assert.equal(m.loudButtons.length, forms.length, `bright buttons found: ${JSON.stringify(m.loudButtons)}`);
  const [grey] = await measureAll([[[LOUD("oklch(0.9 0 0)", "One"), LOUD("rgb(240,240,240)", "Two"), LOUD("oklch(0.5 0.01 260)", "Three")].join(" ")]]);
  assert.deepEqual(grey.loudButtons, [], "greys are not bright in any form");
});

test("an icon beside a multi-word label is not a wrapped label, but a label that really wraps still is", SKIP, async () => {
  const btn = (style, inner) => `<button type="submit" style="display:inline-flex;align-items:center;gap:8px;padding:8px 16px;${style}">${inner}</button>`;
  const [icon, wraps, plain] = await measureAll([
    [btn("", `${ICON}Save all changes`)],
    [btn("width:90px;", "Save all my changes")],
    [btn("", "Save all changes")],
  ]);
  assert.deepEqual(icon.wrapped, [], "an icon and a one-line label are not a wrapped label");
  assert.deepEqual(plain.wrapped, []);
  assert.equal(wraps.wrapped.length, 1, "a label squeezed onto two lines is still found");
  assert.equal(wraps.wrapped[0].primary, true);
});

test("a button whose only content is an svg with its own aria-label has a name", SKIP, async () => {
  const [m] = await measureAll([[
    '<button><svg role="img" aria-label="Close dialog" width="24" height="24"><circle cx="12" cy="12" r="8"/></svg></button>' +
      '<button><svg width="24" height="24"><circle cx="12" cy="12" r="8"/></svg></button>',
  ]]);
  assert.deepEqual(m.unnamed.map((u) => u.replace(/\s.*/, "")), ["button"], `only the button with no name is unnamed: ${JSON.stringify(m.unnamed)}`);
  assert.ok(m.buttonNames.includes("Close dialog"), JSON.stringify(m.buttonNames));
});

test("in the pseudo-locale a string that is only partly translated is listed, a fully translated one is not", SKIP, async () => {
  const done = "[Ŝàṽéé ĉĥàññĝééšš]";
  const [m] = await measureAll([[
    `<button>${done}</button> <button>[Ŝàṽéé] Save draft</button> <button>Hello ${"[Ĵöĥñ]"}</button> <button>Plain words</button> `,
    "pseudo",
  ]]);
  assert.ok(m.untranslated.some((u) => /Save draft/.test(u)), `a mixed string is caught: ${JSON.stringify(m.untranslated)}`);
  assert.ok(m.untranslated.some((u) => /Plain words/.test(u)), "a plain string is caught");
  assert.ok(!m.untranslated.includes(done), "a fully translated string is not listed");
  assert.ok(m.untranslated.some((u) => /^Hello \[/.test(u)), "a plain word beside a translated name is listed");
});

test("the checkpoint keeps the runs of different data modes apart: each mode writes its own files, and records its mode", SKIP, async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ui-modes-")));
  const here = process.cwd();
  const was = { data: process.env.UI_DATA, axe: process.env.UI_AXE };
  try {
    writeFileSync(join(dir, "ui-checkpoint.mjs"), SRC.replace('from "@playwright/test"', `from ${JSON.stringify(pathToFileURL(pw).href)}`));
    const { chromium } = await import(pathToFileURL(pw).href);
    const { checkpoint } = await import(pathToFileURL(join(dir, "ui-checkpoint.mjs")).href);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
      await page.setContent("<!doctype html><html lang='en'><head><title>Case</title></head><body><h1>Hello</h1></body></html>");
      const info = { file: join(dir, "a.spec.js"), titlePath: ["", "a screen"], project: { name: "phone" } };
      process.chdir(dir);
      process.env.UI_AXE = "0";
      for (const mode of ["normal", "stress", "pseudo"]) {
        process.env.UI_DATA = mode;
        await checkpoint(page, info, "loaded");
      }
    } finally {
      await browser.close();
    }
    const records = loadResults(dir);
    assert.deepEqual(records.map((r) => r.data).sort(), ["normal", "pseudo", "stress"], "one record per mode, none overwritten");
    assert.equal(new Set(records.map((r) => r.screenshot)).size, 3, "and one screenshot per mode");
  } finally {
    process.chdir(here);
    for (const [k, v] of Object.entries({ UI_DATA: was.data, UI_AXE: was.axe })) v === undefined ? delete process.env[k] : (process.env[k] = v);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});
