// Lighthouse pass for /launch: one scored run of Google's Lighthouse against the local copy, read in plain words.
//   BLOCKING  accessibility, best practices or SEO below 90, or a category Lighthouse could not score (with the failing audits)
//   NOTE      performance below 90: /speed owns speed and measures it against the project's own budget, so this is only a pointer
// Chromium comes from the project's own Playwright (or CHROME_PATH); Lighthouse is a pinned version run with npx, nothing installed.
// Lighthouse needs Node 22.19 or later.
// Run: node lighthouse-check.mjs --url <local address> --project <dir>    (runs Lighthouse, then reads its report)
//      node lighthouse-check.mjs --report <lighthouse.json>               (reads a saved report)
// Exit 0 fine, 1 blocking, 2 could not measure.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const LIGHTHOUSE = "lighthouse@13.7.0";
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];
const PASS = 90;
// Audits with these modes have no score to judge (Lighthouse sets score to null for them).
const UNSCORED = new Set(["notApplicable", "manual", "informative", "error"]);

export function summarize(report) {
  if (!report?.categories || typeof report.categories !== "object") throw new Error("not a Lighthouse report (no categories)");
  if (!CATEGORIES.some((id) => report.categories[id])) throw new Error("the report holds no scores, so nothing was measured");
  const scores = {};
  const blocking = [];
  const notes = [];
  for (const id of CATEGORIES) {
    const c = report.categories[id];
    if (!c) {
      scores[id] = null;
      if (id !== "performance") blocking.push(`BLOCKING ${id} not scored: the report has no ${id} result; rerun Lighthouse and read its errors.`);
      continue;
    }
    const score = typeof c.score === "number" ? Math.round(c.score * 100) : null;
    scores[id] = score;
    if (id === "performance") {
      if (score !== null && score < PASS)
        notes.push(`NOTE performance ${score}: /starter-kit:speed measures speed against the project's budget; check it there.`);
      continue;
    }
    if (score === null) {
      blocking.push(`BLOCKING ${id} not scored: Lighthouse could not judge it; rerun and read its errors.`);
      continue;
    }
    if (score >= PASS) continue;
    const failing = (c.auditRefs ?? [])
      .map((r) => report.audits?.[r.id])
      .filter((a) => a && !UNSCORED.has(a.scoreDisplayMode) && typeof a.score === "number" && a.score < 0.9)
      .map((a) => `    - ${a.title}`);
    blocking.push([`BLOCKING ${id} ${score} (needs ${PASS}):`, ...failing].join("\n"));
  }
  return { scores, blocking, notes };
}

export function lighthouseArgs(url, out) {
  return [
    "--yes",
    LIGHTHOUSE,
    url,
    "--output=json",
    `--output-path=${out}`,
    `--only-categories=${CATEGORIES.join(",")}`,
    "--chrome-flags=--headless=new --no-sandbox",
    "--quiet",
  ];
}

// The project's Playwright already downloaded a Chromium for the browser tests; Lighthouse can drive that one.
export function findChromium(project, env = process.env) {
  if (env.CHROME_PATH) return env.CHROME_PATH;
  const req = createRequire(join(resolve(project), "package.json"));
  for (const name of ["playwright", "@playwright/test", "playwright-core"]) {
    try {
      const p = req(name).chromium?.executablePath?.();
      if (p) return p;
    } catch {
      // not installed under this name; try the next
    }
  }
  return null;
}

function print({ scores, blocking, notes }) {
  console.log(`Lighthouse: ${Object.entries(scores).map(([k, v]) => `${k} ${v ?? "-"}`).join(", ")}`);
  for (const l of [...blocking, ...notes]) console.log(l);
  if (!blocking.length) console.log("OK: accessibility, best practices and SEO are 90 or above.");
}

function main(argv) {
  const arg = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  let file = arg("--report");
  let tmp;
  if (!file) {
    const url = arg("--url");
    if (!url) {
      console.log("Usage: --url <local address> --project <dir>, or --report <lighthouse.json>");
      return 2;
    }
    // The address reaches a shell on Windows, so only plain web addresses are taken.
    if (!/^https?:\/\/[\w.:\[\]\/%?=#~+-]+$/.test(url)) {
      console.log(`Not a plain web address: ${url}`);
      return 2;
    }
    const chrome = findChromium(arg("--project") ?? ".");
    if (!chrome) {
      console.log("COULD NOT MEASURE: no Chromium found. Install the project's Playwright browsers, or set CHROME_PATH.");
      return 2;
    }
    tmp = mkdtempSync(join(tmpdir(), "kit-lighthouse-"));
    file = join(tmp, "report.json");
    // npx is a .cmd file on Windows, so it runs through a shell there, as one quoted command line.
    const win = process.platform === "win32";
    const args = lighthouseArgs(url, file);
    const cmd = win ? `npx ${args.map((a) => `"${a}"`).join(" ")}` : "npx";
    const run = spawnSync(cmd, win ? [] : args, {
      encoding: "utf8",
      env: { ...process.env, CHROME_PATH: chrome },
      shell: win,
      timeout: 300_000,
    });
    if (!existsSync(file)) {
      console.log(`COULD NOT MEASURE: Lighthouse wrote no report (needs Node 22.19+).\n${(run.stderr || "").slice(-800)}`);
      rmSync(tmp, { recursive: true, force: true });
      return 2;
    }
  }
  try {
    const result = summarize(JSON.parse(readFileSync(file, "utf8")));
    print(result);
    return result.blocking.length ? 1 : 0;
  } catch (e) {
    console.log(`COULD NOT MEASURE: ${e.message}`);
    return 2;
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
