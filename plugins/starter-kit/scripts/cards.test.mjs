// Pattern cards: every card has the same parts, cards are matched to a feature by its wording, and planning and the feature
// build hand them to the builder and reviewers. Run: node --test plugins/starter-kit/scripts/cards.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DIR, GAME_ONLY, TRIGGERS, listCards, matchCards } from "./cards.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN = join(HERE, "..");

test("thirteen cards, each with When, Rules, tests that prove it, and common mistakes", () => {
  assert.deepEqual(listCards(), ["background-jobs", "billing-webhooks", "data-tables", "email", "file-uploads", "game-accessibility", "game-assets", "game-loop", "i18n", "multiplayer", "roles-permissions", "sign-in-sessions", "tenant-isolation"]);
  for (const c of listCards()) {
    const t = readFileSync(join(DIR, `${c}.md`), "utf8");
    assert.match(t, /^# Card: /m, c);
    assert.match(t, /^\*\*When:\*\*/m, c);
    for (const h of ["## Rules", "## Prove it with tests", "## Common mistakes"]) assert.ok(t.includes(h), `${c}: ${h}`);
    assert.ok((t.match(/^- /gm) ?? []).length >= 4, `${c}: at least four tests`);
    assert.ok(t.split(/\s+/).length < 600, `${c} stays short`);
    assert.ok(TRIGGERS[c], `${c} has trigger words`);
  }
});

test("cards are matched to a feature by its wording", () => {
  assert.deepEqual(matchCards("Each organisation sees only its own invoices"), ["tenant-isolation"]);
  assert.deepEqual(matchCards("Clients pay an invoice by card with Stripe; a webhook marks it paid"), ["billing-webhooks"]);
  assert.deepEqual(matchCards("People sign up and reset their password by email").sort(), ["email", "sign-in-sessions"]);
  assert.deepEqual(matchCards("Admins invite members and choose their role"), ["roles-permissions"]);
  assert.deepEqual(matchCards("A nightly job sends overdue reminders").sort(), ["background-jobs"]);
  assert.deepEqual(matchCards("Change the colour of the header"), []);
  assert.deepEqual(matchCards("A background image behind the header"), [], "a background picture is not a background job");
  assert.deepEqual(matchCards("Reports are built in the background"), ["background-jobs"]);
  assert.deepEqual(matchCards("An admin list of all invoices, sortable by date and filterable by status, with paging"), ["data-tables", "roles-permissions"]);
  assert.deepEqual(matchCards("Clients upload signed contracts as PDF attachments"), ["file-uploads"]);
  assert.deepEqual(matchCards("Add a notes column to the invoices table in the database"), [], "a database table is not a data table");
  // "sort" and "filter" in other senses must not hand over the table card (its rules can block a merge).
  assert.deepEqual(matchCards("Spam filtering on contact form submissions"), []);
  assert.deepEqual(matchCards("Users choose a sort order for their dashboard widgets"), []);
  assert.deepEqual(matchCards("Clients can filter which notifications they receive by email"), ["email"]);
  assert.deepEqual(matchCards("Show search results for products, sorted by price"), ["data-tables"]);
  for (const s of ["The site is in English and Arabic", "Translate the app into Spanish and French", "Add a language switcher to the header", "Support right-to-left layouts", "Customers see prices in their own locale", "Make the app multilingual"]) assert.deepEqual(matchCards(s), ["i18n"], s);
  for (const s of ["All error messages are in English", "A contact form in English", "Rewrite the API in another programming language", "Pick the language for the backend", "The parser handles several file formats"]) assert.deepEqual(matchCards(s), [], s);
  const out = spawnSync(process.execPath, [join(HERE, "cards.mjs"), "--match", "multi-tenant SaaS with Stripe subscriptions"], { encoding: "utf8" }).stdout;
  assert.match(out, /CARD tenant-isolation: /);
  assert.match(out, /CARD billing-webhooks: /);
});

test("the multi-tenant card covers the leaks that happen in real frameworks", () => {
  const t = readFileSync(join(DIR, "tenant-isolation.md"), "utf8");
  for (const must of [/queued jobs/i, /cache keys/i, /file storage/i, /withoutGlobalScopes/, /by id AND tenant/, /404/]) assert.match(t, must);
});

test("planning and the feature build use the cards, with the project's kind", () => {
  assert.match(readFileSync(join(PLUGIN, "commands", "spec.md"), "utf8"), /cards\.mjs" --project \. --match "<the whole idea>"/);
  const flow = readFileSync(join(PLUGIN, "procedures", "feature.md"), "utf8");
  assert.match(flow, /cards\.mjs" --project \. --match "<item title, goal and criteria>"/);
  assert.match(flow, /a card rule broken or a card test missing for a case the feature has is BLOCKS/);
});

// The two cards name a tested library instead of a hand-written table or upload flow, and keep the safety rules that matter
// (data-tables: paging on the server, a tiebreak, escaped search; file-uploads: content checks, served as downloads, access checks).
test("the data-table and upload cards name their libraries and keep their safety rules", () => {
  const tables = readFileSync(join(DIR, "data-tables.md"), "utf8");
  for (const must of [/TanStack Table/, /TanStack Virtual/, /tiebreak/i, /in the URL/i, /escaped/i, /aria-sort/, /375 px/]) assert.match(tables, must);
  const uploads = readFileSync(join(DIR, "file-uploads.md"), "utf8");
  for (const must of [/Uppy/, /tus/, /first bytes/i, /nosniff/, /Content-Disposition: attachment/, /404/, /location data/i]) assert.match(uploads, must);
  for (const t of [tables, uploads]) assert.doesNotMatch(t, /TANSTACK_|UPPY_/, "no placeholder left");
});

// Game cards are handed over only when the project says it is a game (kind "game" in .claude/scale.json): ordinary app wording
// ("lead scoring", "video player", "asset library", "level of access") must never bring them, since their rules can block a merge.
test("game cards apply only to a game, and ordinary app wording never brings them", () => {
  assert.deepEqual(GAME_ONLY, ["game-accessibility", "game-assets", "game-loop", "multiplayer"]);
  for (const text of [
    "Sales reps see lead scoring on each deal",
    "An embedded video player for course lessons",
    "A shared asset library for the marketing team",
    "Show an animation when the invoice is saved",
    "Users choose the difficulty rating of a recipe",
    "Real-time collaboration: other people's cursors in the document",
  ]) {
    assert.deepEqual(matchCards(text), [], text);
    assert.deepEqual(matchCards(text, { kind: "saas" }), [], text);
  }
  assert.deepEqual(matchCards("Admins set each member's level of access"), ["roles-permissions"]);
  assert.deepEqual(matchCards("The player jumps between platforms and collects coins for score"), []);
});

test("in a game, cards are matched to gameplay wording, and app cards still apply", () => {
  const game = { kind: "game" };
  assert.deepEqual(matchCards("The player jumps between platforms and collects coins for score", game), ["game-loop"]);
  assert.deepEqual(matchCards("Load the knight sprite sheet and the background music", game), ["game-assets"]);
  assert.deepEqual(matchCards("Players can remap keys and turn on subtitles", game), ["game-accessibility"]);
  assert.deepEqual(matchCards("Two players race online in a shared room found by matchmaking", game), ["multiplayer"]);
  assert.deepEqual(matchCards("Players sign in to keep their save across devices", game).sort(), ["game-loop", "sign-in-sessions"]);
  assert.deepEqual(matchCards("Change the colour of the title text", game), []);
});

test("--project reads the kind from the scale profile", () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-cards-"));
  const run = () => spawnSync(process.execPath, [join(HERE, "cards.mjs"), "--project", dir, "--match", "enemy movement and collisions"], { encoding: "utf8" }).stdout;
  assert.match(run(), /NO CARDS/, "no profile: not a game");
  mkdirSync(join(dir, ".claude"));
  writeFileSync(join(dir, ".claude", "scale.json"), JSON.stringify({ kind: "game", usersPeak: 1000 }));
  assert.match(run(), /CARD game-loop: /);
});

test("the game cards keep their key rules", () => {
  const read = (c) => readFileSync(join(DIR, `${c}.md`), "utf8");
  for (const must of [/fixed (time )?step/i, /delta/i, /seeded/i, /window\.__game/, /visibilitychange/]) assert.match(read("game-loop"), must);
  for (const must of [/ASSETS\.md/, /CC0/, /Quaternius/, /GPL/, /KTX2/, /AI-generated/i]) assert.match(read("game-assets"), must);
  for (const must of [/remap/i, /subtitles/i, /colou?r alone/i, /reduce[d]? motion/i, /pause/i]) assert.match(read("game-accessibility"), must);
  for (const must of [/server is the authority/i, /Colyseus/, /Node 22/, /never trust/i, /leaderboard/i]) assert.match(read("multiplayer"), must);
});
