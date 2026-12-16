// Style library: a large, searchable set of design directions so "make it look high end" has a real starting point instead
// of the generic look. It reads the vetted design tables in library/ui-ux-pro-max/ (89 UI styles, 194 colour palettes by
// product type, 74 font pairings, 194 product types with the styles that suit them, 141 UX rules; MIT, see NOTICE.md there) and
// adds the kit's own rules: every palette is contrast-checked (WCAG) before it is offered and nudged only where it fails, and
// the chosen combination is written as a complete DESIGN.md (every section the design check and the UI reviewer expect) and as
// CSS custom properties. Every cell of the tables is DATA: their "AI prompt" column is never printed.
// Run: node style-library.mjs --match "<what it is, who it is for, apps they like>" [--limit 3]
//      node style-library.mjs --list styles|palettes|fonts|ux [--match "<words>"] [--limit 10]
//      node style-library.mjs --show style:<n>|palette:<n>|fonts:<n>
//      node style-library.mjs --write --style <n> --palette <n> --fonts <n> [--refs "Linear, Stripe"] --project <dir>
//      node style-library.mjs --css|--preview <file.html> --style <n> --palette <n> --fonts <n>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { contrast, ensureContrast } from "./design-check.mjs";
import { iconSection } from "./icon-check.mjs";

const LIB = fileURLToPath(new URL("../library/ui-ux-pro-max/", import.meta.url));

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n") {
      row.push(cur.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      cur = "";
    } else cur += c;
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  const [head, ...body] = rows;
  return body.filter((r) => r.length > 2).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

let cache = null;
export function loadLibrary(dir = LIB) {
  if (cache && dir === LIB) return cache;
  const read = (f) => (existsSync(join(dir, f)) ? parseCsv(readFileSync(join(dir, f), "utf8")) : []);
  const lib = {
    styles: read("styles.csv").filter((s) => !/deprecated|retired/i.test(s.Status ?? "")),
    palettes: read("colors.csv"),
    fonts: read("typography.csv"),
    products: read("products.csv"),
    ux: read("ux-guidelines.csv"),
  };
  if (dir === LIB) cache = lib;
  return lib;
}

const STOP = new Set("a an and the of for to in on with app apps site website page that this is are be it its our my your their like want make made build".split(" "));
export const words = (s) => (String(s ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 2 && !STOP.has(w));
const overlap = (q, text) => {
  const t = new Set(words(text));
  return q.filter((w) => t.has(w) || (w.length > 4 && [...t].some((x) => x.startsWith(w.slice(0, 5))))).length;
};

// ---------- colours ----------
const HEX = /^#[0-9a-f]{6}$/i;
const PAIRS = [
  ["text on background", "Foreground", "Background", 4.5],
  ["muted text on background", "Muted Foreground", "Background", 4.5],
  ["button text on accent", "On Primary", "Primary", 4.5],
  ["accent against background", "Primary", "Background", 3],
  ["focus ring against background", "Ring", "Background", 3],
  ["text on cards", "Card Foreground", "Card", 4.5],
  ["error text on background", "Destructive", "Background", 4.5],
];
export function paletteChecks(p) {
  return PAIRS.filter(([, a, b]) => HEX.test(p[a] ?? "") && HEX.test(p[b] ?? "")).map(([name, a, b, min]) => ({ name, fg: a, bg: b, min, ratio: Math.round(contrast(p[a], p[b]) * 100) / 100, ok: contrast(p[a], p[b]) >= min }));
}
// The palette as the kit uses it: every pair readable. Colours that fail are nudged (same hue, lighter or darker) and listed.
export function safePalette(p) {
  const out = { ...p };
  const changed = [];
  for (const [name, a, b, min] of PAIRS) {
    if (!HEX.test(out[a] ?? "") || !HEX.test(out[b] ?? "")) continue;
    const r = ensureContrast(out[a], out[b], min);
    if (r.adjusted) {
      changed.push(`${name}: ${out[a]} -> ${r.hex}`);
      out[a] = r.hex;
    }
  }
  return { palette: out, changed };
}

// ---------- dark theme ----------
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hexOf = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => { const [x, y] = [rgbOf(a), rgbOf(b)]; return hexOf(x.map((v, i) => v + (y[i] - v) * t)); };
function hslOf([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hexHsl(h, s, l) {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); };
  return hexOf(s === 0 ? [l * 255, l * 255, l * 255] : [f(h + 1 / 3), f(h), f(h - 1 / 3)]);
}
// The kit's own house rules for a dark theme (a choice made here, not a standard): it is derived, not an inversion. The
// background is a very dark neutral tinted slightly toward the Primary hue (never pure black); cards sit LIGHTER than the
// background (elevation is lightness); text is near-white tinted toward the hue (never pure white); muted text is a lighter
// grey; accent, highlight and focus keep their hue but are lifted to 3:1 on the dark background; borders stay low contrast
// (input borders get their 3:1 separately); error is lifted to 4.5:1. The same contrast pairs as the light theme then run.
export function darkPalette(p) {
  const ok = (k) => HEX.test(p[k] ?? "");
  const [hue, sat] = hslOf(rgbOf(ok("Primary") ? p.Primary : "#808080"));
  const tint = Math.min(0.3, sat * 0.4);
  const bg = hexHsl(hue, tint, 0.075);
  const fg = hexHsl(hue, Math.min(0.2, tint), 0.94);
  const keep = (k, l, minS = 0) => { const [h, s] = hslOf(rgbOf(p[k])); return hexHsl(h, Math.max(s, minS), l); };
  const d = { ...p, Background: bg, Card: mix(bg, fg, 0.06), Foreground: fg, "Card Foreground": fg, "Muted Foreground": hexHsl(hue, Math.min(0.1, tint), 0.7) };
  if (ok("Primary")) d.Primary = keep("Primary", Math.max(hslOf(rgbOf(p.Primary))[2], 0.6));
  if (ok("Secondary")) d.Secondary = hslOf(rgbOf(p.Secondary))[2] > 0.85 ? mix(bg, fg, 0.12) : keep("Secondary", 0.65);
  if (ok("Accent")) d.Accent = keep("Accent", 0.65);
  if (ok("Ring")) d.Ring = keep("Ring", 0.65);
  if (ok("Destructive")) d.Destructive = keep("Destructive", 0.68);
  if (ok("Border")) d.Border = mix(bg, fg, 0.14);
  if (ok("Primary")) d["On Primary"] = contrast(bg, d.Primary) >= contrast("#ffffff", d.Primary) ? bg : "#ffffff";
  if (ok("Popover")) d.Popover = d.Card;
  if (ok("Popover Foreground")) d["Popover Foreground"] = fg;
  if (ok("Muted")) d.Muted = mix(bg, fg, 0.1);
  // Accent, focus ring and error are lifted by ensureContrast inside safePalette below, which reports what it moved.
  return safePalette(d);
}

// ---------- search ----------
export function search(kind, query, limit = 10) {
  const lib = loadLibrary();
  const q = words(query);
  const fields = {
    styles: (s) => overlap(q, `${s["Style Category"]} ${s.Keywords} ${s.Aliases}`) * 2 + overlap(q, s["Best For"]) * 3 - overlap(q, s["Do Not Use For"]) * 3,
    palettes: (p) => overlap(q, p["Product Type"]) * 3 + overlap(q, p.Notes),
    fonts: (f) => overlap(q, f["Mood/Style Keywords"]) * 2 + overlap(q, f["Best For"]) * 3 + overlap(q, f["Font Pairing Name"]),
    ux: (u) => overlap(q, `${u.Category} ${u.Issue}`) * 2 + overlap(q, u.Description),
    products: (p) => overlap(q, p["Product Type"]) * 3 + overlap(q, p.Keywords) * 2,
  }[kind];
  const list = lib[kind];
  if (!q.length) return list.slice(0, limit).map((item) => ({ item, score: 0 }));
  return list.map((item) => ({ item, score: fields(item) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}

const nameOf = (s) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function stylesNamed(list, text) {
  const wanted = String(text ?? "").split(/\+|,/).map(nameOf).filter(Boolean);
  return list.filter((s) => wanted.some((w) => nameOf(s["Style Category"]).includes(w) || w.includes(nameOf(s["Style Category"]))));
}

// Whole directions: a style, a palette and a font pairing that fit together and fit the product.
export function match(query, limit = 3) {
  const lib = loadLibrary();
  const product = search("products", query, 1)[0]?.item ?? null;
  const recommended = product ? stylesNamed(lib.styles, `${product["Primary Style Recommendation"]}, ${product["Secondary Styles"]}`) : [];
  // Styles recommended for this kind of product come first; keyword matches fill the rest.
  const ranked = search("styles", query, 30).map((x) => ({ ...x, score: x.score + (recommended.includes(x.item) ? 10 : 0) }));
  for (const s of recommended) if (!ranked.some((x) => x.item === s)) ranked.push({ item: s, score: 10 });
  ranked.sort((a, b) => b.score - a.score);
  // Each option gets its own readable palette (until 2.29.1 all three shared one): the product's own palette first, then the
  // best matches for the words, then those for the option's style, then any readable one.
  const passes = (p) => paletteChecks(p).every((c) => c.ok);
  const exact = product ? lib.palettes.find((p) => p["Product Type"] === product["Product Type"]) : null;
  const byQuery = search("palettes", query, 20).map((x) => x.item);
  const usedPalettes = new Set();
  const paletteFor = (style) => {
    const options = [exact, ...byQuery, ...search("palettes", `${style.Keywords} ${style["Best For"]}`, 20).map((x) => x.item), ...lib.palettes];
    const p = options.find((x) => x && passes(x) && !usedPalettes.has(x.No)) ?? exact ?? lib.palettes.find(passes);
    usedPalettes.add(p?.No);
    return p;
  };
  const used = new Set();
  return ranked.slice(0, limit).map(({ item: style, score }) => {
    const palette = paletteFor(style);
    const fonts = search("fonts", `${query} ${style.Keywords} ${style["Style Category"]}`, 10).map((x) => x.item).find((f) => !used.has(f.No)) ?? lib.fonts[0];
    used.add(fonts?.No);
    return { style, palette, fonts, product, score, why: [product ? `suits "${product["Product Type"]}"` : null, recommended.includes(style) ? "recommended for that kind of product" : null, `matches: ${words(style["Best For"]).filter((w) => words(query).includes(w)).slice(0, 4).join(", ") || "the style words"}`].filter(Boolean) };
  });
}

// ---------- output ----------
const varsOf = (s) => Object.fromEntries([...String(s["Design System Variables"] ?? "").matchAll(/--([a-z-]+)\s*:\s*([^,]+)/gi)].map((m) => [m[1].toLowerCase(), m[2].trim()]));

export function designMd({ style, palette, fonts }, refs = "") {
  const { palette: p, changed } = safePalette(palette);
  const v = varsOf(style);
  const { palette: dk, changed: dChanged } = darkPalette(p);
  const L = [
    "# Design",
    "",
    `<!-- written by style-library.mjs from style ${style.No} "${style["Style Category"]}", palette ${palette.No} (${palette["Product Type"]}), fonts ${fonts.No} "${fonts["Font Pairing Name"]}". Edit freely; keep the headings. -->`,
    "",
    "## Feel",
    "",
    `${style["Style Category"]}: ${style.Keywords}.`,
    `Best for: ${style["Best For"]}. Avoid it for: ${style["Do Not Use For"]}.`,
    "",
    "## Colors",
    "",
    `background: ${p.Background}`,
    `surface: ${p.Card}`,
    `text: ${p.Foreground}`,
    `muted: ${p["Muted Foreground"]}`,
    `accent: ${p.Primary}`,
    `on-accent: ${p["On Primary"]}`,
    `secondary: ${p.Secondary}`,
    `highlight: ${p.Accent}`,
    `border: ${p.Border}`,
    `input-border: ${HEX.test(p.Border ?? "") ? ensureContrast(p.Border, p.Background, 3).hex : p["Muted Foreground"]}`,
    `focus: ${p.Ring}`,
    `error: ${p.Destructive}`,
    "",
    "`border` is for dividers and cards (decorative); fields, checkboxes and other controls use `input-border` (3:1, WCAG 1.4.11).",
    "",
    `Every pair above was checked against WCAG 2.2 AA (text 4.5:1, accent and focus ring 3:1).${changed.length ? ` Adjusted to pass: ${changed.join("; ")}.` : ""}`,
    palette.Notes ? `Palette notes: ${palette.Notes}` : "",
    "",
    "Dark theme: derived, not inverted (the kit's own rules: a very dark background tinted toward the accent hue, cards lighter than the background, near-white text, low-contrast borders).",
    `- dark background: ${dk.Background}`,
    `- dark surface: ${dk.Card}`,
    `- dark text: ${dk.Foreground}`,
    `- dark muted: ${dk["Muted Foreground"]}`,
    `- dark accent: ${dk.Primary}`,
    `- dark on-accent: ${dk["On Primary"]}`,
    `- dark secondary: ${dk.Secondary}`,
    `- dark highlight: ${dk.Accent}`,
    `- dark border: ${dk.Border}`,
    `- dark input-border: ${HEX.test(dk.Border ?? "") ? ensureContrast(dk.Border, dk.Background, 3).hex : dk["Muted Foreground"]}`,
    `- dark focus: ${dk.Ring}`,
    `- dark error: ${dk.Destructive}`,
    `Every dark pair passed the same checks as the light theme.${dChanged.length ? ` Adjusted to pass: ${dChanged.join("; ")}.` : ""} Switch with \`data-theme="dark"\` or follow the system setting.`,
    "",
    "## Type",
    "",
    `Headings: ${fonts["Heading Font"]}. Body: ${fonts["Body Font"]} (${fonts["Font Pairing Name"]}: ${fonts["Mood/Style Keywords"]}).`,
    `Load: ${fonts["Google Fonts URL"]} (open-licensed Google Fonts; self-host them for speed and privacy).`,
    "Other scripts: if the plan has a language these fonts can't write (Arabic, Hebrew, Hindi, Thai, Chinese, Japanese, Korean ...), add its Noto font (Noto Sans Arabic, Noto Sans JP ...) after each font in the stack.",
    "Size scale (1.25 ratio, 16 px base): 12, 14, 16, 20, 25, 31, 39 px. Body text never below 16 px; line height 1.5 for text, 1.2 for headings.",
    "Tokens: --text-xs to --text-3xl, each with a matching --leading-* and --tracking-*; headings tighter tracking, body 0; numbers in tables use tabular figures (`.tabular`).",
    "",
    "## Spacing",
    "",
    `Scale: 4, 8, 12, 16, 24, 32, 48, 64 px.${v.spacing ? ` Section spacing for this style: ${v.spacing}.` : ""}`,
    "",
    "## Components",
    "",
    `Corners: ${v["border-radius"] ?? "8px"}. Shadows: ${v.shadow ?? "subtle, one level"}.${v["font-weight"] ? ` Weights: ${v["font-weight"]}.` : ""}`,
    "Buttons: one primary (accent with on-accent text) per screen, secondary as outline; at least 44 px tall on touch screens.",
    "Inputs: a visible label above every field, a border that has 3:1 contrast, errors in text under the field (never colour alone).",
    "Radius scale: --radius-sm, --radius-md (the style's radius), --radius-lg, --radius-full. Nested corners: inner radius = outer radius minus the padding between them, never below 0.",
    "Shadows come from the scale (--shadow-sm, --shadow-md, --shadow-lg: a tight contact layer plus a soft ambient one), never a single grey shadow under everything; in the dark theme elevation comes mostly from lighter surfaces.",
    "States: every interactive component specifies rest, hover, pressed, focus-visible, disabled and loading, using --color-accent-hover and --color-accent-active for the accent.",
    style["Effects & Animation"] ? `Effects: ${style["Effects & Animation"]}.` : "",
    "",
    iconSection(),
    "",
    "## Speed feel",
    "",
    "A tap shows a result or a pressed state within 100 ms; skeletons or the previous data instead of blank screens; actions save optimistically; images and embeds reserve their space so nothing jumps; one spinner at most per screen.",
    "Motion: durations from the tokens (--duration-fast 120 ms, --duration 180 ms, --duration-slow 260 ms); --ease-out for things that respond to a person; animate only transform and opacity; never `transition: all`.",
    "",
    "## Accessibility",
    "",
    "Target: WCAG 2.2 AA. Every screen works by keyboard alone with a focus ring that is always visible (2 px or more, in the focus colour) and never hidden behind sticky headers or banners. Tap targets at least 24 by 24 px (44 recommended). Text can grow to 200% and the layout reflows at 320 px wide without sideways scrolling. Motion respects \"reduce motion\". Colour is never the only signal. Images have text alternatives; forms have labels, clear errors and no re-typing of information already given; sign-in never needs a memory puzzle and allows paste and password managers.",
    "",
    "## References",
    "",
    refs ? `Apps the owner likes: ${refs}. What to take from each: (fill in after looking at them).` : "Apps the owner likes: (ask, then write what to take from each).",
    `Style origin: ${style["Era/Origin"] ?? "modern"}.${style["Accessibility"] ? ` Accessibility notes for this style: ${style.Accessibility}.` : ""}`,
    "",
    "## Quality bar",
    "",
    "One primary action per screen; a clear visual hierarchy; a real empty, loading and error state on every screen; no placeholder text; specific wording (\"Save recipe\", not \"Submit\"); motion short and subtle; nothing that looks like an unstyled browser default.",
    "",
  ];
  return { text: L.filter((x, i) => x !== "" || L[i - 1] !== "").join("\n"), changed };
}

// Hover and pressed accents move AWAY from the on-accent text colour (darker under light text, lighter under dark text), so the
// button's label only gains contrast as it is pressed. Until 2.29.1 they moved toward the page's text colour, which on a dark
// accent with white text made the hover state fail 4.5:1 (audit 5, N-4).
// 2.29.7: a near-black accent under white text (or a white one under dark text) has nowhere further to go, and its states came
// out a few steps from the resting colour. When a step would be under 12 (of 255) on every channel, both states move toward
// the label instead, by the least that still shows: 13 steps on the channel that differs most for hover, twice that for
// pressed. Those accents start at 10:1 or more, so the label keeps 7:1 (style.test.mjs checks all 194 palettes).
const lighter = (a, b) => contrast(a, "#000000") > contrast(b, "#000000");
const channels = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const apart = (a, b) => Math.max(...channels(a).map((v, i) => Math.abs(v - channels(b)[i])));
function statesOf(q) {
  const away = [0.14, 0.26].map((t) => mix(q.Primary, lighter(q["On Primary"], q.Primary) ? "#000000" : "#ffffff", t));
  if (!HEX.test(q.Primary ?? "") || Math.min(apart(q.Primary, away[0]), apart(away[0], away[1])) >= 12) return away;
  const t = Math.min(0.5, 13 / Math.max(1, apart(q.Primary, q["On Primary"])));
  return [t, 2 * t].map((x) => mix(q.Primary, q["On Primary"], x));
}

export function tokensCss({ style, palette, fonts }) {
  const { palette: p } = safePalette(palette);
  const v = varsOf(style);
  const { palette: dk } = darkPalette(p);
  const colors = (q, ind) => [
    ["bg", q.Background], ["surface", q.Card], ["text", q.Foreground], ["muted", q["Muted Foreground"]], ["accent", q.Primary],
    ...statesOf(q).map((c, i) => [i ? "accent-active" : "accent-hover", c]),
    ["on-accent", q["On Primary"]], ["secondary", q.Secondary], ["highlight", q.Accent], ["border", q.Border],
    ["input-border", HEX.test(q.Border ?? "") ? ensureContrast(q.Border, q.Background, 3).hex : q["Muted Foreground"]],
    ["focus", q.Ring], ["error", q.Destructive],
  ].map(([k, val]) => `${ind}--color-${k}: ${val};`).join("\n");
  const px = Number(/(\d+(?:\.\d+)?)\s*px/.exec(v["border-radius"] ?? "")?.[1] ?? 8);
  const shadows = (a) => `  --shadow-sm: 0 1px 2px rgb(0 0 0 / ${a[0]}), 0 1px 3px rgb(0 0 0 / ${a[1]});
  --shadow-md: 0 2px 4px rgb(0 0 0 / ${a[2]}), 0 8px 16px rgb(0 0 0 / ${a[3]});
  --shadow-lg: 0 4px 8px rgb(0 0 0 / ${a[4]}), 0 20px 40px rgb(0 0 0 / ${a[5]});`;
  // Dark shadows are stronger than the light ones: on a near-black page a faint shadow is invisible (until 2.29.1 they were
  // 0.02 to 0.05). Depth in the dark theme still comes mostly from lighter surfaces; the shadow only marks the edge.
  const darkBlock = (sel, ind) => `${ind}${sel} {\n${colors(dk, ind + "  ")}\n${shadows([0.3, 0.2, 0.3, 0.35, 0.35, 0.45]).replace(/^/gm, ind)}\n${ind}}`;
  return `:root {
  color-scheme: light dark;
${colors(p, "  ")}
  --font-heading: "${fonts["Heading Font"]}", system-ui, sans-serif;
  --font-body: "${fonts["Body Font"]}", system-ui, sans-serif;
  --radius: ${px}px;
  --radius-sm: ${Math.round(px * 0.5)}px; --radius-md: ${px}px; --radius-lg: ${Math.round(px * 1.5)}px; --radius-full: 9999px;
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-5: 24px; --space-6: 32px; --space-7: 48px; --space-8: 64px;
  --text-xs: 12px; --text-sm: 14px; --text-md: 16px; --text-lg: 20px; --text-xl: 25px; --text-2xl: 31px; --text-3xl: 39px;
  --leading-xs: 1.5; --leading-sm: 1.5; --leading-md: 1.5; --leading-lg: 1.4; --leading-xl: 1.25; --leading-2xl: 1.2; --leading-3xl: 1.1;
  --tracking-xs: 0; --tracking-sm: 0; --tracking-md: 0; --tracking-lg: -0.01em; --tracking-xl: -0.015em; --tracking-2xl: -0.02em; --tracking-3xl: -0.025em;
${shadows([0.06, 0.04, 0.05, 0.07, 0.05, 0.1])}
  --duration-fast: 120ms;
  --duration: 180ms;
  --duration-slow: 260ms;
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
}
@media (prefers-color-scheme: dark) {
${darkBlock(':root:not([data-theme="light"])', "  ")}
}
${darkBlock(':root[data-theme="dark"]', "")}
.tabular { font-variant-numeric: tabular-nums; }
:focus-visible { outline: 2px solid var(--color-focus); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
}
`;
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export function previewHtml(combos) {
  // Each option in its light theme and, below it, the dark theme the kit derives (since 2.29.1).
  const card = (c, p, label) => `<section style="background:${p.Background};color:${p.Foreground};border:1px solid ${p.Border};border-radius:12px;padding:24px;margin:16px 0">
<p style="color:${p["Muted Foreground"]};margin:0">${label}</p>
<h2 style="font-family:'${esc(c.fonts["Heading Font"])}',serif;font-weight:600;margin:.2em 0">${esc(c.style["Style Category"])}</h2>
<p style="font-family:'${esc(c.fonts["Body Font"])}',sans-serif">${esc(c.style.Keywords)}</p>
<p style="color:${p["Muted Foreground"]}">Fonts: ${esc(c.fonts["Heading Font"])} + ${esc(c.fonts["Body Font"])}. Palette: ${esc(c.palette["Product Type"])}.</p>
<button style="background:${p.Primary};color:${p["On Primary"]};border:0;border-radius:8px;padding:12px 20px;font-size:16px;font-weight:500">Primary action</button>
<button style="background:transparent;color:${p.Foreground};border:1px solid ${p.Border};border-radius:8px;padding:12px 20px;font-size:16px;margin-left:8px">Secondary</button>
<div style="display:flex;gap:8px;margin-top:16px">${["Background", "Card", "Primary", "Secondary", "Accent", "Destructive"].map((k) => `<span title="${k}" style="width:40px;height:40px;border-radius:8px;border:1px solid ${p.Border};background:${p[k]}"></span>`).join("")}</div>
</section>`;
  const cards = combos.map((c, i) => {
    const { palette: p } = safePalette(c.palette);
    return `${card(c, p, `Option ${i + 1}`)}\n${card(c, darkPalette(p).palette, `Dark theme of option ${i + 1}`)}`;
  });
  // The library's own Google Fonts address per pairing names the weights each font really has (css2 refuses a weight a
  // font lacks), so the preview shows the fonts as they will look, not at regular weight only.
  const fromUrl = (c) => (String(c.fonts["Google Fonts URL"] ?? "").split("?")[1] ?? "").split("&").filter((s) => /^family=/.test(s));
  const plain = (c) => [c.fonts["Heading Font"], c.fonts["Body Font"]].map((f) => `family=${encodeURIComponent(f).replace(/%20/g, "+")}`);
  const families = [...new Set(combos.flatMap((c) => (fromUrl(c).length ? fromUrl(c) : plain(c))))].map(esc).join("&");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Design options</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${families}&display=swap"></head>
<body style="font-family:system-ui,sans-serif;max-width:860px;margin:24px auto;padding:0 16px"><h1>Design options</h1><p>Pick the one that feels closest; everything can be adjusted after.</p>${cards.join("\n")}</body></html>`;
}

function pick(a) {
  const lib = loadLibrary();
  const get = (f) => (a.includes(f) ? a[a.indexOf(f) + 1] : undefined);
  const style = lib.styles.find((s) => s.No === get("--style")) ?? lib.styles[0];
  const palette = lib.palettes.find((p) => p.No === get("--palette")) ?? lib.palettes[0];
  const fonts = lib.fonts.find((f) => f.No === get("--fonts")) ?? lib.fonts[0];
  return { style, palette, fonts };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  const get = (f, d) => (a.includes(f) ? a[a.indexOf(f) + 1] : d);
  const limit = Number(get("--limit", 0)) || undefined;
  const lib = loadLibrary();
  if (!lib.styles.length) {
    console.log("The style library is missing (library/ui-ux-pro-max). Reinstall the plugin.");
    process.exit(1);
  }
  const line = {
    styles: (s) => `style ${s.No}: ${s["Style Category"]} — ${s.Keywords.slice(0, 90)}. Best for: ${s["Best For"].slice(0, 90)}`,
    palettes: (p) => `palette ${p.No}: ${p["Product Type"]} — bg ${p.Background}, text ${p.Foreground}, accent ${p.Primary}${paletteChecks(p).every((c) => c.ok) ? "" : " (needs a contrast fix)"}`,
    fonts: (f) => `fonts ${f.No}: ${f["Font Pairing Name"]} — ${f["Heading Font"]} + ${f["Body Font"]} (${f["Mood/Style Keywords"].slice(0, 70)})`,
    ux: (u) => `ux ${u.No} [${u.Severity}] ${u.Category}: ${u.Issue} — do: ${u.Do.slice(0, 100)}`,
  };
  const kind = a.includes("--list") ? get("--list") : null;
  if (kind && !line[kind]) {
    console.log("Use --list styles, --list palettes, --list fonts or --list ux.");
    process.exit(64);
  }
  if (kind) {
    for (const { item } of search(kind, get("--match", ""), limit ?? 10)) console.log(line[kind](item));
  } else if (a.includes("--show")) {
    const [k, n] = String(get("--show", "")).split(":");
    const list = { style: lib.styles, palette: lib.palettes, fonts: lib.fonts }[k] ?? [];
    const item = list.find((x) => x.No === n);
    if (!item) {
      console.log("Use --show style:<n>, palette:<n> or fonts:<n>.");
      process.exit(64);
    }
    for (const [key, value] of Object.entries(item)) if (key !== "AI Prompt Keywords" && value) console.log(`${key}: ${value}`);
    if (k === "palette") for (const c of paletteChecks(item)) console.log(`  ${c.ok ? "ok  " : "FAIL"} ${c.name}: ${c.ratio}:1 (needs ${c.min}:1)`);
  } else if (a.includes("--write")) {
    const root = resolve(get("--project", "."));
    const { text, changed } = designMd(pick(a), get("--refs", ""));
    writeFileSync(join(root, "DESIGN.md"), text);
    console.log(`DESIGN.md written.${changed.length ? ` Colours nudged for contrast: ${changed.join("; ")}.` : ""} Run design-check.mjs next.`);
  } else if (a.includes("--css")) console.log(tokensCss(pick(a)));
  else if (a.includes("--preview")) {
    const file = resolve(get("--preview"));
    const combos = a.includes("--match") ? match(get("--match"), limit ?? 3) : [pick(a)];
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, previewHtml(combos));
    console.log(`Preview written to ${file}. Open it for the owner.`);
  } else {
    const combos = match(get("--match", ""), limit ?? 3);
    if (!combos.length) console.log("Nothing matched: describe the product, who it is for and the feel you want.");
    combos.forEach((c, i) => {
      console.log(`Option ${i + 1}: ${c.style["Style Category"]} (style ${c.style.No}) + palette ${c.palette.No} (${c.palette["Product Type"]}) + fonts ${c.fonts.No} (${c.fonts["Heading Font"]} / ${c.fonts["Body Font"]})`);
      console.log(`  Feel: ${c.style.Keywords.slice(0, 120)}`);
      console.log(`  Why: ${c.why.join("; ")}`);
      console.log(`  Write it: --write --style ${c.style.No} --palette ${c.palette.No} --fonts ${c.fonts.No}`);
    });
  }
}
