// Scope: craft-check.mjs reads an app's own source for the common tells of generic, AI-looking UI and a few polish slips.
// Every finding is a LATER line (advice, never BLOCKING), the CLI always exits 0, DESIGN.md can exempt a choice, and test
// files and token files are left out. Run: node --test plugins/starter-kit/scripts/craft.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECK_IDS, checkCraft } from "./craft-check.mjs";
import { loadLibrary, tokensCss } from "./style-library.mjs";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "craft-check.mjs");
const temps = [];
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
function project(files = {}) {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "craft-")));
  temps.push(d);
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(d, f)), { recursive: true });
    writeFileSync(join(d, f), text);
  }
  return d;
}
const later = (files) => checkCraft(project(files)).later;
const has = (lines, re) => lines.some((l) => re.test(l));
// A page that passes everything, so each test adds one slip to it.
const TOKENS = ":root { --color-bg: #fff; --color-ink: #111; --color-accent: #0a7; }\n@media (prefers-color-scheme: dark) { :root { --color-bg: #111; --color-ink: #eee; } }\n:focus-visible { outline: 2px solid var(--color-accent); }\n";
const APP = "body { font-family: 'Fraunces', serif; color: var(--color-ink); }\n.card { border-radius: 8px; transition: transform 0.2s, opacity 0.2s; }\ninput { font-size: 16px; }\n";
const CLEAN = { "src/tokens.css": TOKENS, "src/app.css": APP };

test("the check ids are exported, one per check", () => {
  assert.equal(CHECK_IDS.length, 12);
  assert.equal(new Set(CHECK_IDS).size, 12);
  const r = checkCraft(project({}));
  for (const id of CHECK_IDS) assert.ok(id in r.counts, id);
});

test("an empty project and a missing folder find nothing and do not throw", () => {
  assert.deepEqual(checkCraft(project({})).later, []);
  assert.deepEqual(checkCraft(join(tmpdir(), "craft-does-not-exist-xyz")).later, []);
});

test("a clean project (tokens, dark theme, focus ring, one font, 16px inputs) yields nothing", () => {
  const r = checkCraft(project({ ...CLEAN, "DESIGN.md": "# D\n\n## Colors\n\n#0a7\n\n## Type\n\nHeadings: Fraunces. Body: Fraunces (pair: warm).\n" }));
  assert.deepEqual(r.later, []);
});

test("every message says what, where and what to do, and that DESIGN.md can overrule it", () => {
  const l = later({ ...CLEAN, "src/b.css": ".x { transition: all 0.3s; }\n" });
  assert.equal(l.length, 1, l.join("\n"));
  assert.match(l[0], /src[\\/]b\.css:1/);
  assert.match(l[0], /transform, opacity/);
  assert.match(l[0], /if DESIGN\.md chose this on purpose, ignore it/i);
});

test("1: transition all in CSS or Tailwind", () => {
  assert.ok(has(later({ ...CLEAN, "a.css": "a { transition: all .2s ease; }" }), /transition: all/i));
  assert.ok(has(later({ ...CLEAN, "a.tsx": 'export const A = () => <button className="px-4 transition-all duration-200">x</button>;' }), /transition: all|transition-all/i));
  assert.ok(!has(later({ ...CLEAN, "a.css": "a { transition: transform .2s; transition-property: opacity; }" }), /transition/i));
});

test("2: the default indigo/violet gradient, in Tailwind or CSS; DESIGN.md can choose the hex", () => {
  assert.ok(has(later({ ...CLEAN, "a.tsx": '<div className="bg-gradient-to-r from-indigo-500 to-purple-600" />' }), /gradient/i));
  assert.ok(has(later({ ...CLEAN, "a.tsx": '<div className="bg-gradient-to-br from-violet-500 via-x to-pink-500" />' }), /gradient/i));
  assert.ok(!has(later({ ...CLEAN, "a.tsx": '<div className="bg-gradient-to-r from-indigo-500 to-indigo-700" />' }), /gradient/i), "indigo to indigo is a single hue, not the tell");
  const css = { ...CLEAN, "h.css": ".hero { background: linear-gradient(135deg, #6366F1, #fff); }" };
  assert.ok(has(later(css), /gradient/i));
  assert.ok(has(later({ ...css, "DESIGN.md": "## Colors\n\n- Accent #0a7\n" }), /gradient/i), "a different hex in DESIGN.md does not exempt it");
  assert.ok(!has(later({ ...css, "DESIGN.md": "# D\n\n## Colors\n\n- Primary: #6366f1 (chosen)\n\n## Type\n\nx\n" }), /gradient/i), "DESIGN.md chose it");
});

test("3: DESIGN.md fonts that the source never loads; and the default font only", () => {
  const brief = "# D\n\n## Type\n\nHeadings: Space Grotesk. Body: DM Sans (pair: calm).\n";
  const missing = later({ ...CLEAN, "DESIGN.md": brief });
  assert.ok(has(missing, /DESIGN\.md/) && has(missing, /Space Grotesk/) && has(missing, /not loaded/i), missing.join("\n"));
  const loaded = later({ ...CLEAN, "src/f.css": "@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk&family=DM+Sans');", "DESIGN.md": brief });
  assert.ok(!has(loaded, /not loaded/i), loaded.join("\n"));
  const dflt = later({ ...CLEAN, "src/app.css": APP.replace("'Fraunces', serif", "Inter, system-ui, sans-serif") });
  assert.ok(has(dflt, /default font/i), dflt.join("\n"));
  const named = later({ ...CLEAN, "src/app.css": APP.replace("'Fraunces', serif", "Inter, system-ui, sans-serif"), "DESIGN.md": "## Type\n\nHeadings: Inter. Body: Inter (neutral).\n" });
  assert.ok(!has(named, /default font/i), "DESIGN.md names Inter");
});

test("4: more than four corner radii, and one radius used everywhere", () => {
  const five = [2, 4, 6, 12, 20].map((n) => `.r${n}{border-radius:${n}px}`).join("\n");
  assert.ok(has(later({ ...CLEAN, "r.css": five }), /radi/i));
  const four = [2, 4, 6].map((n) => `.r${n}{border-radius:${n}px}`).join("\n");
  assert.ok(!has(later({ ...CLEAN, "r.css": four }), /radi/i));
  const tw = '<i className="rounded rounded-sm rounded-md rounded-lg rounded-xl rounded-t-2xl" />';
  assert.ok(has(later({ ...CLEAN, "a.tsx": tw }), /radi/i));
  const same = Array.from({ length: 10 }, () => '<i className="rounded-xl" />').join("\n");
  assert.ok(has(later({ "src/tokens.css": TOKENS, "a.tsx": same }), /one radius everywhere/i));
  const few = Array.from({ length: 9 }, () => '<i className="rounded-xl" />').join("\n");
  assert.ok(!has(later({ "src/tokens.css": TOKENS, "a.tsx": few }), /radi/i), "9 uses is under the threshold");
});

test("5: hard-coded colours outside the token file, with the count and the top file", () => {
  const many = Array.from({ length: 13 }, (_, i) => `.c${i}{color:#${(0x100000 + i * 4099).toString(16)}}`).join("\n");
  const r = later({ ...CLEAN, "src/Card.css": many });
  const line = r.find((l) => /hard-coded colou?r/i.test(l));
  assert.ok(line, r.join("\n"));
  assert.match(line, /13/);
  assert.match(line, /Card\.css/);
  const twelve = Array.from({ length: 12 }, (_, i) => `.c${i}{color:rgb(${i},2,3)}`).join("\n");
  assert.ok(!has(later({ ...CLEAN, "src/Card.css": twelve }), /hard-coded/i), "12 is the limit");
});

test("5: the token file (it defines --color- variables) is not counted", () => {
  const defs = Array.from({ length: 20 }, (_, i) => `--color-n${i}: #${(100000 + i * 7).toString()};`).join("\n");
  const r = later({ ...CLEAN, "src/theme.css": `:root{\n${defs}\n}` });
  assert.ok(!has(r, /hard-coded/i), r.join("\n"));
});

// Audit 5 (N-3): a file was skipped whole when it merely used one var(--color-...), so 23 literal colours next to it counted 0.
test("5: a component file that uses one token still has its literal colours counted; definitions never are", () => {
  const hexes = Array.from({ length: 23 }, (_, i) => `.c${i} { color: #${(0x112233 + i * 0x010101).toString(16)}; }`).join("\n");
  assert.equal(checkCraft(project({ ...CLEAN, "src/Card.css": `.card { color: var(--color-ink); }\n${hexes}\n` })).counts["hard-coded-colours"], 23);
  const mixed = `:root { --color-x: #123456; --shadow-1: 0 1px 2px rgba(0,0,0,.1) }\n.a { color: #abcdef; }\n`;
  assert.equal(checkCraft(project({ ...CLEAN, "src/Mixed.css": mixed })).counts["hard-coded-colours"], 1, "only the use outside a definition");
});

test("6: one shadow used 8 or more times and no other", () => {
  const one = Array.from({ length: 8 }, (_, i) => `.s${i}{box-shadow:0 1px 3px rgba(0,0,0,.2)}`).join("\n");
  assert.ok(has(later({ ...CLEAN, "s.css": one }), /shadow/i));
  assert.ok(!has(later({ ...CLEAN, "s.css": one + "\n.big{box-shadow:0 10px 30px #0003}" }), /shadow/i), "a second shadow is a hierarchy");
  assert.ok(!has(later({ ...CLEAN, "s.css": one.split("\n").slice(0, 7).join("\n") }), /shadow/i));
  const tw = Array.from({ length: 8 }, () => '<div className="shadow-md" />').join("\n");
  assert.ok(has(later({ ...CLEAN, "a.tsx": tw }), /shadow/i));
});

test("7: four or more all-caps tracked labels", () => {
  const tw = Array.from({ length: 4 }, () => '<p className="text-xs uppercase tracking-widest">Features</p>').join("\n");
  assert.ok(has(later({ ...CLEAN, "a.tsx": tw }), /all-caps|eyebrow/i));
  assert.ok(!has(later({ ...CLEAN, "a.tsx": tw.split("\n").slice(0, 3).join("\n") }), /all-caps|eyebrow/i));
  const css = Array.from({ length: 4 }, (_, i) => `.l${i}{text-transform:uppercase;letter-spacing:.12em}`).join("\n");
  assert.ok(has(later({ ...CLEAN, "l.css": css }), /all-caps|eyebrow/i));
});

test("8: no dark theme anywhere", () => {
  const r = later({ "src/app.css": APP + ":focus-visible{outline:2px solid #0a7}" });
  assert.ok(has(r, /dark theme/i), r.join("\n"));
  for (const sig of ["@media (prefers-color-scheme: dark){a{color:#fff}}", ":root{color-scheme:light dark}", '[data-theme="dark"]{a{color:#fff}}']) {
    assert.ok(!has(later({ "src/app.css": APP + ":focus-visible{outline:2px solid #0a7}" + sig }), /dark theme/i), sig);
  }
  assert.ok(!has(later({ "a.tsx": '<div className="bg-white dark:bg-black focus-visible:ring" />' }), /dark theme/i));
  assert.deepEqual(later({ "scripts/build.js": "console.log(1)" }), [], "no UI files, no dark theme advice");
});

test("9: inputs under 16px", () => {
  assert.ok(has(later({ ...CLEAN, "f.css": "input, select { font-size: 14px; }" }), /16/));
  assert.ok(has(later({ ...CLEAN, "f.css": "@media (max-width:600px){ .form textarea { font-size: 0.875rem } }" }), /16/));
  assert.ok(!has(later({ ...CLEAN, "f.css": "label { font-size: 13px; } input { font-size: 1rem; }" }), /phones zoom/i));
});

test("10: outline none with no focus-visible anywhere", () => {
  const noRing = { "src/tokens.css": TOKENS.replace(":focus-visible", ".nothing"), "src/app.css": APP + "button { outline: none; }" };
  assert.ok(has(later(noRing), /focus/i), later(noRing).join("\n"));
  assert.ok(has(later({ "a.tsx": '<input className="outline-none dark:x" />' }), /focus/i));
  assert.ok(!has(later({ ...CLEAN, "src/b.css": "button { outline: none; }" }), /focus ring/i), "a :focus-visible rule elsewhere is fine");
});

// A token file that grew one feature at a time: --blue-primary, --primary-blue and --brand-blue, all the same colour.
test("11: three or more colour tokens with different names and the same (or nearly the same) colour", () => {
  const dupes = ":root { --blue-primary: #2563eb; --primary-blue: #2563EB; --brand-blue: #2463ea; --link: rgb(37, 99, 235); --ok: #16a34a; }\n";
  const r = later({ ...CLEAN, "src/colors.css": dupes });
  const line = r.find((l) => /same colou?r/i.test(l));
  assert.ok(line, r.join("\n"));
  assert.match(line, /--blue-primary/);
  assert.match(line, /--primary-blue/);
  const two = ":root { --blue-primary: #2563eb; --primary-blue: #2563eb; --ok: #16a34a; }\n";
  assert.ok(!has(later({ ...CLEAN, "src/colors.css": two }), /same colou?r/i), "one pair is not sprawl");
  const scale = ":root {" + ["#eff6ff", "#dbeafe", "#bfdbfe", "#93c5fd", "#60a5fa", "#3b82f6", "#2563eb", "#1d4ed8", "#1e40af", "#1e3a8a"].map((c, i) => ` --blue-${i + 1}00: ${c};`).join("") + " }\n";
  assert.ok(!has(later({ ...CLEAN, "src/colors.css": scale }), /same colou?r/i), "a colour scale is not duplication");
  const alias = ":root { --a: #2563eb; --b: var(--a); --c: var(--a); --d: var(--a); }\n";
  assert.ok(!has(later({ ...CLEAN, "src/colors.css": alias }), /same colou?r/i), "an alias to one token is the right way to share it");
  const themed = ":root { --bg: #fff; --ink: #111; }\n[data-theme=dark] { --bg: #111; --ink: #fff; }\n.x { --surface: #fefefe; }\n";
  assert.ok(!has(later({ "src/app.css": APP, "src/colors.css": themed }), /same colou?r/i), "the same name redefined for a dark theme is fine");
});

// 2.29.6 (audit 6, F3): the kit's own token file names roles (--color-accent, --color-focus, --color-on-accent), and two roles
// often share a colour on purpose (the focus ring is the accent). The check called that sprawl in 46 of the 194 palettes, so a
// new project was told its colour tokens had sprawled before anyone had written a line.
test("11: the kit's own token file is never called sprawl, in any of its palettes; names a project adds on top still are", () => {
  const lib = loadLibrary();
  assert.ok(lib.palettes.length > 150, "the whole palette list");
  const dir = project({ "src/tokens.css": "" });
  const flagged = [];
  lib.palettes.forEach((palette, i) => {
    writeFileSync(join(dir, "src", "tokens.css"), tokensCss({ style: lib.styles[0], palette, fonts: lib.fonts[0] }));
    const r = checkCraft(dir);
    if (has(r.later, /same colou?r|colou?r tokens/i)) flagged.push(i);
    else assert.equal(r.counts["token-sprawl"], 0, `palette ${i}`);
  });
  assert.deepEqual(flagged, [], `${flagged.length} of ${lib.palettes.length} palettes`);
  const css = tokensCss({ style: lib.styles[0], palette: lib.palettes[0], fonts: lib.fonts[0] });
  const accent = /--color-accent: (#[0-9a-f]{6})/i.exec(css)[1];
  const own = `:root { --brand-blue: ${accent}; --primary-blue: ${accent}; --blue-primary: ${accent}; }\n`;
  const r = later({ "src/tokens.css": css, "src/extra.css": own });
  assert.ok(has(r, /same colou?r/i), r.join("\n"));
  assert.match(r.find((l) => /same colou?r/i.test(l)), /--brand-blue/);
});

test("11: more than 60 colour tokens", () => {
  // CLEAN's token file has 3 more.
  const many = ":root {" + Array.from({ length: 58 }, (_, i) => ` --c${i}: #${(0x100000 + i * 0x020406).toString(16)};`).join("") + " }\n";
  assert.ok(has(later({ ...CLEAN, "src/colors.css": many }), /61 colou?r tokens/i), later({ ...CLEAN, "src/colors.css": many }).join("\n"));
  const sixty = ":root {" + Array.from({ length: 57 }, (_, i) => ` --c${i}: #${(0x100000 + i * 0x020406).toString(16)};`).join("") + " }\n";
  assert.ok(!has(later({ ...CLEAN, "src/colors.css": sixty }), /colou?r tokens/i));
});

test("12: more than 8 different font sizes, in CSS or Tailwind", () => {
  const css = [11, 12, 13, 14, 15, 17, 18, 22, 28].map((n, i) => `.t${i} { font-size: ${n}px; }`).join("\n");
  const r = later({ ...CLEAN, "src/type.css": css });
  assert.ok(has(r, /different font sizes/i), r.join("\n"));
  const eight = [12, 14, 18, 22, 28, 36, 48].map((n, i) => `.t${i} { font-size: ${n}px; }`).join("\n");
  assert.ok(!has(later({ ...CLEAN, "src/type.css": eight }), /font sizes/i), "16px from APP plus 7 here is 8, the limit");
  // Until 2.29.6 this list ended at text-3xl and passed only because text-base and the 16px in APP were counted as two sizes.
  const tw = '<p className="text-xs" /><p className="text-sm" /><p className="text-base" /><p className="text-lg" /><p className="text-xl" /><p className="text-2xl" /><p className="text-3xl" /><p className="text-4xl" /><p className="text-[13px]" />';
  assert.ok(has(later({ ...CLEAN, "a.tsx": tw }), /different font sizes/i), "8 Tailwind sizes (one of them the 16px APP has) plus an odd one");
  assert.ok(!has(later({ ...CLEAN, "src/type.css": ".a { font-size: var(--text-sm); } .b { font-size: inherit; }" }), /font sizes/i));
});

// 2.29.6 (audit 6, F5): a size written in CSS and the same size as a Tailwind class were counted as two.
test("12: the same size in CSS and in Tailwind is one size", () => {
  const css = [12, 14, 18, 20, 24, 30, 36].map((n, i) => `.t${i} { font-size: ${n}px; }`).join("\n") + "\n.r { font-size: 0.875rem; }\n";
  const tw = '<p className="text-xs" /><p className="text-sm" /><p className="text-base" /><p className="text-lg" /><p className="text-xl" /><p className="text-2xl" /><p className="text-3xl" /><p className="text-4xl" /><p className="text-[14px]" /><p className="md:text-[0.75rem]" />';
  const r = checkCraft(project({ ...CLEAN, "src/type.css": css, "a.tsx": tw }));
  assert.equal(r.counts["type-scale"], 8, "12, 14, 16, 18, 20, 24, 30 and 36 px");
  assert.ok(!has(r.later, /font sizes/i), r.later.join("\n"));
  const nine = checkCraft(project({ ...CLEAN, "src/type.css": css, "a.tsx": tw + '<p className="text-5xl" />' }));
  assert.equal(nine.counts["type-scale"], 9);
  assert.match(nine.later.find((l) => /font sizes/i.test(l)), /12px, 14px/, "sizes are named in px, whichever way they were written");
  assert.equal(checkCraft(project({ ...CLEAN, "src/type.css": ".a { font-size: 1.5em; } .b { font-size: 24px; }" })).counts["type-scale"], 3, "an em size depends on its parent, so it stays its own size");
});

// 2.29.6 (audit 6, F5): a text box sized with a Tailwind class was not seen at all.
test("9: inputs under 16px set with Tailwind classes", () => {
  const zoom = /phones zoom/i;
  for (const tag of ['<input className="h-9 text-sm" />', '<textarea className="text-xs"></textarea>', '<select class="text-[14px]"><option>a</option></select>', '<input type="email" className={cn("px-3 text-[0.875rem]", className)} />', '<input onChange={(e) => set(e.target.value)} className="text-sm" />']) {
    const r = later({ ...CLEAN, "a.tsx": `export const A = () => ${tag};` });
    assert.ok(has(r, zoom), tag + "\n" + r.join("\n"));
    assert.match(r.find((l) => zoom.test(l)), /a\.tsx:1/);
  }
  for (const tag of [
    '<input className="text-base md:text-sm" />', // 16 px on a phone, smaller only on a wide screen: the right way
    '<input className="text-base" />',
    '<input className="text-[16px] placeholder:text-sm" />',
    '<input type="checkbox" className="text-sm" />', // nothing to type into, so nothing zooms
    '<input type="range" className="text-xs" />',
    '<label className="text-sm">Name <input className="h-9" /></label>',
    '<p className="text-sm">input</p>',
  ]) {
    const r = later({ ...CLEAN, "a.tsx": `export const A = () => ${tag};` });
    assert.ok(!has(r, zoom), tag + "\n" + r.join("\n"));
  }
  const both = checkCraft(project({ ...CLEAN, "f.css": "input { font-size: 14px; }", "a.tsx": '<input className="text-sm" />' }));
  assert.equal(both.counts["small-inputs"], 2);
  assert.match(both.later.find((l) => zoom.test(l)), /text-base/, "the advice names the Tailwind class too");
});

// 2.29.6 (audit 6, F5): the kit's own check flagged the kit's own test fixtures.
test("fixture folders are not scanned", () => {
  const bad = ".x { transition: all 1s; outline: none; }\n";
  assert.deepEqual(later({ ...CLEAN, "scripts/fixtures/ui/bad.css": bad, "src/__fixtures__/page.html": `<style>${bad}</style>`, "test/fixtures/a.tsx": '<i className="transition-all" />' }), []);
  assert.ok(has(later({ ...CLEAN, "src/fixtures.css": bad }), /transition/i), "a file with the word in its name is still read");
});

test("test files, specs, e2e, build folders and hidden (tool) folders are not scanned", () => {
  const bad = ".x { transition: all 1s; outline: none; }\n";
  const r = later({ ...CLEAN, "src/a.test.js": "const s = 'transition: all';", "src/a.spec.tsx": '<i className="transition-all" />', "e2e/x.ts": "// transition: all", "dist/o.css": bad, "node_modules/p/i.css": bad, "build/o.css": bad, ".cache/ci/page.html": `<style>${bad}</style>`, ".tool/o.css": bad });
  assert.deepEqual(r, []);
});

test("the command line: findings print and still exit 0; clean prints the all-clear", () => {
  const bad = spawnSync(process.execPath, [CLI, "--project", project({ "a.css": "a{transition:all .2s}" })], { encoding: "utf8" });
  assert.equal(bad.status, 0, bad.stdout + bad.stderr);
  assert.match(bad.stdout, /Craft: \d+ things to look at/);
  assert.match(bad.stdout, /^Later: .*transition/m);
  assert.doesNotMatch(bad.stdout, /BLOCKING/);
  const ok = spawnSync(process.execPath, [CLI, "--project", project(CLEAN)], { encoding: "utf8" });
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /Craft: nothing generic found\./);
  const none = spawnSync(process.execPath, [CLI, "--project", project({})], { encoding: "utf8" });
  assert.equal(none.status, 0);
  assert.match(none.stdout, /nothing generic found/);
});

test("the input-size scan stays fast on a large file with no braces in it (it used to grow with the square of the length)", () => {
  const big = "a".repeat(200000);
  const t0 = Date.now();
  const r = checkCraft(project({ "src/big.css": big, "src/other.css": "x ".repeat(100000) + "{ color: red"}));
  const ms = Date.now() - t0;
  assert.ok(Array.isArray(r.later));
  assert.ok(ms < 3000, `200,000 characters took ${ms} ms`);
});

test("the rule scan finds the same selectors and bodies as before: small inputs are still found, stray braces are skipped", () => {
  const css = "} stray { open { input { font-size: 12px }\n.card { color: red }\nselect,\ntextarea{font-size:.5rem}\n";
  const r = later({ ...CLEAN, "src/app.css": css });
  const small = r.find((l) => /font size under 16 px/.test(l));
  assert.ok(small, r.join("\n"));
  assert.match(small, /3 places|2 places/);
});

test("the command line fails plainly when the project folder does not exist, and does not say nothing was found", () => {
  const gone = join(tmpdir(), "craft-no-such-folder-xyz");
  const r = spawnSync(process.execPath, [CLI, "--project", gone], { encoding: "utf8" });
  assert.notEqual(r.status, 0, r.stdout);
  assert.doesNotMatch(r.stdout + r.stderr, /nothing generic found/);
  assert.match(r.stdout + r.stderr, /folder .* does not exist|could not find/i);
});
