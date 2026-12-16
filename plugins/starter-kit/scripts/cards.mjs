// Pattern cards: short checklists, with the tests that prove them, for the parts of an app that most often go wrong (keeping
// customers' data apart, payments and webhooks, sign-in, roles, background jobs, email,
// data tables, file uploads, and for games: the game loop, assets, accessibility, multiplayer). They live in ../cards/ and are
// handed to the builder and reviewers only for features that touch that area, so they cost nothing elsewhere.
// Run: node cards.mjs [--project <dir>] --match "<feature title, goal and criteria>"   (prints the matching cards' paths, or NO CARDS;
//      --project reads the kind from <dir>/.claude/scale.json, which the game cards need)
//      node cards.mjs --list
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProfile } from "./scale-profile.mjs";

export const DIR = fileURLToPath(new URL("../cards/", import.meta.url));
// Words that mean a feature touches each area. Kept specific: a wrong match costs a read and can bring a false block, a missed one a bug.
export const TRIGGERS = {
  "tenant-isolation": /\b(multi-?tenan\w*|tenants?|organi[sz]ations?|workspaces?|team accounts?|company accounts?|customer accounts?|client accounts?|saas)\b/i,
  "billing-webhooks": /\b(pay(ment|ments|s|ing)?|billing|subscriptions?|checkout|stripe|paddle|lemon ?squeezy|refunds?|webhooks?|plans? (upgrade|downgrade)|charge[sd]?)\b/i,
  "sign-in-sessions": /\b(sign[- ]?(in|up|out)|log[- ]?(in|out)|login|passwords?|sessions?|auth\w*|oauth|magic links?|2fa|mfa|two-factor|accounts? creation)\b/i,
  "roles-permissions": /\b(roles?|permissions?|admins?|access control|rbac|invit(e|es|ation|ations)|members?|owners? only|who can)\b/i,
  "background-jobs": /\b(background (jobs?|tasks?|work|process\w*)|in the background|queues?|jobs?|scheduled|cron|workers?|retr(y|ies)|nightly|hourly|exports?|imports?|reports? generation)\b/i,
  email: /\b(e-?mails?|newsletters?|smtp|mailers?|unsubscribe|password resets?|invitation emails?|receipts?)\b/i,
  // "table" alone also means a database table, and "sort"/"filter" alone mean many things (spam filters, a widget's order), so only
  // list-like wording counts: a handed card's rules can block a merge, so a wrong match is not free.
  "data-tables": /\b(data ?tables?|data ?grids?|tables? (of|listing|showing|with)|lists? (of|all|every)|sortable|sort(ed|ing)? (by|columns?)|column sort\w*|filterable|filter(s|ed)? by|filter (the )?(list|table|results|rows)|paginat\w*|paging|infinite scroll|search results|long lists?|virtual(i[sz]ed)? lists?|logs? viewer)\b/i,
  // Game cards: their words (score, level, player, assets, rooms) are everyday words in other apps too, so they are handed over
  // only when the project's scale profile says kind "game" (GAME_ONLY below).
  "game-loop": /\b(game ?loop|physics|collid\w*|collisions?|movement|mov(e|es|ed|ing)|jump\w*|run(s|ning)?|player controls?|enem(y|ies)|levels?|scor(e|es|ed|ing)|spawn\w*|frame ?rate|fps|delta|tick|turn-based|turn order|pause[ds]?|save[sd]?|save games?|checkpoints?|game over|lives|health|timers?|ai opponents?|pathfinding)\b/i,
  "game-assets": /\b(assets?|sprites?|sprite ?sheets?|atlas(es)?|textures?|models?|glb|gltf|meshes|animations?|tile ?sets?|tile ?maps?|sounds?|music|sfx|sound effects|audio|fonts?|art(work)?|images?)\b/i,
  "game-accessibility": /\b(accessib\w*|remap\w*|rebind\w*|key ?bindings?|subtitles?|captions?|colou?r ?blind\w*|difficulty|assist modes?|options (menu|screen)|settings (menu|screen)|screen shake|flash\w*|gamepads?|controllers?|touch controls?|one[- ]handed)\b/i,
  multiplayer: /\b(multi-?player|online play|play online|online|co-?op|versus|pvp|lobb(y|ies)|matchmaking|rooms?|netcode|other players|leaderboards?|high ?score tables?)\b/i,
  // "language" alone also means a programming language, so only wording about people's languages counts, and "in English" alone is
  // an English-only app: a language other than English must be named.
  i18n: /\b(i18n|l10n|translat(e|ed|es|ing|ions?)|locali[sz]\w*|locales?|multi-?lingual|bilingual|languages? (switcher|picker|selector|menu)|right-to-left|rtl|(in|into|and) (spanish|french|german|italian|portuguese|dutch|polish|turkish|russian|ukrainian|arabic|hebrew|persian|urdu|hindi|bengali|indonesian|vietnamese|thai|japanese|korean|chinese)|(spanish|french|german|italian|portuguese|dutch|polish|turkish|russian|ukrainian|arabic|hebrew|persian|urdu|hindi|bengali|indonesian|vietnamese|thai|japanese|korean|chinese) and english)\b/i,
  "file-uploads": /\b(upload(s|ed|ing)?|attachments?|file (inputs?|pickers?)|avatars?|profile (photos?|pictures?)|photos?|drag(-| and )drop|import(s|ing)? (a |from )?(csv|spreadsheets?|excel))\b/i,
};

export function listCards() {
  return existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, "")).sort() : [];
}

export const GAME_ONLY = ["game-accessibility", "game-assets", "game-loop", "multiplayer"];

export function matchCards(text, { kind } = {}) {
  return listCards().filter((c) => (kind === "game" || !GAME_ONLY.includes(c)) && TRIGGERS[c]?.test(String(text)));
}

export function projectKind(dir) {
  const p = loadProfile(dir);
  return p._set ? p.kind : undefined;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  if (a.includes("--list")) for (const c of listCards()) console.log(`${c}: ${join(DIR, `${c}.md`)}`);
  else if (a.includes("--match")) {
    const kind = a.includes("--project") ? projectKind(a[a.indexOf("--project") + 1] ?? ".") : undefined;
    const m = matchCards(a[a.indexOf("--match") + 1] ?? "", { kind });
    if (!m.length) console.log("NO CARDS for this feature.");
    for (const c of m) console.log(`CARD ${c}: ${join(DIR, `${c}.md`)}`);
  } else {
    console.log('Use --match "<feature text>" or --list.');
    process.exitCode = 1;
  }
}
