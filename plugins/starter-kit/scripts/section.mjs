// One section of a long record file (ROADMAP.md, PROJECT.md, DECISIONS.md...), with its line range, so a session or agent reads
// the part it works on instead of the whole file. Reads only; changes nothing.
//   node section.mjs --file <file>                      every heading: its line range, size in words, and title
//   node section.mjs --file <file> --heading "<text>"   that section's text, after a "<file> lines a-b" line
// To EDIT a section, read those lines with the file tool (offset a, limit b-a+1): an edit needs the file tool's own read.
// Exit 0: found; 1: no section or several match (they are listed); 2: no such file.
// A section runs from its heading to the next heading of the same or a higher level. Headings inside ``` fences are text.
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function listSections(text) {
  const lines = text.split(/\r?\n/);
  const found = [];
  let fence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = !fence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) found.push({ level: m[1].length, title: m[2], start: i + 1 });
  });
  for (let k = 0; k < found.length; k++) {
    const next = found.slice(k + 1).find((s) => s.level <= found[k].level);
    found[k].end = next ? next.start - 1 : lines.length;
    while (found[k].end > found[k].start && !lines[found[k].end - 1].trim()) found[k].end--;
    found[k].words = lines.slice(found[k].start - 1, found[k].end).join(" ").split(/\s+/).filter(Boolean).length;
  }
  return found;
}

// An exact title (any case) wins; otherwise a unique part of a title. Several matches are returned for the caller to choose.
export function findSection(text, heading) {
  const all = listSections(text);
  const want = heading.trim().toLowerCase();
  const exact = all.filter((s) => s.title.toLowerCase() === want);
  const matches = exact.length ? exact : all.filter((s) => s.title.toLowerCase().includes(want));
  return { section: matches.length === 1 ? matches[0] : null, matches };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  const arg = (n) => (a.includes(n) ? a[a.indexOf(n) + 1] : undefined);
  const file = arg("--file");
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    console.log(`No such file: ${file ?? "(none given; use --file <file>)"}`);
    process.exit(2);
  }
  const row = (s) => `lines ${s.start}-${s.end}  (${s.words} words)  ${"#".repeat(s.level)} ${s.title}`;
  const heading = arg("--heading");
  if (heading === undefined) {
    const all = listSections(text);
    console.log(all.length ? all.map(row).join("\n") : `${basename(file)} has no headings.`);
    process.exit(0);
  }
  const { section, matches } = findSection(text, heading);
  if (!section) {
    console.log(matches.length ? `${matches.length} sections match "${heading}"; use a longer part of the title:\n${matches.map(row).join("\n")}` : `No section matches "${heading}". Run without --heading for the list.`);
    process.exit(1);
  }
  const lines = text.split(/\r?\n/).slice(section.start - 1, section.end);
  console.log(`${basename(file)} lines ${section.start}-${section.end}\n${lines.join("\n")}`);
}
