// Adds to the private-terms list that the secret guard (hooks/secret-guard.mjs via secret-scan.mjs) blocks in every commit,
// push and publish: the owner's name, business, website, email and client names. Add-only on purpose: a term comes off the
// list only when the owner edits the file by hand. Prints counts, never a term.
//
//   node private-terms.mjs --add "Term one" "Term two"   add terms (3+ characters, no leading #), skipping repeats
//   node private-terms.mjs --add "readme-ok: Term"       a name READMEs may credit, blocked in every other file
//   node private-terms.mjs --status                      exit 0 with the count, exit 1 when there is no list or it is empty
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { privateTermsPath, README_OK } from "./secret-scan.mjs";

const HEADER = "# Private terms: the starter-kit secret guard blocks any commit, push or publish that adds one of these.\n# One per line, 3+ characters, case ignored. Lines starting with # are notes. Never commit this file.\n# \"readme-ok: Your Business\" is allowed in README files and blocked everywhere else.\n";
const termsIn = (text) => text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

function main(argv) {
  const file = privateTermsPath();
  if (argv[0] === "--status" && argv.length === 1) {
    const n = existsSync(file) ? termsIn(readFileSync(file, "utf8")).length : 0;
    if (!existsSync(file)) console.log("private terms: NO LIST. Add your name, business, website, email and client names with --add.");
    else if (!n) console.log("private terms: the list has no terms yet. Add them with --add.");
    else console.log(`private terms: ${n} terms`);
    return n ? 0 : 1;
  }
  if (argv[0] !== "--add" || argv.length < 2) {
    console.error('Use: node private-terms.mjs --add "term" ... | --status   (there is no remove: edit the file by hand)');
    return 2;
  }
  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  const have = new Set(termsIn(before).map((t) => t.toLowerCase()));
  const added = [];
  const notes = { already: 0, short: 0, hash: 0 };
  for (const raw of argv.slice(1)) {
    let t = raw.replace(/[\r\n]+/g, " ").trim();
    const name = t.replace(README_OK, "").trim();
    if (README_OK.test(t)) t = `readme-ok: ${name}`;
    if (name.startsWith("#")) notes.hash++;
    else if (name.length < 3) notes.short++;
    else if (have.has(t.toLowerCase())) notes.already++;
    else {
      have.add(t.toLowerCase());
      added.push(t);
    }
  }
  if (added.length) {
    mkdirSync(dirname(file), { recursive: true });
    const base = before ? (before.endsWith("\n") ? before : `${before}\n`) : HEADER;
    writeFileSync(file, `${base}${added.join("\n")}\n`);
  }
  const skipped = [notes.already && `${notes.already} already on the list`, notes.short && `${notes.short} too short (under 3 characters)`, notes.hash && `${notes.hash} starts with # (read as a note)`].filter(Boolean);
  console.log(`private terms: added ${added.length}${skipped.length ? `; skipped ${skipped.join(", ")}` : ""}. The list now has ${have.size} terms.`);
  return 0;
}

process.exit(main(process.argv.slice(2)));
