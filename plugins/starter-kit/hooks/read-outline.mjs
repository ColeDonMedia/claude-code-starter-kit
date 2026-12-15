// PreToolUse hook for Read: when the kit's builder or conductor opens a long file whole (no offset or limit), it gets the
// file's outline instead (functions and classes with their lines, or a Markdown file's headings with line ranges) and reads
// the part it needs. Why: every later turn re-reads the whole context, so one 6,000-token file read on turn 5 of a 150-turn
// build is paid for about 150 times. Nothing is hidden: the same Read with a limit (the answer gives the number that covers
// the whole file) goes through. Never touches the owner's own session, reviewers (who must see everything they judge), short
// files, images, PDFs, or a file it has no outline for. Started directly, not through gate.mjs: it runs for every Read, so it
// stays one small process.
import { readFileSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";

const LONG = 20_000; // bytes, about 5,000 tokens
const MOST = 40; // outline lines shown

let raw = "";
for await (const chunk of process.stdin) raw += chunk;
let input = {};
try {
  input = JSON.parse(raw);
} catch {
  process.exit(0);
}
const ti = input?.tool_input ?? {};
if (!/^starter-kit:(implementer|conductor)$/.test(String(input?.agent_type ?? ""))) process.exit(0);
if (typeof ti.file_path !== "string" || ti.offset != null || ti.limit != null || ti.pages != null) process.exit(0);

// Everything above runs for every Read in every session, so the kit's own modules load only from here on.
const { LANG, parseFile } = await import("../scripts/code-index.mjs");
const { listSections } = await import("../scripts/section.mjs");
const { switchedOff } = await import("../scripts/trust-lib.mjs");
const { projectRoot } = await import("../scripts/project-root.mjs");

const ext = extname(ti.file_path).toLowerCase();
const markdown = ext === ".md" || ext === ".mdx";
if (!markdown && !LANG[ext]) process.exit(0);

// Each step may fail quietly (no such file, no kit.json, bad JSON): then the read goes through or the kit counts as on.
const quiet = (fn, otherwise) => {
  try {
    return fn();
  } catch {
    return otherwise;
  }
};
if (quiet(() => statSync(ti.file_path).size, 0) < LONG) process.exit(0);
const text = quiet(() => readFileSync(ti.file_path, "utf8"), null);
if (text === null) process.exit(0); // unreadable: the Read tool says so itself
const root = projectRoot(process.env.CLAUDE_PROJECT_DIR, input.cwd);
if (quiet(() => switchedOff(root, JSON.parse(readFileSync(join(root, ".claude", "kit.json"), "utf8")), "auto"), false)) process.exit(0);

const total = text.split("\n").length;
const outline = markdown
  ? listSections(text).map((s) => `${"  ".repeat(s.level - 1)}${s.title}: lines ${s.start}-${s.end}`)
  : parseFile(text, LANG[ext]).symbols.map(([name, kind, line]) => `${kind} ${name}: line ${line}`);
if (outline.length < 2) process.exit(0); // nothing useful to point at: let the read through

const more = outline.length > MOST ? `\n(${outline.length - MOST} more: find a name's line with Grep)` : "";
process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason:
        `Starter kit: ${basename(ti.file_path)} is ${total} lines, and everything you read is re-read on every later turn. ` +
        `Read the part you need with offset and limit. Its outline:\n${outline.slice(0, MOST).join("\n")}${more}\n` +
        `If you really need all of it, Read it again with limit: ${total}.`,
    },
  }),
);
