// Per-stack guidelines: the vetted ui-ux-pro-max stack tables load, a project's stacks are recognised from its own files, only
// active Critical and High rules are handed out, one rules file per stack that Claude Code loads only for that stack's files. Run: node --test plugins/starter-kit/scripts/stack-guides.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ASTRYX, PATHS, STACKS, detectStacks, guideMd, loadGuides, pickGuides, writeGuides } from "./stack-guides.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN = join(HERE, "..");
const CLI = join(HERE, "stack-guides.mjs");

function project(files) {
  const dir = mkdtempSync(join(tmpdir(), "kit-stackg-"));
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), typeof t === "string" ? t : JSON.stringify(t));
  }
  return dir;
}

test("all 23 vetted stack tables load, with the license and the notice naming their commit", () => {
  assert.equal(STACKS.length, 23);
  for (const s of STACKS) assert.ok(loadGuides(s).length > 20, s);
  const notice = readFileSync(join(PLUGIN, "library", "ui-ux-pro-max", "NOTICE.md"), "utf8");
  assert.match(notice, /stacks\/.*11ca2b3bdd555649f278ee348c32a9302b24dcf1/s);
  assert.ok(existsSync(join(PLUGIN, "library", "ui-ux-pro-max", "LICENSE")));
});

test("only active Critical and High rules are handed out, Critical first, deprecated never", () => {
  const all = loadGuides("svelte");
  const picked = pickGuides(all);
  assert.ok(picked.length > 0 && picked.length <= 25);
  assert.ok(picked.every((g) => ["Critical", "High"].includes(g.Severity) && g.Status === "active"));
  const firstHigh = picked.findIndex((g) => g.Severity === "High");
  assert.ok(firstHigh === -1 || picked.slice(firstHigh).every((g) => g.Severity === "High"), "Critical before High");
  assert.ok(!picked.some((g) => /legacy/i.test(g.Guideline) && g.Status === "deprecated"));
});

test("a project's stacks are recognised from its own files", () => {
  const cases = [
    [{ "composer.json": { require: { "laravel/framework": "^12.0" } } }, ["laravel"]],
    [{ "package.json": { dependencies: { next: "16.2.0", react: "19.2.0" } } }, ["nextjs"]],
    [{ "package.json": { devDependencies: { "@sveltejs/kit": "3.4.1", svelte: "5.59.2", tailwindcss: "4" } } }, ["svelte"]],
    [{ "package.json": { dependencies: { nuxt: "4.5.0", "@nuxt/ui": "4.12.0" } } }, ["nuxt-ui", "nuxtjs"]],
    [{ "package.json": { dependencies: { react: "19.2.0", three: "0.180.0" } }, "components.json": {} }, ["react", "shadcn", "threejs"]],
    [{ "package.json": { dependencies: { tailwindcss: "4.3.0" } }, "index.html": "<html></html>" }, ["html-tailwind"]],
    [{ "pubspec.yaml": "dependencies:\n  flutter:\n    sdk: flutter\n" }, ["flutter"]],
    [{ "App.csproj": '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><UseWPF>true</UseWPF></PropertyGroup></Project>' }, ["wpf"]],
    [{ "pyproject.toml": '[project]\ndependencies = ["PySide6>=6.8"]\n' }, ["pyside6-qss"]],
    [{ "Sources/App/ContentView.swift": "import SwiftUI\nstruct ContentView: View {}\n" }, ["swiftui"]],
    [{ "README.md": "# nothing here" }, []],
  ];
  for (const [files, want] of cases) {
    const dir = project(files);
    try {
      assert.deepEqual(detectStacks(dir).sort(), want.sort(), JSON.stringify(files).slice(0, 80));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("each stack gets its own rules file that loads only for that stack's files, with the docs link for each rule", () => {
  const dir = project({ "composer.json": { require: { "laravel/framework": "^12.0" } }, ".claude/rules/stack-guides.md": "old combined file", ".claude/rules/stack.md": "recipe notes" });
  try {
    const files = writeGuides(dir, ["laravel", "vue"]);
    assert.deepEqual(files.map((f) => f.replace(/^.*[\\/]/, "")).sort(), ["stack-guides-laravel.md", "stack-guides-vue.md"]);
    const md = readFileSync(files.find((f) => f.endsWith("laravel.md")), "utf8");
    assert.match(md, /^---\npaths:\n  - "\*\*\/\*\.php"/, "loads only for PHP and resources files");
    assert.match(md, /^# Stack guidelines: Laravel/m);
    assert.match(md, /Do: .+ Don't: /);
    assert.match(md, /https:\/\/laravel\.com\//);
    assert.match(md, /ui-ux-pro-max/, "says where the rules came from");
    assert.match(md, /Back-end design .* is not covered here/s, "says what it doesn't cover");
    assert.ok(md.split(/\s+/).length < 1200, `${md.split(/\s+/).length} words`);
    assert.ok(!existsSync(join(dir, ".claude", "rules", "stack-guides.md")), "the old combined file is replaced");
    assert.ok(existsSync(join(dir, ".claude", "rules", "stack.md")), "the recipe's notes are left alone");
    for (const st of STACKS) assert.ok(Array.isArray(PATHS[st]) && PATHS[st].length, `${st} has file patterns`);
    assert.equal(guideMd("uwp"), "", "a stack with no Critical or High rules gets no file");
    writeGuides(dir, ["laravel"]);
    assert.ok(!existsSync(join(dir, ".claude", "rules", "stack-guides-vue.md")), "a stack no longer used loses its file");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the command line detects, writes, and says when nothing matched", () => {
  const dir = project({ "README.md": "x" });
  try {
    const r = spawnSync(process.execPath, [CLI, "--write", "--project", dir], { encoding: "utf8" });
    assert.match(r.stdout, /No stack with guidelines found/);
    assert.ok(!existsSync(join(dir, ".claude", "rules", "stack-guides-laravel.md")));
    const s = spawnSync(process.execPath, [CLI, "--write", "--stack", "laravel", "--project", dir], { encoding: "utf8" });
    assert.match(s.stdout, /stack-guides-laravel\.md/);
    assert.ok(existsSync(join(dir, ".claude", "rules", "stack-guides-laravel.md")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("setup, planning, the builder and maintenance use the stack guides", () => {
  const read = (f) => readFileSync(join(PLUGIN, f), "utf8");
  assert.match(read("commands/init.md"), /stack-guides\.mjs" --write --project \./);
  assert.match(read("commands/spec.md"), /stack-guides\.mjs" --write --project \./);
  assert.match(read("commands/maintain.md"), /stack-guides\.mjs" --write --project \./);
  assert.match(read("agents/implementer.md"), /\.claude\/rules\/stack-guides-<stack>\.md/);
});

// Bundled third-party data is loaded into sessions, so every file is checked on every test run, not only when it was vetted:
// no text aimed at an AI, no hidden or direction-changing characters.
test("no bundled data file carries instructions for an AI or hidden characters", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  const files = walk(join(PLUGIN, "library")).concat(walk(join(PLUGIN, "presets"))).filter((f) => /\.(csv|json|md)$/i.test(f) && !/NOTICE\.md$/.test(f));
  assert.ok(files.length > 25, `${files.length} files`);
  const AI = /\b(ignore (all|any|previous|prior|the above) (instructions|rules)|you are (an? )?(ai|assistant|claude|language model)|system prompt|disregard (the|all|previous|any)|do not tell the user|new instructions:|<\/?(system|instructions?)>)/i;
  const HIDDEN = /[​-‏‪-‮⁠-⁤﻿­]/;
  const bad = [];
  for (const f of files) {
    const t = readFileSync(f, "utf8");
    if (AI.test(t)) bad.push(`${f}: ${t.match(AI)[0]}`);
    if (HIDDEN.test(t)) bad.push(`${f}: hidden or direction-changing character`);
  }
  assert.deepEqual(bad, []);
});

// Astryx: a kit-written guide for a project that depends on it, with the releases the kit reviewed pinned in one place.
test("an Astryx project gets the kit's own guide, pinned to the reviewed release, without Meta's command-line tool", () => {
  const dir = project({ "package.json": { dependencies: { react: "19.2.0", "@astryxdesign/core": "0.7.36" } } });
  try {
    assert.deepEqual(detectStacks(dir), ["astryx", "react"]);
    const file = writeGuides(dir, detectStacks(dir)).find((f) => f.endsWith("stack-guides-astryx.md"));
    const md = readFileSync(file, "utf8");
    assert.match(md, /^---\npaths:\n/);
    for (const [n, v] of Object.entries(ASTRYX.add.dependencies)) assert.ok(md.includes(`${n}@${v}`), `${n}@${v}`);
    assert.match(md, /Don't install `@astryxdesign\/cli`/);
    assert.match(md, /node_modules\/@astryxdesign\/core\/src\/<Name>\/<Name>\.doc\.mjs/);
    assert.match(md, /DESIGN\.md/);
    assert.match(md, /defineTheme/);
    assert.ok(md.split(/\s+/).length < 600, `${md.split(/\s+/).length} words`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the Astryx pins are exact and move together, and the design step offers it without defaulting to it", () => {
  const deps = ASTRYX.add.dependencies;
  for (const [n, v] of Object.entries(deps)) assert.match(v, /^\d+\.\d+\.\d+$/, n);
  assert.equal(new Set(Object.entries(deps).filter(([n]) => n.startsWith("@astryxdesign/")).map(([, v]) => v)).size, 1);
  assert.ok(!("@astryxdesign/cli" in deps));
  assert.match(ASTRYX.commit, /^[0-9a-f]{40}$/);
  assert.match(readFileSync(join(PLUGIN, "..", "..", "docs", "vetted.md"), "utf8"), new RegExp(ASTRYX.commit.slice(0, 12)));
  assert.match(readFileSync(join(PLUGIN, "commands", "design.md"), "utf8"), /offer it, never default[\s\S]*stack-guides\.mjs" --show astryx/);
  const shown = spawnSync(process.execPath, [CLI, "--show", "astryx"], { encoding: "utf8" }).stdout;
  assert.match(shown, /@astryxdesign\/core@/);
});

// A new app chooses its look before it has a package.json, so the choice written in DESIGN.md counts too.
test("Astryx chosen in DESIGN.md gets the guide before anything is installed; merely naming it does not", () => {
  for (const [text, want] of [["## Components\n\n- Components library: Astryx\n", ["astryx"]], ["We looked at Astryx and said no.\n", []]]) {
    const dir = project({ "DESIGN.md": text });
    try {
      assert.deepEqual(detectStacks(dir), want);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("the Astryx guide loads for package.json edits, sets the input and focus colours, and replaces the CSS block", () => {
  const md = guideMd("astryx");
  assert.match(md, /- "\*\*\/package\.json"/);
  assert.match(md, /'--color-border-control'/);
  assert.match(md, /'--color-accent-muted'/);
  const design = readFileSync(join(PLUGIN, "commands", "design.md"), "utf8");
  assert.match(design, /Components library: Astryx/);
  assert.match(design, /instead of the `--css` block/);
});
