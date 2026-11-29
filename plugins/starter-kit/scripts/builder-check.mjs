// The one command the builder runs before it reports. It runs every check in CHECKS on the change, prints each one's own lines
// under its name, and ends with one line that says what to do with them. The builder's instructions are read for every item, so
// they name this command only: a new check for the builder joins CHECKS and costs those instructions no words. The reviewer
// still runs each check itself.
// Run: node builder-check.mjs --project <dir> --base <commit> [--red <commit>]
//      exit 0 nothing must be fixed, 1 something must, 2 bad usage or a check could not read the change
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

// Each check is one of the kit's scripts that takes --project and --base, prints its findings, and exits 1 when one blocks.
export const CHECKS = [
  { name: "lean-check", about: "what the change leaves behind, and its size" },
  { name: "test-guard", about: "tests deleted, cut down or changed", red: true },
  { name: "dup-check", about: "code written twice, and the shared numbers and rules" },
];

export function commands(project, { base, red } = {}) {
  return CHECKS.map((c) => ({ name: c.name, about: c.about, argv: [join(HERE, `${c.name}.mjs`), "--project", project, "--base", base, ...(c.red && red ? ["--red", red] : [])] }));
}

export function run(project, opts) {
  const parts = commands(project, opts).map((c) => {
    const r = spawnSync(process.execPath, c.argv, { encoding: "utf8" });
    return { name: c.name, about: c.about, status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
  });
  return { parts, mustFix: parts.some((p) => p.status === 1), broken: parts.filter((p) => p.status !== 0 && p.status !== 1).map((p) => p.name) };
}

// The closing line: the whole instruction for these checks, said when the builder has their lines in front of it.
export function verdict(r) {
  const say = [];
  if (r.broken.length) say.push(`could not run ${r.broken.join(", ")} (see above): say so in your report instead of passing over it.`);
  if (r.mustFix) say.push("Fix every BLOCKING, DUPLICATE, NO TEST, NOT USED and STALE line, then run this again.");
  if (!r.broken.length && !r.mustFix) say.push("nothing must be fixed.");
  if (r.parts.some((p) => /^CHECK\b/m.test(p.out))) say.push("Open every CHECK line: fix it, or say in your report why it stays.");
  say.push("Put the WEIGHT line in your report.");
  return `BUILDER CHECK${r.broken.length || r.mustFix ? "" : " OK"}: ${say.join(" ")}`;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  const val = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  if (!val("--base")) {
    console.log("Use: node builder-check.mjs --project <dir> --base <commit> [--red <commit>]");
    process.exit(2);
  }
  const r = run(resolve(val("--project") ?? "."), { base: val("--base"), red: val("--red") });
  for (const p of r.parts) console.log(`== ${p.name} (${p.about})\n${p.out}\n`);
  console.log(verdict(r));
  process.exitCode = r.broken.length ? 2 : r.mustFix ? 1 : 0;
}
