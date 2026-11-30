// The style library: the vetted tables load, every offered palette is readable, matching gives sensible directions, and
// what it writes passes the kit's own design check. Run: node --test plugins/starter-kit/scripts/style.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { darkPalette, designMd, loadLibrary, match, paletteChecks, parseCsv, previewHtml, safePalette, search, tokensCss } from "./style-library.mjs";
import { checkDesign, contrast, ensureContrast } from "./design-check.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const LIB = join(HERE, "..", "library", "ui-ux-pro-max");
const CLI = join(HERE, "style-library.mjs");

test("the vetted tables are present with their license and notice, and load in full", () => {
  for (const f of ["LICENSE", "NOTICE.md", "styles.csv", "colors.csv", "typography.csv", "products.csv", "ux-guidelines.csv"]) assert.ok(existsSync(join(LIB, f)), f);
  assert.match(readFileSync(join(LIB, "LICENSE"), "utf8"), /MIT License/);
  assert.match(readFileSync(join(LIB, "NOTICE.md"), "utf8"), /8db36338810d0942567b97ce439affd1619fcf31/);
  const lib = loadLibrary();
  assert.ok(lib.styles.length >= 80, `styles: ${lib.styles.length}`);
  assert.equal(lib.palettes.length, 194);
  assert.equal(lib.fonts.length, 74);
  assert.equal(lib.products.length, 194);
  assert.equal(lib.ux.length, 141);
  assert.ok(lib.styles.every((s) => s["Style Category"] && s.No));
});

test("the CSV reader handles quotes, commas and doubled quotes inside cells", () => {
  const rows = parseCsv('No,Name,Notes\n1,"A, B","He said ""hi"""\n2,Plain,\r\n');
  assert.deepEqual(rows, [{ No: "1", Name: "A, B", Notes: 'He said "hi"' }, { No: "2", Name: "Plain", Notes: "" }]);
});

test("contrast fixing: a failing colour is nudged only as far as needed; a passing one is left alone", () => {
  assert.deepEqual(ensureContrast("#111111", "#ffffff", 4.5), { hex: "#111111", adjusted: false });
  const r = ensureContrast("#9ca3af", "#ffffff", 4.5);
  assert.equal(r.adjusted, true);
  assert.ok(contrast(r.hex, "#ffffff") >= 4.5);
  assert.ok(contrast(r.hex, "#ffffff") < 5.5, "only as far as needed");
  const dark = ensureContrast("#334155", "#0f172a", 4.5);
  assert.ok(contrast(dark.hex, "#0f172a") >= 4.5, "on a dark background it goes lighter");
});

test("every palette, as the kit hands it out, passes every contrast pair", () => {
  const lib = loadLibrary();
  let fixed = 0;
  for (const p of lib.palettes) {
    const before = paletteChecks(p).filter((c) => !c.ok).length;
    const { palette, changed } = safePalette(p);
    if (changed.length) fixed++;
    assert.equal(changed.length > 0, before > 0, `palette ${p.No}: changed only when something failed`);
    for (const c of paletteChecks(palette)) assert.ok(c.ok, `palette ${p.No} ${c.name}: ${c.ratio}`);
  }
  // NOTICE.md states this number; keep the two in step if the data is updated
  assert.equal(fixed, 81);
});

test("matching: very different products get different, fitting directions, with readable palettes", () => {
  const office = match("a business tool for small accounting firms to track invoices, calm and trustworthy");
  assert.equal(office.length, 3);
  assert.ok(office.some((c) => /minimal|flat|accessible|swiss/i.test(c.style["Style Category"])), office.map((c) => c.style["Style Category"]).join(" | "));
  assert.ok(office.every((c) => paletteChecks(c.palette).every((x) => x.ok)));
  const game = match("a free game streaming app for gamers, dark and bold", 3);
  assert.ok(game.some((c) => /dark|vibrant|cyber|neon|retro|3d/i.test(c.style["Style Category"])), game.map((c) => c.style["Style Category"]).join(" | "));
  assert.notDeepEqual(office.map((c) => c.style.No), game.map((c) => c.style.No));
  assert.ok(new Set(office.map((c) => c.fonts.No)).size === office.length, "each option gets its own font pairing");
});

test("search: styles, palettes, fonts and UX rules by words", () => {
  assert.ok(search("styles", "dashboard data dense analytics", 5).length > 0);
  assert.ok(search("fonts", "playful friendly", 3).some((x) => /playful|friendly/i.test(x.item["Mood/Style Keywords"])));
  assert.ok(search("ux", "form errors validation", 5).some((x) => /form/i.test(x.item.Category)));
  assert.ok(search("palettes", "healthcare clinic", 3).length > 0);
});

test("the written DESIGN.md passes the design check and carries the accessibility rules", () => {
  const lib = loadLibrary();
  for (const c of [match("invoice tool for accountants")[0], { style: lib.styles[6], palette: lib.palettes[112], fonts: lib.fonts[38] }]) {
    const { text } = designMd(c, "Linear, Stripe");
    assert.deepEqual(checkDesign(text), [], text.slice(0, 400));
    assert.match(text, /## Accessibility\n\nTarget: WCAG 2\.2 AA/);
    assert.match(text, /input-border: #[0-9a-f]{6}/i);
    assert.match(text, /Apps the owner likes: Linear, Stripe/);
    const ib = /input-border: (#[0-9a-f]{6})/i.exec(text)[1];
    const bg = /background: (#[0-9a-f]{6})/i.exec(text)[1];
    assert.ok(contrast(ib, bg) >= 3, "input borders meet 3:1");
  }
});

test("tokens and the preview page", () => {
  const c = match("wellness meditation app, calm")[0];
  const css = tokensCss(c);
  for (const v of ["--color-bg", "--color-text", "--color-accent", "--color-focus", "--color-input-border", "--font-heading", "--space-4", ":focus-visible", "prefers-reduced-motion"]) assert.ok(css.includes(v), v);
  const html = previewHtml(match("wellness meditation app, calm"));
  assert.match(html, /<html lang="en">/);
  assert.equal((html.match(/Option \d/g) ?? []).length, 3);
  const evil = previewHtml([{ ...c, style: { ...c.style, "Style Category": "<script>alert(1)</script>" } }]);
  assert.ok(!evil.includes("<script>alert(1)</script>"), "table text is escaped");
});

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test("dark theme: every palette gets a dark twin that passes every pair, is darker, and lifts cards", () => {
  const lib = loadLibrary();
  assert.equal(typeof darkPalette, "function");
  let n = 0;
  for (const p of lib.palettes) {
    const light = safePalette(p).palette;
    const { palette: d, changed } = darkPalette(light);
    assert.ok(Array.isArray(changed));
    for (const c of paletteChecks(d)) assert.ok(c.ok, `palette ${p.No} dark ${c.name}: ${c.ratio}`);
    assert.ok(paletteChecks(d).length >= 7, `palette ${p.No}: all pairs present`);
    assert.ok(lum(d.Background) < lum(light.Background) || lum(light.Background) < 0.02, `palette ${p.No}: dark background darker`);
    assert.ok(lum(d.Background) < 0.05, `palette ${p.No}: background very dark`);
    assert.notEqual(d.Background.toLowerCase(), "#000000", `palette ${p.No}: not pure black`);
    assert.notEqual(d.Foreground.toLowerCase(), "#ffffff", `palette ${p.No}: not pure white`);
    assert.ok(lum(d.Card) > lum(d.Background), `palette ${p.No}: dark card lighter than background`);
    assert.ok(contrast(ensureContrast(d.Border, d.Background, 3).hex, d.Background) >= 3);
    n++;
  }
  assert.ok(n >= 20);
});

// Audit 5 (N-4): hover and pressed were mixed toward the text colour, which on a dark accent with white text made the button
// LESS readable on hover; every option shared one palette; the preview had no dark version and loaded regular weights only;
// dark shadows (0.02 to 0.05) were invisible on a near-black background.
// 2.29.7: on a near-black accent under white text (or a white one under dark text) there is no darker (or lighter) to move to,
// so hover and pressed came out within a few steps of the resting colour and looked the same. Changed on purpose: there, the
// states move toward the label instead, and the rule "contrast never drops" becomes "never drops, or stays at 7:1 or more".
test("accent hover and pressed are visibly different and keep the label readable, in every palette, light and dark", () => {
  const lib = loadLibrary();
  const grab = (block, k) => new RegExp(`--color-${k}:\\s*(#[0-9a-fA-F]{6})`).exec(block)?.[1];
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const apart = (a, b) => Math.max(...rgb(a).map((v, i) => Math.abs(v - rgb(b)[i])));
  for (const palette of lib.palettes) {
    const css = tokensCss({ style: lib.styles[0], palette, fonts: lib.fonts[0] });
    const light = css.slice(0, css.indexOf("@media (prefers-color-scheme: dark)"));
    const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
    for (const [name, block] of [["light", light], ["dark", dark]]) {
      const on = grab(block, "on-accent");
      const shades = ["accent", "accent-hover", "accent-active"].map((k) => grab(block, k));
      const [rest, hover, active] = shades.map((c) => contrast(c, on));
      const at = `palette ${palette.No} ${name}: ${shades.join(" -> ")}`;
      assert.ok(apart(shades[0], shades[1]) >= 12 && apart(shades[1], shades[2]) >= 12, `${at}: each state at least 12 steps from the one before`);
      assert.ok(hover >= 4.5 && active >= 4.5, `${at}: hover ${hover.toFixed(2)}, pressed ${active.toFixed(2)}`);
      const gains = hover >= rest - 0.01 && active >= hover - 0.01;
      assert.ok(gains || (hover >= 7 && active >= 7), `${at}: ${rest.toFixed(2)} -> ${hover.toFixed(2)} -> ${active.toFixed(2)}`);
    }
  }
});

test("each option gets its own palette; the preview shows each in dark too and loads the real weights", () => {
  for (const q of ["project management dashboard for teams", "luxury fashion boutique storefront", "wellness meditation app, calm"]) {
    const m = match(q, 3);
    assert.equal(new Set(m.map((c) => c.palette.No)).size, 3, `${q}: ${m.map((c) => c.palette.No).join(",")}`);
    assert.ok(m.every((c) => paletteChecks(c.palette).every((x) => x.ok)), q);
    const html = previewHtml(m);
    for (const c of m) assert.ok(html.toLowerCase().includes(darkPalette(safePalette(c.palette).palette).palette.Background.toLowerCase()), `${q}: option's dark background shown`);
    assert.match(html, /fonts\.googleapis\.com\/css2\?[^"]*wght@/, "weights are loaded");
    assert.match(html, /Dark/);
  }
});

test("dark shadows are strong enough to see on a near-black background", () => {
  const css = tokensCss(match("wellness meditation app, calm")[0]);
  const alphas = (block) => [...block.matchAll(/rgb\(0 0 0 \/ ([\d.]+)\)/g)].map((m) => Number(m[1]));
  const light = alphas(css.slice(0, css.indexOf("@media (prefers-color-scheme: dark)")));
  const dark = alphas(css.slice(css.indexOf(':root[data-theme="dark"]')));
  assert.equal(dark.length, 6);
  dark.forEach((a, i) => assert.ok(a > light[i] && a >= 0.2, `dark shadow ${i}: ${a} (light ${light[i]})`));
});

test("tokens carry the dark theme, state colours, type, radius, shadow and motion scales", () => {
  const c = match("wellness meditation app, calm")[0];
  const css = tokensCss(c);
  for (const v of ["--color-bg", "--color-surface", "--color-text", "--color-muted", "--color-accent", "--color-on-accent", "--color-secondary", "--color-highlight", "--color-border", "--color-input-border", "--color-focus", "--color-error", "--font-heading", "--font-body", "--radius:", "--space-1", "--space-8", "--duration:", ":focus-visible", "prefers-reduced-motion"]) assert.ok(css.includes(v), `old ${v}`);
  for (const v of ["--color-accent-hover", "--color-accent-active", "--text-xs", "--text-3xl", "--leading-xs", "--leading-3xl", "--tracking-xs", "--tracking-3xl", "--radius-sm", "--radius-md", "--radius-lg", "--radius-full", "--shadow-sm", "--shadow-md", "--shadow-lg", "--duration-fast: 120ms", "--duration-slow: 260ms", "--duration: 180ms", "--ease-out: cubic-bezier(0.22, 1, 0.36, 1)", "--ease-in-out: cubic-bezier(0.65, 0, 0.35, 1)", ".tabular", "tabular-nums", "color-scheme: light dark"]) assert.ok(css.includes(v), `new ${v}`);
  assert.ok(css.includes('@media (prefers-color-scheme: dark)') && css.includes(':root:not([data-theme="light"])'));
  assert.ok(css.includes(':root[data-theme="dark"]'));
  const radius = /--radius: (\d+)px/.exec(css)?.[1];
  assert.ok(css.includes(`--radius-md: ${radius}px`), "--radius equals the md value");
  const dark = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
  for (const v of ["--color-bg", "--color-surface", "--color-text", "--color-accent", "--color-accent-hover", "--color-accent-active", "--shadow-md"]) assert.ok(dark.includes(v), `dark ${v}`);
});

test("DESIGN.md lists the dark theme, type tokens, radius, shadow, states and motion rules and still passes the check", () => {
  const lib = loadLibrary();
  for (const c of [match("invoice tool for accountants")[0], { style: lib.styles[6], palette: lib.palettes[112], fonts: lib.fonts[38] }]) {
    const { text } = designMd(c);
    assert.deepEqual(checkDesign(text), [], text.slice(0, 400));
    assert.match(text, /Dark theme:/);
    assert.match(text, /every dark pair passed/i);
    assert.match(text, /--text-\*|--text-xs/);
    assert.match(text, /tabular figures/);
    assert.match(text, /inner radius = outer radius minus the padding/i);
    assert.match(text, /never a single grey shadow/i);
    assert.match(text, /rest, hover, pressed, focus-visible, disabled and loading/);
    assert.match(text, /never `transition: all`/);
    for (const h of ["## Feel", "## Colors", "## Type", "## Spacing", "## Components", "## Speed feel", "## Accessibility", "## References", "## Quality bar"]) assert.ok(text.includes(h), h);
  }
});

test("the command line: show never prints the table's AI-prompt column; write creates a passing brief", () => {
  const show = spawnSync(process.execPath, [CLI, "--show", "style:1"], { encoding: "utf8" });
  assert.equal(show.status, 0);
  assert.match(show.stdout, /Style Category: Minimalism/);
  assert.doesNotMatch(show.stdout, /AI Prompt Keywords/);
  const pal = spawnSync(process.execPath, [CLI, "--show", "palette:1"], { encoding: "utf8" });
  assert.match(pal.stdout, /ok {3}text on background/);
  const list = spawnSync(process.execPath, [CLI, "--list", "fonts", "--match", "luxury", "--limit", "3"], { encoding: "utf8" });
  assert.equal(list.stdout.trim().split("\n").length, 3);
  const d = mkdtempSync(join(tmpdir(), "style-"));
  try {
    const w = spawnSync(process.execPath, [CLI, "--write", "--style", "1", "--palette", "105", "--fonts", "5", "--project", d], { encoding: "utf8" });
    assert.equal(w.status, 0, w.stdout);
    const check = spawnSync(process.execPath, [join(HERE, "design-check.mjs"), "--project", d], { encoding: "utf8" });
    assert.equal(check.status, 0, check.stdout);
    const prev = spawnSync(process.execPath, [CLI, "--preview", join(d, "options.html"), "--match", "bakery website, warm"], { encoding: "utf8" });
    assert.equal(prev.status, 0);
    assert.ok(existsSync(join(d, "options.html")));
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

test("the dark theme keeps a strong secondary colour's hue; only a pale tint becomes a dark fill", () => {
  const sat = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; return mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1)); };
  const base = { Background: "#F8FAFC", Card: "#FFFFFF", Foreground: "#1E293B", "Card Foreground": "#1E293B", "Muted Foreground": "#475569", Primary: "#2563EB", "On Primary": "#FFFFFF", Accent: "#EA580C", Border: "#E2E8F0", Ring: "#2563EB", Destructive: "#DC2626" };
  assert.ok(sat(darkPalette({ ...base, Secondary: "#3B82F6" }).palette.Secondary) > 0.4, "a strong blue secondary turned grey in the dark theme");
  assert.ok(sat(darkPalette({ ...base, Secondary: "#F1F5F9" }).palette.Secondary) < 0.4, "a pale tint should become a quiet dark fill");
});