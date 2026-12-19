// Scope: Craft check: a static scan of an app's own source (css, scss, html, jsx, tsx, js, ts, vue, svelte, astro) for the
// common tells of generic, AI-looking UI and a few polish slips. EVERYTHING is advisory: only LATER lines, never BLOCKING,
// because each one is a taste call the brief may have made on purpose (DESIGN.md wins). Reads files only, never the network.
// Run: node craft-check.mjs --project <dir>       Always exits 0.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SKIP = new Set(["node_modules", ".git", "dist", "build", ".next", ".nuxt", ".svelte-kit", ".output", "coverage", "vendor", ".claude", "e2e", "__tests__", "fixtures", "__fixtures__"]);
const EXT = new Set([".css", ".scss", ".html", ".htm", ".jsx", ".tsx", ".js", ".ts", ".vue", ".svelte", ".astro"]);
const UI_EXT = new Set([".css", ".scss", ".html", ".htm", ".jsx", ".tsx", ".vue", ".svelte", ".astro"]);
const TESTFILE = /\.(test|spec)\.[^.]+$/i;

export const CHECK_IDS = ["transition-all", "default-gradient", "fonts", "radii", "hard-coded-colours", "same-shadow", "eyebrow-labels", "no-dark-theme", "small-inputs", "outline-none", "token-sprawl", "type-scale"];
const ONPURPOSE = "If DESIGN.md chose this on purpose, ignore it.";

// The app's own source files (not dependencies, builds, tests or hidden folders), capped so a huge repo stays quick.
function* appFiles(root, depth = 0, budget = { n: 4000 }) {
  let names;
  try {
    names = readdirSync(root);
  } catch {
    return;
  }
  for (const n of names) {
    if (budget.n <= 0) return;
    if (SKIP.has(n) || TESTFILE.test(n) || /\.min\.[^.]+$/i.test(n)) continue;
    const p = join(root, n);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      // Hidden folders (.cache, .playwright-mcp, a tool's CI captures) hold tool state, not the app's own screens.
      if (depth < 8 && !n.startsWith(".")) yield* appFiles(p, depth + 1, budget);
    } else if (EXT.has(extname(n).toLowerCase()) && st.size < 512 * 1024) {
      budget.n--;
      yield p;
    }
  }
}

const read = (f) => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return "";
  }
};
const flat = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const lineOf = (text, index) => text.slice(0, index).split("\n").length;

// The text under a "## Name" heading of DESIGN.md, or "" when there is none.
function section(design, names) {
  const m = new RegExp(`^#{1,4}\\s*(?:${names})\\b[^\\n]*\\n([\\s\\S]*?)(?=^#{1,4}\\s|(?![\\s\\S]))`, "im").exec(design);
  return m ? m[1] : "";
}

// The fonts DESIGN.md names, from the line style-library writes: "Headings: X. Body: Y (pairing: mood)."
function designFonts(design) {
  const type = section(design, "type|typography|fonts?");
  const out = [];
  for (const key of ["Headings?", "Body"]) {
    const m = new RegExp(`\\b${key}\\s*:\\s*([^.\\n;,(]+)`, "i").exec(type);
    if (m && m[1].trim()) out.push(m[1].trim());
  }
  return out;
}

const DEFAULT_FONTS = new Set(["inter", "roboto", "arial", "system-ui", "-apple-system", "blinkmacsystemfont", "segoe ui", "helvetica", "helvetica neue", "ui-sans-serif"]);
const GENERIC_FONTS = new Set(["sans-serif", "serif", "monospace", "cursive", "fantasy", "ui-serif", "ui-monospace", "ui-rounded", "emoji", "math", "inherit", "initial", "unset"]);
const DEFAULT_GRADIENT_HEX = ["6366f1", "8b5cf6", "a855f7", "7c3aed"];
const HUES = ["indigo", "violet", "purple", "pink", "blue", "fuchsia"];

// The colour tokens the kit itself writes (style-library.mjs, tokensCss). They name roles, not colours, and two roles often share
// a colour on purpose: the focus ring is the accent, a card and the text on a button are both white. Check 11 leaves those pairs
// out; craft.test.mjs runs every palette through it, so a role added there without being added here fails.
const KIT_ROLES = new Set(["bg", "surface", "text", "muted", "accent", "accent-hover", "accent-active", "on-accent", "secondary", "highlight", "border", "input-border", "focus", "error"].map((r) => `--color-${r}`));

// Tailwind's text sizes in px, so a size counts once however it was written (checks 9 and 12).
const TW_PX = { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, "2xl": 24, "3xl": 30, "4xl": 36, "5xl": 48, "6xl": 60, "7xl": 72, "8xl": 96, "9xl": 128 };
// px and rem (16 px each) become px; an em size depends on its parent, so it stays as written.
const sizeName = (n, unit) => (unit.toLowerCase() === "em" ? `${parseFloat(n)}em` : `${Math.round(parseFloat(n) * (unit.toLowerCase() === "rem" ? 16 : 1) * 100) / 100}px`);

// An opening tag's own text, from "<" to its ">", stepping over quoted text and {expressions}: an arrow function has a ">" too.
function openTag(text, start) {
  const end = Math.min(text.length, start + 2000);
  let depth = 0;
  let quote = "";
  for (let i = start + 1; i < end; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth <= 0) return text.slice(start, i + 1);
  }
  return text.slice(start, end);
}

export function checkCraft(root) {
  const base = resolve(root);
  const files = [...appFiles(base)].map((f) => ({ path: f, rel: relative(base, f), ext: extname(f).toLowerCase(), text: read(f) }));
  const counts = Object.fromEntries(CHECK_IDS.map((id) => [id, 0]));
  counts.files = files.length;
  const later = [];
  if (!files.length) return { later, counts };

  const design = read(join(base, "DESIGN.md"));
  const designLow = design.toLowerCase();

  // Every match of a global regex across the files: [{ file, line, m }].
  const hits = (re, list = files) => {
    const out = [];
    for (const f of list) for (const m of f.text.matchAll(re)) out.push({ file: f.rel, line: lineOf(f.text, m.index), m });
    return out;
  };
  // Every "selector { body }" in the files, found with one pass over the text. This gives the same pieces as the pattern
  // /([^{}]+)\{([^{}]*)\}/g, which re-reads the rest of the file from every start and grows with the square of its length.
  const rules = (list = files) => {
    const out = [];
    for (const f of list) {
      const t = f.text;
      const next = (from) => {
        for (let i = from; i < t.length; i++) if (t.charCodeAt(i) === 123 || t.charCodeAt(i) === 125) return i;
        return -1;
      };
      let pos = 0;
      while (pos < t.length) {
        const p = next(pos);
        if (p < 0) break;
        if (p === pos || t[p] === "}") { pos = p + 1; continue; } // no selector text before the brace, or a closing brace with nothing open
        const q = next(p + 1);
        if (q < 0 || t[q] !== "}") { pos = p + 1; continue; } // a second "{" before any "}": this one never closes
        const m = [t.slice(pos, q + 1), t.slice(pos, p), t.slice(p + 1, q)];
        m.index = pos;
        out.push({ file: f.rel, line: lineOf(t, pos), m });
        pos = q + 1;
      }
    }
    return out;
  };
  const where = (h) => `${h.length === 1 ? "1 place" : `${h.length} places`}, first ${h[0].file}:${h[0].line}`;
  const add = (id, h, text) => {
    counts[id] = h.length;
    later.push(`${text} ${ONPURPOSE}`);
  };

  // 1. transition: all
  {
    const h = hits(/\btransition(?:-property)?\s*:\s*all(?![\w-])|(?<![\w-])transition-all(?![\w-])/g);
    counts["transition-all"] = h.length;
    if (h.length) add("transition-all", h, `"transition: all" (or the Tailwind class transition-all) in ${where(h)}: it animates every property, which looks sloppy and costs speed. Name the properties that change instead (transform, opacity).`);
  }

  // 2. The default indigo / violet gradient
  {
    const colors = section(design, "colou?rs?").toLowerCase();
    const h = [];
    for (const f of files) {
      f.text.split("\n").forEach((line, i) => {
        const from = /(?<![\w-])from-(indigo|violet|purple)-\d+/.exec(line);
        const to = [...line.matchAll(/(?<![\w-])to-(indigo|violet|purple|pink|blue|fuchsia)-\d+/g)].find((x) => HUES.includes(x[1]) && x[1] !== from?.[1]);
        if (from && to) h.push({ file: f.rel, line: i + 1 });
      });
    }
    for (const x of hits(/linear-gradient\([^;{}]*/gi)) {
      const hex = DEFAULT_GRADIENT_HEX.find((c) => new RegExp(`#${c}(?![0-9a-f])`, "i").test(x.m[0]) && !colors.includes(`#${c}`));
      if (hex) h.push({ file: x.file, line: x.line });
    }
    counts["default-gradient"] = h.length;
    if (h.length) add("default-gradient", h, `The default indigo/violet gradient (the look of every AI-built landing page) in ${where(h)}. Use the brand colours from DESIGN.md, flat or in a gradient between two shades of one colour.`);
  }

  // 3. Fonts: DESIGN.md's fonts not loaded; or only the default font
  {
    const fonts = designFonts(design);
    const all = flat(files.map((f) => f.text).join("\n"));
    if (fonts.length && !fonts.some((n) => all.includes(flat(n)))) {
      counts.fonts++;
      later.push(`DESIGN.md's fonts (${fonts.join(", ")}) are not loaded anywhere in the source, so the app shows the browser's fallback font. Load them (a font link or @font-face) and set font-family. ${ONPURPOSE}`);
    }
    const named = new Set();
    let declarations = 0;
    for (const x of hits(/font-family\s*:\s*([^;}]+)/gi)) {
      if (/var\(/i.test(x.m[1])) continue;
      declarations++;
      for (const part of x.m[1].split(",")) {
        const n = part.replace(/['"]|!important/g, "").trim().toLowerCase();
        if (n && !GENERIC_FONTS.has(n)) named.add(n);
      }
    }
    if (declarations && named.size && [...named].every((n) => DEFAULT_FONTS.has(n)) && ![...named].some((n) => designLow.includes(n))) {
      counts.fonts++;
      later.push(`The only font in the source is the default font (${[...named].join(", ")}), the one every template ships with, and DESIGN.md does not name it. Load the pairing DESIGN.md chose, or pick a font with some character. ${ONPURPOSE}`);
    }
  }

  // 4. Corner radii
  {
    const used = [];
    for (const x of hits(/border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius\s*:\s*([^;}\n]+)/gi)) {
      for (const v of x.m[1].matchAll(/(\d*\.?\d+)(px|rem|em)\b/g)) {
        if (parseFloat(v[1]) > 0 && !(v[2] === "px" && parseFloat(v[1]) >= 100)) used.push(`${parseFloat(v[1])}${v[2]}`);
      }
    }
    for (const x of hits(/(?<![\w-])rounded(?:-(?:t|b|l|r|s|e|tl|tr|bl|br|ss|se|es|ee))?(?:-(sm|md|lg|xl|2xl|3xl|\[[^\]\s]+\]))?(?![\w-])/g)) used.push(`tw-${x.m[1] ?? "base"}`);
    const distinct = new Set(used);
    counts.radii = distinct.size;
    if (distinct.size > 4) {
      later.push(`${distinct.size} different corner radii (${[...distinct].slice(0, 6).join(", ")}...). Use a small radius scale (for example 4, 8 and 16 px) so the shapes feel like one family. ${ONPURPOSE}`);
    } else if (distinct.size === 1 && used.length >= 10) {
      later.push(`One radius everywhere (${[...distinct][0]}, ${used.length} uses); let hierarchy set the radius: small for inputs and chips, larger for cards and dialogs. ${ONPURPOSE}`);
    }
  }

  // 5. Hard-coded colours outside the token file
  {
    const literal = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])|\b(?:rgba?|hsla?|oklch)\(\s*[\d.]/gi;
    const perFile = new Map();
    for (const f of files) {
      if (/^tailwind\.config\./i.test(f.rel.split(/[\\/]/).pop())) continue;
      // Custom-property definitions (--color-x: #123) are the token file's job and never count; every other literal does,
      // also in a file that uses a token somewhere (until 2.29.1 one var(--color-...) hid the whole file).
      const text = f.text.replace(/--[\w-]+\s*:[^;}]*/g, "");
      const n = [...text.matchAll(literal)].filter((m) => m[0][0] !== "#" || text[m.index - 1] !== "&").length;
      if (n) perFile.set(f.rel, n);
    }
    const total = [...perFile.values()].reduce((a, b) => a + b, 0);
    counts["hard-coded-colours"] = total;
    if (total > 12) {
      const top = [...perFile.entries()].sort((a, b) => b[1] - a[1])[0];
      later.push(`${total} hard-coded colours (hex, rgb, hsl) in component files, most in ${top[0]} (${top[1]}). Put the colours in one token file (--color-... variables) and use those, so a brand change is one edit. ${ONPURPOSE}`);
    }
  }

  // 6. The same shadow everywhere
  {
    const keys = new Map();
    const bump = (k) => keys.set(k, (keys.get(k) ?? 0) + 1);
    for (const x of hits(/box-shadow\s*:\s*([^;}\n]+)/gi)) {
      const v = x.m[1].trim().toLowerCase().replace(/\s+/g, " ");
      if (v !== "none" && !/^(inherit|initial|unset)$/.test(v) && !/var\(/.test(v)) bump(v);
    }
    for (const x of hits(/(?<![\w-])shadow-(sm|md|lg|xl|2xl|inner)(?![\w-])/g)) bump(`shadow-${x.m[1]}`);
    const top = Math.max(0, ...keys.values());
    counts["same-shadow"] = top;
    if (keys.size === 1 && top >= 8) {
      later.push(`The same shadow (${[...keys.keys()][0]}) is used ${top} times and there is no other. Shadows should show height: none for flat things, a soft one for cards, a bigger one for popovers. ${ONPURPOSE}`);
    }
  }

  // 7. Eyebrow labels
  {
    const h = [];
    for (const f of files) {
      f.text.split("\n").forEach((line, i) => {
        if (/(?<![\w-])uppercase(?![\w-])/.test(line) && /(?<![\w-])tracking-(wide|wider|widest)(?![\w-])/.test(line)) h.push({ file: f.rel, line: i + 1 });
      });
    }
    for (const x of hits(/\{[^{}]*\}/g)) {
      if (/text-transform\s*:\s*uppercase/i.test(x.m[0]) && /letter-spacing\s*:/i.test(x.m[0])) h.push({ file: x.file, line: x.line });
    }
    counts["eyebrow-labels"] = h.length;
    if (h.length >= 4) add("eyebrow-labels", h, `Small all-caps spaced-out labels in ${where(h)}: an "eyebrow" above every heading is a template tell. Keep it for one or two places and let the heading speak for itself elsewhere.`);
  }

  // 8. No dark theme (only when there is a UI to theme)
  {
    const ui = files.some((f) => UI_EXT.has(f.ext));
    const dark = files.some((f) => /prefers-color-scheme|color-scheme|data-theme|(?<![\w-])dark:/.test(f.text));
    if (ui && !dark) {
      counts["no-dark-theme"] = 1;
      later.push(`No dark theme anywhere (no prefers-color-scheme, color-scheme, data-theme or dark: classes). Many people use dark mode; add a dark set of the colour tokens, or tell the owner it is a choice. ${ONPURPOSE}`);
    }
  }

  // 9. Inputs under 16 px
  {
    const h = [];
    for (const x of rules()) {
      if (!/(^|[\s,>+~])(input|select|textarea)(?![\w-])/i.test(x.m[1].trim())) continue;
      const fs = /(?<![\w-])font-size\s*:\s*([\d.]+)(px|rem|em)\b/i.exec(x.m[2]);
      if (fs && (fs[2] === "px" ? parseFloat(fs[1]) < 16 : parseFloat(fs[1]) < 1)) h.push(x);
    }
    // The same slip written as a Tailwind class on the tag itself (2.29.6). Only a size with no prefix counts: it is the one a
    // phone gets, so `text-base md:text-sm` passes. A checkbox or a slider has nothing to type into and does not zoom.
    for (const f of files) {
      for (const m of f.text.matchAll(/<(?:input|select|textarea)(?![\w-])/g)) {
        const tag = openTag(f.text, m.index);
        if (/\btype\s*=\s*\{?\s*["'](?:checkbox|radio|range|color|file|hidden|submit|button|reset|image)["']/.test(tag)) continue;
        const small = [...tag.matchAll(/(?<![\w:-])text-(xs|sm|\[(\d*\.?\d+)(px|rem)\])(?![\w-])/g)].some((s) => (s[2] ? parseFloat(s[2]) * (s[3] === "rem" ? 16 : 1) : TW_PX[s[1]]) < 16);
        if (small) h.push({ file: f.rel, line: lineOf(f.text, m.index) });
      }
    }
    counts["small-inputs"] = h.length;
    if (h.length) add("small-inputs", h, `Text boxes and dropdowns with a font size under 16 px in ${where(h)}: phones zoom the whole page in when someone taps them. Use at least 16 px (1rem) on input, select and textarea; in Tailwind that is text-base (a smaller size behind a screen-size prefix, like md:text-sm, is fine).`);
  }

  // 10. outline: none with no focus-visible anywhere
  {
    const h = hits(/(?<![\w-])outline\s*:\s*(?:none|0)(?![\w.-])|(?<![\w-])outline-none(?![\w-])/g);
    counts["outline-none"] = h.length;
    if (h.length && !files.some((f) => /focus-visible/.test(f.text))) {
      add("outline-none", h, `The outline is removed in ${where(h)} and no :focus-visible style exists anywhere, so keyboard users lose the focus ring and cannot see where they are. Add a visible :focus-visible style (for example a 2 px outline in the accent colour).`);
    }
  }

  // 11. Colour tokens that sprawled: different names for the same colour, or too many to choose from
  {
    const rgb = (v) => {
      let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
      if (m) {
        const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
        return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
      }
      m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*1(?:\.0+)?\s*)?\)$/i.exec(v);
      return m ? [m[1], m[2], m[3]].map(Number) : null;
    };
    // The first definition of each name: a dark theme redefining the same name is the right way to theme.
    const tokens = new Map();
    for (const x of hits(/(?<![\w-])(--[\w-]+)\s*:\s*([^;}\n]+)/g)) {
      const c = rgb(x.m[2].replace(/!important/i, "").trim());
      if (c && !tokens.has(x.m[1])) tokens.set(x.m[1], c);
    }
    const list = [...tokens.entries()];
    const pairs = [];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++)
        if (!(KIT_ROLES.has(list[i][0]) && KIT_ROLES.has(list[j][0])) && list[i][1].every((v, k) => Math.abs(v - list[j][1][k]) <= 3)) pairs.push([list[i][0], list[j][0]]);
    counts["token-sprawl"] = Math.max(pairs.length, list.length > 60 ? list.length : 0);
    if (pairs.length >= 3) {
      later.push(`${pairs.length} pairs of colour tokens with different names and the same colour (${pairs.slice(0, 3).map((p) => p.join(" = ")).join(", ")}...). Keep one name per colour and make the rest aliases (var(--...)) or delete them. ${ONPURPOSE}`);
    }
    if (list.length > 60) later.push(`${list.length} colour tokens: too many to choose from, so each new screen adds another. Keep a short palette (a scale per brand colour plus a few roles: background, text, accent, danger). ${ONPURPOSE}`);
  }

  // 12. Too many font sizes
  {
    const sizes = new Set();
    // One name per size (2.29.6): 14px, 0.875rem and text-sm were three sizes, so a project using both CSS and Tailwind was
    // told it had too many.
    for (const x of hits(/(?<![\w-])font-size\s*:\s*(\d*\.?\d+)(px|rem|em)\b/gi)) sizes.add(sizeName(x.m[1], x.m[2]));
    for (const x of hits(/(?<![\w-])text-(?:(xs|sm|base|lg|[2-9]?xl)|\[(\d*\.?\d+)(px|rem|em)\])(?![\w-])/g)) sizes.add(x.m[1] ? `${TW_PX[x.m[1]]}px` : sizeName(x.m[2], x.m[3]));
    counts["type-scale"] = sizes.size;
    if (sizes.size > 8) later.push(`${sizes.size} different font sizes (${[...sizes].slice(0, 8).join(", ")}...). Use a type scale of six to eight sizes, kept as tokens, so headings and text feel like one system. ${ONPURPOSE}`);
  }

  return { later, counts };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  const root = resolve(a.includes("--project") ? a[a.indexOf("--project") + 1] : ".");
  if (!existsSync(root)) {
    console.log(`Craft: could not check anything, because the folder ${root} does not exist. Point --project at the app's folder.`);
    process.exit(1);
  }
  const r = checkCraft(root);
  if (!r.later.length) console.log("Craft: nothing generic found.");
  else {
    console.log(`Craft: ${r.later.length} things to look at`);
    for (const l of r.later) console.log(`Later: ${l}`);
  }
  process.exit(0);
}
