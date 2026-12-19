// Checks a project's DESIGN.md (the design brief every screen follows): it must exist for projects with a screen, hold the
// sections that keep a product looking like one product, and its declared colors must have readable contrast.
// Run: node design-check.mjs --project <dir>    Exit 1 when something is missing; prints what to fix. Reads files only.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SECTIONS = [
  ["feel", /feel|personality|tone/i],
  ["colors", /color|colour|palette/i],
  ["type", /font|typograph|\btype\b/i],
  ["spacing", /spacing|space scale/i],
  ["components", /component|button|input/i],
  ["speed feel", /speed|snappy|perceived|responsiv/i],
  ["accessibility", /accessib|a11y|wcag/i],
  ["references", /reference|inspir|apps we like/i],
  ["quality bar", /quality bar|polish/i],
];

function hexToRgb(h) {
  let s = h.replace("#", "");
  if (s.length === 3) s = [...s].map((c) => c + c).join("");
  const n = parseInt(s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luminance([r, g, b]) {
  const f = (v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a, b) {
  const [l1, l2] = [luminance(hexToRgb(a)), luminance(hexToRgb(b))].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

// Nudge a colour lighter or darker (keeping its hue) until it has at least `min` contrast against `bg`. Returns the
// original when it already passes, so a palette is only changed where it has to be.
const toHex = ([r, g, b]) => "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslToRgb([h, s, l]) {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => {
    t = (t + 1) % 1;
    return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p);
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
export function ensureContrast(fg, bg, min) {
  if (contrast(fg, bg) >= min) return { hex: fg, adjusted: false };
  const [h, s, l0] = rgbToHsl(hexToRgb(fg));
  const darker = luminance(hexToRgb(bg)) > 0.18; // light background: go darker; dark background: go lighter
  for (let step = 1; step <= 100; step++) {
    const l = Math.max(0, Math.min(1, l0 + (darker ? -step : step) / 100));
    const hex = toHex(hslToRgb([h, s, l]));
    if (contrast(hex, bg) >= min) return { hex, adjusted: true };
  }
  return { hex: darker ? "#000000" : "#ffffff", adjusted: true };
}

// ---------- reading a written colour ----------
// A colour as the brief writes it -> { rgb: [r, g, b] (0-255), a } or null when this check cannot read that format.
const num = (v, whole) => (v.endsWith("%") ? (parseFloat(v) / 100) * whole : parseFloat(v));
function hueDeg(v) {
  const n = parseFloat(v);
  if (/turn$/i.test(v)) return n * 360;
  if (/rad$/i.test(v)) return (n * 180) / Math.PI;
  if (/grad$/i.test(v)) return n * 0.9;
  return n;
}
function oklabToRgb(L, A, B) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return lin.map((c) => 255 * Math.max(0, Math.min(1, c <= 0.0031308 ? 12.92 * c : 1.055 * Math.abs(c) ** (1 / 2.4) - 0.055)));
}
export function parseColor(text) {
  const t = String(text).trim();
  let m = /^#([0-9a-f]{3,8})$/i.exec(t);
  if (m) {
    let h = m[1];
    if (![3, 4, 6, 8].includes(h.length)) return null;
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return { rgb: [n(0), n(2), n(4)], a: h.length === 8 ? n(6) / 255 : 1 };
  }
  m = /^(rgba?|hsla?|oklch|oklab)\(([^()]*)\)$/i.exec(t);
  if (!m) return null;
  const parts = m[2].split("/");
  if (parts.length > 2) return null;
  const args = parts[0].trim().split(/[\s,]+/).filter(Boolean);
  let alpha = parts[1] !== undefined ? parts[1].trim() : undefined;
  if (alpha === undefined && args.length === 4) alpha = args.pop();
  if (args.length !== 3 || args.some((x) => !/^[-+]?(\d+\.?\d*|\.\d+)(%|deg|rad|grad|turn)?$/i.test(x))) return null;
  const a = alpha === undefined ? 1 : Math.max(0, Math.min(1, num(alpha, 1)));
  if (Number.isNaN(a)) return null;
  const kind = m[1].toLowerCase();
  let rgb;
  if (kind.startsWith("rgb")) rgb = args.map((x) => Math.max(0, Math.min(255, num(x, 255))));
  else if (kind.startsWith("hsl")) rgb = hslToRgb([(((hueDeg(args[0]) % 360) + 360) % 360) / 360, Math.max(0, Math.min(1, num(args[1], 1) / (args[1].endsWith("%") ? 1 : 100))), Math.max(0, Math.min(1, num(args[2], 1) / (args[2].endsWith("%") ? 1 : 100)))]);
  else if (kind === "oklab") rgb = oklabToRgb(num(args[0], 1), num(args[1], 0.4), num(args[2], 0.4));
  else {
    const h = (hueDeg(args[2]) * Math.PI) / 180;
    const c = num(args[1], 0.4);
    rgb = oklabToRgb(num(args[0], 1), c * Math.cos(h), c * Math.sin(h));
  }
  return rgb.some(Number.isNaN) ? null : { rgb, a };
}
const over = (fg, bg) => fg.rgb.map((c, i) => c * fg.a + bg[i] * (1 - fg.a));
const ratio = (x, y) => {
  const [l1, l2] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (l1 + 0.05) / (l2 + 0.05);
};

// What each theme must satisfy: [colour, against which colour, minimum contrast].
const PAIRS = [
  ["text", "background", 4.5],
  ["muted", "background", 4.5],
  ["accent", "background", 3],
  ["error", "background", 4.5],
  ["success", "background", 3],
  ["warning", "background", 3],
  ["on-accent", "accent", 4.5],
  ["focus", "background", 3],
  ["input-border", "background", 3],
];

export function checkDesign(text) {
  const problems = [];
  for (const [name, re] of SECTIONS) if (!new RegExp(`^#{1,4}[^\\n]*(${re.source})`, "im").test(text)) problems.push(`DESIGN.md has no "${name}" heading`);
  // Every "name: value" line whose value is a colour in any common notation. light: { name: value }, dark: the same for "dark name".
  const light = {};
  const dark = {};
  const VALUE = "(#[0-9a-f]{3,8}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\\([^)\\n]*\\))";
  for (const m of text.matchAll(new RegExp(`^[\\s>*-]*\\**([a-z][a-z -]{1,24}?)\\**\\s*[:=]\\s*\`?${VALUE}(?![\\w#(])`, "gim"))) {
    const key = m[1].trim().toLowerCase();
    const d = /^dark(?:[ -](?:mode|theme))?[ -]+(.+)$/.exec(key);
    (d ? dark : light)[(d ? d[1] : key).replace(/\s+/g, "-")] = { label: key, value: m[2] };
  }
  const at = (set, name) => set[name] ?? Object.entries(set).find(([k]) => k.startsWith(name))?.[1];
  if (!at(light, "background") && !at(light, "bg") && !at(light, "surface")) problems.push("DESIGN.md does not declare a background color like `background: #ffffff`");
  else if (!at(light, "text")) problems.push("DESIGN.md does not declare a text color like `text: #111111`");
  for (const [theme, set] of [["", light], ["dark ", dark]]) {
    const bgEntry = at(set, "background") ?? (theme ? undefined : at(set, "bg") ?? at(set, "surface"));
    if (!bgEntry) {
      if (theme && Object.keys(set).length) problems.push("DESIGN.md has dark theme colors but no `dark background: #111111`, so they were not checked");
      continue;
    }
    const pbg = parseColor(bgEntry.value);
    if (!pbg) {
      problems.push(`${bgEntry.label} ${bgEntry.value} is written in a color format this check cannot read, so ${theme}colors were not checked. Write it as #rrggbb, rgb(), hsl() or oklch().`);
      continue;
    }
    const bg = over(pbg, [255, 255, 255]);
    for (const [name, against, min] of PAIRS) {
      const entry = at(set, name);
      if (!entry) continue;
      const onEntry = against === "background" ? bgEntry : at(set, against);
      if (!onEntry) continue;
      const fg = parseColor(entry.value);
      const under = onEntry === bgEntry ? { rgb: bg, a: 1 } : parseColor(onEntry.value);
      if (!fg || !under) {
        problems.push(`${(fg ? onEntry : entry).label} ${(fg ? onEntry : entry).value} is written in a color format this check cannot read, so it was not checked. Write it as #rrggbb, rgb(), hsl() or oklch().`);
        continue;
      }
      const ground = against === "background" ? bg : over(under, bg);
      const r = ratio(over(fg, ground), ground);
      if (r < min) problems.push(`${entry.label} ${entry.value} on ${against === "background" ? "background" : onEntry.label} ${onEntry.value} has contrast ${r.toFixed(1)}:1, needs at least ${min}:1`);
    }
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--project");
  const root = resolve(i >= 0 ? args[i + 1] : ".");
  const p = join(root, "DESIGN.md");
  if (!existsSync(p)) {
    console.log("No DESIGN.md. A project with a screen needs one (the spec workflow writes it).");
    process.exit(1);
  }
  const problems = checkDesign(readFileSync(p, "utf8"));
  console.log(problems.length ? problems.map((x) => `- ${x}`).join("\n") : "DESIGN.md has every section and its colors are readable.");
  process.exit(problems.length ? 1 : 0);
}
