// Icon check: reads a project's package.json and says what its icons need. BLOCKING: a set whose license needs a visible
// credit (CC BY) with no credit anywhere in the app. LATER: two or more UI icon sets, an unmaintained set, a set DESIGN.md
// does not name, animation libraries with no "reduce motion" code. Reads files only, never the network.
// Run: node icon-check.mjs --project <dir>       Exit 1 when something is BLOCKING.
//      node icon-check.mjs --list [--role ui|animated|player|brands|emoji|spinner|illustration]
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_SET, SETS, setForPackage } from "./icon-sets.mjs";

const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", ".nuxt", ".svelte-kit", ".output", "coverage", "vendor", ".claude"]);
const TEXT = new Set([".md", ".txt", ".html", ".htm", ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".vue", ".svelte", ".astro", ".css", ".scss", ".php", ".erb", ".json"]);

// The app's own text files (not dependencies, builds or lock files), capped so a huge repo stays quick.
function* appFiles(root, depth = 0, budget = { n: 4000 }) {
  let names;
  try {
    names = readdirSync(root);
  } catch {
    return;
  }
  for (const n of names) {
    if (budget.n <= 0) return;
    if (SKIP.has(n) || /^(package|composer)(-lock)?\.json$|\.lock$|lock\.yaml$/.test(n)) continue;
    const p = join(root, n);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (n.startsWith(".")) continue; // hidden folders (.cache, .github, .vscode...) never ship to the people using the app
      if (depth < 8) yield* appFiles(p, depth + 1, budget);
    } else if (TEXT.has(extname(n).toLowerCase()) && st.size < 512 * 1024) {
      budget.n--;
      yield p;
    }
  }
}

// The packages in package.json and, since 2.29.1, in each workspace's own package.json: the `workspaces` field (a list or
// { packages }), and apps/* and packages/* (the usual pnpm and turborepo layout). Globs: an exact folder or one ending in /*.
const pkgDeps = (dir) => {
  const j = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  return { j, names: Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.optionalDependencies }) };
};
const deps = (root) => {
  let top;
  try {
    top = pkgDeps(root);
  } catch {
    return null;
  }
  const ws = Array.isArray(top.j.workspaces) ? top.j.workspaces : Array.isArray(top.j.workspaces?.packages) ? top.j.workspaces.packages : [];
  const dirs = new Set();
  for (const g of [...ws, "apps/*", "packages/*"].filter((g) => typeof g === "string" && !g.startsWith("!") && !g.includes(".."))) {
    const base = g.replace(/\/\*\*?$/, "");
    if (base === g) dirs.add(join(root, g));
    else {
      try {
        for (const n of readdirSync(join(root, base))) dirs.add(join(root, base, n));
      } catch {
        /* no such folder */
      }
    }
  }
  const names = [...top.names];
  for (const d of dirs) {
    try {
      names.push(...pkgDeps(d).names);
    } catch {
      /* no package.json there */
    }
  }
  return [...new Set(names)];
};

// Text inside comments is not on screen: /* */, {/* */} and <!-- --> blocks, and // to the end of a line (not the // of a URL).
const withoutComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/(^|[^:"'`\\/])\/\/[^\n]*/g, "$1");

const designSet = (root) => {
  try {
    const text = readFileSync(join(root, "DESIGN.md"), "utf8");
    const section = /^#{1,4}\s*icons?\b[^\n]*\n([\s\S]*?)(?=^#{1,4}\s|(?![\s\S]))/im.exec(text);
    return section ? /^\s*[-*]?\s*\**set\**\s*:\s*([^\n(.,;]+)/im.exec(section[1])?.[1].trim() ?? null : null;
  } catch {
    return null;
  }
};
const flat = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const isNamed = (x, named) => flat(x.name).startsWith(flat(named)) || flat(named).startsWith(flat(x.name)) || flat(named) === x.id;
// The kit's own records describe the app; a credit there is not one people see.
const RECORDS = /(^|[\\/])(DESIGN|DECISIONS|CLAUDE|ROADMAP|PLAN|HANDOFF)\.md$/i;

export function checkIcons(root) {
  const names = deps(root);
  const out = { blocking: [], later: [], sets: [] };
  if (!names) return out;
  const sets = [...new Map(names.map(setForPackage).filter(Boolean).map((x) => [x.id, x])).values()];
  out.sets = sets.map((x) => x.id);
  if (!sets.length) return out;

  const ui = sets.filter((x) => x.role === "ui");
  if (ui.length > 1) out.later.push(`Two or more icon sets in package.json (${ui.map((x) => x.name).join(", ")}): pick the one DESIGN.md names and replace the others, so every icon has the same size, stroke and style.`);
  for (const x of sets.filter((x) => x.unmaintained)) out.later.push(`${x.name} is no longer maintained: move to ${x.unmaintained}.`);
  const named = designSet(root);
  if (named && ui.length && !ui.some((x) => isNamed(x, named)))out.later.push(`DESIGN.md names ${named} as the icon set, but package.json has ${ui.map((x) => x.name).join(", ")}: change one so they agree.`);

  const files = [...appFiles(resolve(root))];
  const read = (f) => {
    try {
      return readFileSync(f, "utf8");
    } catch {
      return "";
    }
  };
  const texts = files.map(read);
  // Where a credit counts: not the kit's records, not the root's own docs (README, CHANGELOG and the like are for developers),
  // and not text inside a comment (2.29.1; before, any of those passed).
  const rootDoc = (f) => dirname(f) === resolve(root) && /\.(md|txt)$/i.test(f);
  const shown = files.filter((f) => !RECORDS.test(f) && !rootDoc(f)).map((f) => withoutComments(read(f)));
  for (const x of sets.filter((x) => x.credit === "visible")) {
    const word = x.name.replace(/\s*\(.*$/, "").toLowerCase();
    const credited = shown.some((t) => t.toLowerCase().includes(word) && /cc[ -]?by|creative commons|lordicon\.com/i.test(t));
    if (!credited) out.blocking.push(`${x.name} (${x.license}) needs a visible credit in the app, for example on an About or Credits page: "${x.credit_text ?? `${x.name}, ${x.license}`}".`);
  }
  const moving = sets.filter((x) => x.role === "animated" || x.role === "player");
  if (moving.length && !texts.some((t) => /prefers-reduced-motion|useReducedMotion|reducedMotion|reduce-motion/i.test(t))) {
    out.later.push(`${moving.map((x) => x.name).join(", ")} animate, but no code checks "reduce motion" (prefers-reduced-motion): show a still frame then. Anything that moves for more than 5 seconds needs a pause button (WCAG 2.2.2).`);
  }
  return out;
}

// The Icons section of DESIGN.md for a set (style-library.mjs writes the default one).
export function iconSection(id = DEFAULT_SET) {
  const x = SETS.find((s) => s.id === id) ?? SETS.find((s) => s.id === DEFAULT_SET);
  const credit = x.credit === "visible" ? `Credit it where people can see it (an About or Credits page): "${x.credit_text ?? x.name}".` : x.credit === "notice" ? "Keep its license text in the app's third-party notices." : "No credit needed.";
  return [
    "## Icons",
    "",
    `Set: ${x.name} (${x.license}; packages ${x.packages.slice(0, 3).join(", ")}). ${credit}${x.style ? ` Style: ${x.style}.` : ""}`,
    "One set for the whole app; sizes 16, 20 and 24 px with one stroke width; an icon next to a label, or an icon-only button with an aria-label and a tooltip. No emoji standing in for icons.",
    `Motion: CSS or SVG transitions of 150 to 300 ms for icons${x.companion ? ` (animated versions: ${x.companion})` : ""}. Lottie only for a few big moments (welcome, success, an empty state). Under "reduce motion" show a still frame; anything that moves for more than 5 seconds gets a pause button.`,
    "Other sets and their licenses: the kit's `icon-check.mjs --list`; `icon-check.mjs --project .` checks package.json against this section.",
  ].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  const get = (k, d) => (a.includes(k) ? a[a.indexOf(k) + 1] : d);
  if (a.includes("--list")) {
    const role = get("--role", null);
    const roles = [...new Set(SETS.map((s) => s.role))];
    if (role && !roles.includes(role)) {
      console.log(`Unknown role "${role}". Roles: ${roles.join(", ")}.`);
      process.exit(2);
    }
    for (const x of SETS.filter((s) => !role || s.role === role)) {
      console.log(`${x.name} [${x.id}, ${x.role}] ${x.license}; credit: ${x.credit}${x.icons ? `; ${x.icons} icons` : ""}${x.unmaintained ? `; UNMAINTAINED, use ${x.unmaintained}` : ""}`);
      console.log(`  npm: ${x.packages.join(", ")}${x.companion ? `\n  animated: ${x.companion}` : ""}${x.notes ? `\n  note: ${x.notes}` : ""}`);
    }
    console.log(`\nLicenses read on ${SETS[0].checked}; re-check on the set's own site before a launch.`);
    process.exit(0);
  }
  const root = resolve(get("--project", "."));
  if (!existsSync(join(root, "package.json"))) {
    console.log("No package.json: nothing to check (an app without npm checks its icons by eye with the UI checklist).");
    process.exit(0);
  }
  const r = checkIcons(root);
  if (!r.sets.length) console.log(`No icon set in package.json. The kit's default is ${SETS.find((s) => s.id === DEFAULT_SET).name}; see --list.`);
  else console.log(`Icon sets found: ${r.sets.join(", ")}.`);
  for (const l of r.blocking) console.log(`BLOCKING: ${l}`);
  for (const l of r.later) console.log(`Later: ${l}`);
  if (r.sets.length && !r.blocking.length && !r.later.length) console.log("Icons: one set, credited where needed.");
  process.exit(r.blocking.length ? 1 : 0);
}
