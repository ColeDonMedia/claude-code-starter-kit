// The pseudo-locale: a fake translation made from the app's own catalog, so a screen run in it shows every word that never went
// through translation (plain English among the accented text) and every place longer words break the layout.
// Run: node --test plugins/starter-kit/scripts/pseudo-locale.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isPseudo, pseudo, pseudoCatalog } from "./pseudo-locale.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

test("every letter is accented, vowels doubled (about 40% longer), the whole string in brackets", () => {
  const p = pseudo("Save changes");
  assert.match(p, /^\[.*\]$/);
  assert.doesNotMatch(p.slice(1, -1), /[A-Za-z]/, "no plain ASCII letter is left");
  assert.ok(p.length >= Math.round("Save changes".length * 1.3), p);
  assert.equal(pseudo(""), "");
  assert.ok(isPseudo(p) && !isPseudo("Save changes"));
});

test("placeholders, tags and plural syntax are kept exactly, so the app still fills them in", () => {
  const keep = (s, ...parts) => { const p = pseudo(s); for (const x of parts) assert.ok(p.includes(x), `${s} -> ${p} lost ${x}`); return p; };
  keep("Hello {name}", "{name}");
  keep("Hello {{name}}, you have {{count}} new", "{{name}}", "{{count}}");
  keep("%s items, %d left, %1$s", "%s", "%d", "%1$s");
  keep("Read the <b>terms</b> and <a href=\"/t\">policy</a>", "<b>", "</b>", '<a href="/t">', "</a>");
  keep("Use $t(common.save) here", "$t(common.save)");
  keep("Tom &amp; Jerry", "&amp;");
  const icu = keep("{count, plural, one {# file} other {# files}}", "{count, plural,", " one {", " other {", "#");
  assert.doesNotMatch(icu.replace(/count|plural|one|other/g, ""), /[A-Za-z]/, `message text inside the plural is translated: ${icu}`);
  const sel = keep("{gender, select, female {She} male {He} other {They}} replied", "{gender, select,", "female {", "male {", "other {");
  assert.doesNotMatch(sel.replace(/gender|select|female|male|other/g, ""), /[A-Za-z]/, sel);
});

test("a whole catalog: nested keys kept, values made pseudo, Flutter's @metadata left alone", () => {
  const out = pseudoCatalog({ nav: { home: "Home", items: ["One", "Two"] }, "@@locale": "en", title: "Invoices", "@title": { description: "Page title" }, count: 3 });
  assert.equal(out["@@locale"], "en-XA");
  assert.deepEqual(out["@title"], { description: "Page title" });
  assert.equal(out.count, 3);
  assert.ok(isPseudo(out.nav.home) && isPseudo(out.nav.items[1]) && isPseudo(out.title));
});

test("the command writes the pseudo catalog next to the original and refuses anything but JSON", () => {
  const dir = mkdtempSync(join(tmpdir(), "pseudo-"));
  writeFileSync(join(dir, "en.json"), JSON.stringify({ save: "Save", greet: "Hi {name}" }));
  const run = (...a) => spawnSync(process.execPath, [join(HERE, "pseudo-locale.mjs"), ...a], { encoding: "utf8" });
  const r = run("--from", join(dir, "en.json"), "--to", join(dir, "en-XA.json"));
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(readFileSync(join(dir, "en-XA.json"), "utf8"));
  assert.ok(isPseudo(out.save) && out.greet.includes("{name}"));
  writeFileSync(join(dir, "en.yml"), "save: Save\n");
  const bad = run("--from", join(dir, "en.yml"), "--to", join(dir, "x.yml"));
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr + bad.stdout, /JSON/);
});

test("other catalog formats keep what the app fills in: vue-i18n linked keys, Python-style %(name)s, ICU quoted braces, and a bare < or > in plain text", () => {
  // w("Hello") is the pseudo form of one plain word, so each expectation shows which parts stayed and which were translated.
  const w = (t) => pseudo(t).slice(1, -1);
  // vue-i18n linked messages: the key after @: is a key, never text.
  assert.equal(pseudo("@:common.save"), "[@:common.save]");
  assert.equal(pseudo("Hi @.lower:name.first"), `[${w("Hi")} @.lower:name.first]`);
  assert.equal(pseudo("See @:common.save."), `[${w("See")} @:common.save${w(".")}]`);
  assert.equal(pseudo("Total @:{'item.count'} now"), `[${w("Total")} @:{'item.count'} ${w("now")}]`);
  // Python / gettext named placeholders.
  assert.equal(pseudo("Hello %(name)s"), `[${w("Hello")} %(name)s]`);
  assert.equal(pseudo("%(count)d items"), `[%(count)d ${w("items")}]`);
  // ICU: an apostrophe before a brace quotes it, so the brace is plain text and the rest is still translated.
  assert.equal(pseudo("Press '{' to open"), `[${w("Press")} '{' ${w("to open")}]`);
  assert.equal(pseudo("It''s '{name}' here"), `[${w("It")}''${w("s")} '{name}' ${w("here")}]`);
  // Less-than and greater-than signs in a sentence are not a tag.
  assert.equal(pseudo("a < b and c > d"), `[${w("a")} < ${w("b and c")} > ${w("d")}]`);
  // Real tags are still kept, closing and numbered ones too.
  assert.equal(pseudo("Click <b>here</b> or <0>there</0>"), `[${w("Click")} <b>${w("here")}</b> ${w("or")} <0>${w("there")}</0>]`);
});
