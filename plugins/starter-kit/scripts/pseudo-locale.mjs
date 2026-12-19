#!/usr/bin/env node
// Makes a pseudo-locale from the app's own translation catalog: every letter accented, vowels doubled (about 40% longer, like
// German or Finnish), each string in [brackets]. Running the screen tests in it (UI_DATA=pseudo) shows two things no real
// translation is needed for: words that never went through the catalog stay plain English, and longer words that break the
// layout. Placeholders, tags and ICU plural/select syntax are kept exactly so the app still fills them in.
//   node pseudo-locale.mjs --from locales/en.json --to locales/en-XA.json
// JSON catalogs only (i18next, FormatJS, vue-i18n, next-intl, Flutter ARB); for other formats, use `pseudo()` from this file.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PLAIN = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const ACCENT = "àƀçðéƒĝĥîĵķļɱñöþǫŕšţûṽŵẋýžÀƁÇÐÉƑĜĤÎĴĶĻṀÑÖÞǪŔŠŢÛṼŴẊÝŽ";
const MAP = new Map([...PLAIN].map((c, i) => [c, [...ACCENT][i]]));
const VOWELS = new Set([..."aeiouyAEIOUY"]);
const ACCENTED = new Set([...ACCENT]);

const letter = (c) => (MAP.has(c) ? (VOWELS.has(c) ? MAP.get(c).repeat(2) : MAP.get(c)) : c);

// ICU quoting: an apostrophe right before a brace opens literal text up to the next apostrophe ('{' is a plain brace).
// Returns the end of the quoted piece (exclusive), or -1 when s[i] does not start one.
function quoted(s, i) {
  if (s[i] !== "'" || (s[i + 1] !== "{" && s[i + 1] !== "}")) return -1;
  const end = s.indexOf("'", i + 1);
  return end < 0 ? s.length : end + 1;
}

// The end of a brace group starting at i ("{"), or -1.
function closing(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const q = quoted(s, j);
    if (q > 0) { j = q - 1; continue; }
    if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return j;
  }
  return -1;
}

// ICU branches after "plural," / "select,": selectors are kept, each {message} is translated.
function branches(s) {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const q = quoted(s, i);
    if (q > 0) { out += s.slice(i, q); i = q; continue; }
    if (s[i] !== "{") { out += s[i++]; continue; }
    const end = closing(s, i);
    if (end < 0) return out + s.slice(i);
    out += "{" + message(s.slice(i + 1, end)) + "}";
    i = end + 1;
  }
  return out;
}

function message(s) {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m;
    if (rest.startsWith("{{")) {
      const end = s.indexOf("}}", i);
      const to = end < 0 ? s.length : end + 2;
      out += s.slice(i, to); i = to; continue;
    }
    const q = quoted(s, i);
    if (q > 0) { out += s.slice(i, q); i = q; continue; }
    if (s[i] === "{") {
      const end = closing(s, i);
      if (end < 0) { out += rest; break; }
      const inner = s.slice(i + 1, end);
      const icu = /^(\s*\w+\s*,\s*(?:plural|select|selectordinal)\s*,)([\s\S]*)$/.exec(inner);
      out += icu ? "{" + icu[1] + branches(icu[2]) + "}" : s.slice(i, end + 1);
      i = end + 1; continue;
    }
    // Kept as they are: a tag (a letter or digit right after "<", so "a < b" is text), vue-i18n linked keys (@:key, @.upper:key,
    // @:{'key'}), printf and Python placeholders (%s, %1$s, %(name)s), $t() and HTML entities.
    if ((m = /^<\/?[A-Za-z0-9][^<>]*>/.exec(rest)) || (m = /^@(?:\.[A-Za-z]+)?:(?:\{[^{}]*\}|\([^()]*\)|[\w-]+(?:\.[\w-]+)*)/.exec(rest)) || (m = /^%(?:\(\w+\))?(\d+\$)?(?:\.\d+)?[sdifu@]/.exec(rest)) || (m = /^\$t\([^)]*\)/.exec(rest)) || (m = /^&#?\w+;/.exec(rest))) {
      out += m[0]; i += m[0].length; continue;
    }
    out += letter(s[i]); i++;
  }
  return out;
}

export function pseudo(s) {
  return typeof s === "string" && s !== "" ? `[${message(s)}]` : s;
}

// Text a person reads as pseudo: any accented letter of the pseudo-locale in it.
export function isPseudo(s) {
  return typeof s === "string" && [...s].some((c) => ACCENTED.has(c));
}

export function pseudoCatalog(value, key = "") {
  if (key === "@@locale") return "en-XA";
  if (key.startsWith("@")) return value; // Flutter ARB metadata: descriptions and placeholders, not shown text
  if (typeof value === "string") return pseudo(value);
  if (Array.isArray(value)) return value.map((v) => pseudoCatalog(v));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, pseudoCatalog(v, k)]));
  return value;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
  const from = arg("--from");
  const to = arg("--to");
  if (!from || !to) {
    console.error("Usage: pseudo-locale.mjs --from <catalog.json> --to <pseudo catalog.json>");
    process.exit(2);
  }
  if (!/\.(json|arb)$/i.test(from)) {
    console.error(`${from}: only JSON catalogs (.json, .arb) are read. For another format, apply pseudo() from this script to each string.`);
    process.exit(2);
  }
  const data = JSON.parse(readFileSync(from, "utf8"));
  writeFileSync(to, JSON.stringify(pseudoCatalog(data), null, 2) + "\n");
  console.log(`Wrote ${to}: add it as a language (code en-XA) in the app's translation setup, then run the screen tests with UI_DATA=pseudo in it.`);
}
