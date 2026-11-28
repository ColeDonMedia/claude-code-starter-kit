// Records that the OWNER approved this project's plan, so hooks/plan-gate.mjs lets app code be written.
//   node plan-approve.mjs --project <folder>           record the approval (only once ROADMAP.md holds a milestone)
//   node plan-approve.mjs --project <folder> --status  print "approved" or "not approved"
// /starter-kit:spec runs it right after the owner says yes to the plan, never before. The record lives in the kit's data folder,
// outside the project, so a file Claude writes in the project cannot open the gate by itself (a ROADMAP.md alone no longer does).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir, projectKey } from "./trust-lib.mjs";

export const planApprovedPath = (project) => join(dataDir(), "plan-approved", createHash("sha1").update(projectKey(project)).digest("hex").slice(0, 12));
export const isPlanApproved = (project) => existsSync(planApprovedPath(project)) && existsSync(join(resolve(project), "ROADMAP.md"));

export function approvePlan(project) {
  let roadmap = "";
  try {
    roadmap = readFileSync(join(resolve(project), "ROADMAP.md"), "utf8");
  } catch {
    /* none */
  }
  if (!/^##\s+Milestone\b/im.test(roadmap)) return { ok: false, why: "ROADMAP.md with at least one milestone must exist first" };
  mkdirSync(dirname(planApprovedPath(project)), { recursive: true });
  writeFileSync(planApprovedPath(project), new Date().toISOString());
  return { ok: true };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--project");
  const project = resolve(i >= 0 && args[i + 1] ? args[i + 1] : process.cwd());
  if (args.includes("--status")) {
    console.log(isPlanApproved(project) ? "approved" : "not approved");
    process.exit(0);
  }
  const r = approvePlan(project);
  if (!r.ok) {
    console.error(`Plan not recorded: ${r.why}.`);
    process.exit(1);
  }
  console.log(`Plan approval recorded for ${project}.`);
}
