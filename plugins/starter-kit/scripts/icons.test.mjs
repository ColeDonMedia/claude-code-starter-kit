// Icons: the kit's list of free icon sets is complete and consistent, icon-check.mjs flags a missing credit, a second icon
// set, an unmaintained set, a set DESIGN.md does not name and motion with no "reduce motion" code, and the designer and
// reviewer use both. Run: node --test plugins/starter-kit/scripts/icons.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_SET, SETS, setForPackage } from "./icon-sets.mjs";
import { checkIcons, iconSection } from "./icon-check.mjs";
import { designMd, match } from "./style-library.mjs";
import { checkDesign } from "./design-check.mjs";
import { ALL } from "./ui-checklist.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN = join(HERE, "..");
const CLI = join(HERE, "icon-check.mjs");
const temps = [];
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
function project(deps, files = {}) {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "icons-")));
  temps.push(d);
  if (deps) writeFileSync(join(d, "package.json"), JSON.stringify({ name: "x", dependencies: deps }));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(d, f)), { recursive: true });
    writeFileSync(join(d, f), text);
  }
  return d;
}

test("the icon list: every set says its role, license, credit, packages and when it was checked", () => {
  assert.ok(SETS.length >= 20, `${SETS.length} sets`);
  assert.equal(new Set(SETS.map((s) => s.id)).size, SETS.length, "no duplicate ids");
  const roles = new Set(["ui", "brands", "emoji", "animated", "spinner", "player", "illustration"]);
  for (const s of SETS) {
    assert.ok(s.name && roles.has(s.role), `${s.id}: role ${s.role}`);
    assert.ok(s.license && ["visible", "notice", "none"].includes(s.credit), `${s.id}: credit ${s.credit}`);
    assert.ok(Array.isArray(s.packages) && s.packages.length, `${s.id}: packages`);
    assert.match(s.checked, /^\d{4}-\d{2}-\d{2}$/, s.id);
    assert.ok(s.source, `${s.id}: where the license was read`);
  }
  const all = SETS.flatMap((s) => s.packages);
  assert.equal(new Set(all).size, all.length, "a package belongs to one set");
  assert.equal(DEFAULT_SET, "lucide");
  assert.equal(SETS.find((s) => s.id === "lucide").role, "ui");
  assert.ok(SETS.find((s) => s.id === "lucide").companion, "the default set has an animated companion");
  for (const id of ["solar", "boxicons", "twemoji"]) assert.equal(SETS.find((s) => s.id === id).credit, "visible", id);
  assert.ok(SETS.some((s) => s.unmaintained), "unmaintained sets are listed so they can be flagged");
});

test("packages map to their set, including the general Iconify ones", () => {
  assert.equal(setForPackage("lucide-react").id, "lucide");
  assert.equal(setForPackage("@heroicons/react").id, "heroicons");
  assert.equal(setForPackage("@iconify-json/solar").id, "solar");
  assert.equal(setForPackage("@iconify/icons-tabler").id, "tabler");
  assert.equal(setForPackage("left-pad"), null);
});

test("no package.json or no icons: nothing to report", () => {
  assert.deepEqual(checkIcons(project(null)), { blocking: [], later: [], sets: [] });
  assert.deepEqual(checkIcons(project({ react: "19" })).later, []);
});

test("two UI icon sets is a LATER finding; brand logos and emoji do not count as a second set", () => {
  const r = checkIcons(project({ "lucide-react": "1", "@heroicons/react": "2", "simple-icons": "13" }));
  assert.equal(r.blocking.length, 0);
  assert.ok(r.later.some((l) => /two or more icon sets/i.test(l) && /Lucide/.test(l) && /Heroicons/.test(l)), r.later.join("\n"));
  assert.ok(!r.later.some((l) => /Simple Icons/.test(l) && /two or more/i.test(l)));
  assert.deepEqual(checkIcons(project({ "lucide-react": "1", "simple-icons": "13" })).later, []);
});

test("a set that needs a visible credit blocks until the project credits it", () => {
  const bare = checkIcons(project({ "@iconify-json/solar": "1" }));
  assert.ok(bare.blocking.some((l) => /Solar/.test(l) && /CC BY/i.test(l)), bare.blocking.join("\n"));
  const credited = checkIcons(project({ "@iconify-json/solar": "1" }, { "src/About.tsx": "<p>Icons: Solar by 480 Design, CC BY 4.0</p>" }));
  assert.deepEqual(credited.blocking, []);
  const wrongFile = checkIcons(project({ "@iconify-json/solar": "1" }, { "node_modules/x/README.md": "Solar CC BY 4.0" }));
  assert.equal(wrongFile.blocking.length, 1, "a credit inside node_modules is not the app's credit");
  const onlyBrief = checkIcons(project({ "@iconify-json/solar": "1" }, { "DESIGN.md": iconSection("solar") }));
  assert.equal(onlyBrief.blocking.length, 1, "the design brief is not a credit people see");
});

// Audit 5 (N-6): a credit in the README, in a code comment or in a hidden folder passed, though no one using the app sees it;
// and a monorepo's icon set in apps/web/package.json was never found.
test("only a credit people can see counts, and workspace package.json files are read", () => {
  const solar = { "@iconify-json/solar": "1" };
  const credit = "Icons: Solar by 480 Design, CC BY 4.0";
  for (const [where, files] of [
    ["README only", { "README.md": credit, "src/a.js": "x" }],
    ["a code comment only", { "src/a.js": `// ${credit}\nexport const a = 1;\n` }],
    ["a block comment only", { "src/a.tsx": `/* ${credit} */\nexport const A = () => null;\n` }],
    ["an HTML comment only", { "index.html": `<!-- ${credit} -->\n<p>Hi</p>\n` }],
    ["a hidden folder only", { "src/a.js": "x", ".cache/page.html": `<p>${credit}</p>` }],
  ]) assert.equal(checkIcons(project(solar, files)).blocking.length, 1, where);
  assert.deepEqual(checkIcons(project(solar, { "src/About.tsx": `const url = "https://example.com"; // a link\nexport const About = () => <p>${credit}</p>;\n` })).blocking, [], "a credit on screen still counts next to a comment");
  assert.deepEqual(checkIcons(project(solar, { "docs/credits.md": credit })).blocking, [], "a docs page below the root can be shown");
  const mono = (rootPkg) => {
    const d = project(null, { "apps/web/package.json": JSON.stringify({ dependencies: solar }), "apps/web/src/a.js": "x" });
    writeFileSync(join(d, "package.json"), JSON.stringify(rootPkg));
    return checkIcons(d);
  };
  assert.deepEqual(mono({ name: "root" }).sets, ["solar"], "apps/* is looked in");
  assert.equal(mono({ name: "root" }).blocking.length, 1);
  const ws = project(null, { "web/package.json": JSON.stringify({ dependencies: { "lucide-react": "1" } }) });
  writeFileSync(join(ws, "package.json"), JSON.stringify({ workspaces: ["web"] }));
  assert.deepEqual(checkIcons(ws).sets, ["lucide"], "the workspaces field is followed");
  const wsObj = project(null, { "libs/ui/package.json": JSON.stringify({ dependencies: { "lucide-react": "1" } }) });
  writeFileSync(join(wsObj, "package.json"), JSON.stringify({ workspaces: { packages: ["libs/*"] } }));
  assert.deepEqual(checkIcons(wsObj).sets, ["lucide"], "workspaces given as { packages }");
});

test("an unmaintained set, a set DESIGN.md does not name, and motion without reduce-motion code are LATER", () => {
  const old = checkIcons(project({ "react-feather": "2" }));
  assert.ok(old.later.some((l) => /Feather/.test(l) && /Lucide/.test(l)), old.later.join("\n"));
  const drift = checkIcons(project({ "lucide-react": "1" }, { "DESIGN.md": "# Design\n\n## Icons\n\nSet: Heroicons (MIT).\n" }));
  assert.ok(drift.later.some((l) => /DESIGN\.md/.test(l) && /Heroicons/.test(l)), drift.later.join("\n"));
  assert.deepEqual(checkIcons(project({ "lucide-react": "1" }, { "DESIGN.md": "## Icons\n\nSet: Lucide.\n" })).later, []);
  const moving = checkIcons(project({ "lottie-web": "5" }, { "src/a.js": "lottie.loadAnimation({})" }));
  assert.ok(moving.later.some((l) => /reduce motion/i.test(l)), moving.later.join("\n"));
  const calm = checkIcons(project({ "lottie-web": "5" }, { "src/a.css": "@media (prefers-reduced-motion: reduce) { * { animation: none } }" }));
  assert.ok(!calm.later.some((l) => /reduce motion/i.test(l)), calm.later.join("\n"));
});

test("the command line: exit 1 only for BLOCKING, and --list prints the sets", () => {
  const ok = spawnSync(process.execPath, [CLI, "--project", project({ "lucide-react": "1" })], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const bad = spawnSync(process.execPath, [CLI, "--project", project({ boxicons: "3" })], { encoding: "utf8" });
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /BLOCKING/);
  const list = spawnSync(process.execPath, [CLI, "--list", "--role", "ui"], { encoding: "utf8" });
  assert.equal(list.status, 0);
  assert.match(list.stdout, /Lucide/);
  assert.doesNotMatch(list.stdout, /Simple Icons/, "--role filters");
});

test("DESIGN.md gets an Icons section naming the default set, and still passes the design check", () => {
  const { text } = designMd(match("invoice tool for accountants")[0], "Linear");
  assert.match(text, /## Icons\n\nSet: Lucide/);
  assert.match(text, /reduce motion/i);
  assert.deepEqual(checkDesign(text), []);
  assert.match(iconSection("solar"), /CC BY/);
  assert.equal(checkIcons(project({ "lucide-react": "1" }, { "DESIGN.md": text })).later.length, 0, "the written brief matches the default set");
});

test("the UI checklist, the designer and the reviewer cover icons and motion", () => {
  const ids = new Map(ALL.map((i) => [i.id, i]));
  assert.equal(ids.get("screen.icons")?.sev, "L");
  assert.equal(ids.get("screen.motion")?.sev, "B", "WCAG 2.2.2: anything moving over 5 s can be paused");
  assert.equal(ids.get("launch.credits")?.sev, "B");
  for (const f of [join(PLUGIN, "commands", "design.md"), join(PLUGIN, "agents", "ui-reviewer.md")]) assert.match(readFileSync(f, "utf8"), /scripts\/icon-check\.mjs/, f);
});

test("anime-style effects (Sakuga VFX) are offered only for games or playful brands, pinned, and never the heavy toggle", () => {
  const design = readFileSync(join(PLUGIN, "commands", "design.md"), "utf8");
  assert.match(design, /Sakuga VFX/);
  assert.match(design, /only for a game or a deliberately anime or playful brand/);
  assert.match(design, /58e1fae697fd/, "copied from the vetted commit, not the moving main branch");
  assert.match(design, /never the toggle/);
  assert.match(design, /perf-budget\.mjs/);
  const vetted = readFileSync(join(PLUGIN, "..", "..", "docs", "vetted.md"), "utf8");
  assert.match(vetted, /\| \[finktheartist\/sakuga-vfx\]\(https:\/\/github\.com\/finktheartist\/sakuga-vfx\) \| 58e1fae697 \| MIT \|/);
});

test("--list --role with an unknown role names the roles instead of printing nothing", () => {
  const cli = join(dirname(fileURLToPath(import.meta.url)), "icon-check.mjs");
  const r = spawnSync(process.execPath, [cli, "--list", "--role", "nope"], { encoding: "utf8" });
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout + r.stderr, /ui/);
  assert.match(r.stdout + r.stderr, /animated/);
});