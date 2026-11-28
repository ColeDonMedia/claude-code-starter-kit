// Access check: database access rules left open, and user data that no test proves is private. The commonest real breach in
// AI-built apps is not clever hacking: the browser talks straight to the database with a public key, and the rules that should
// stop one user reading another's rows are missing or wrong (170 of 1,645 apps in one 2025 scan, CVE-2025-48757). AI reviewers
// are weak at spotting this; a rule file can be read and a test can prove it. It prints:
//   BLOCKING  Supabase: a table in the public schema with no row-level security; an update, delete or all-commands policy that
//             lets anyone (`using (true)`); a policy that trusts user metadata, which users can edit themselves.
//             Firebase: rules open to everyone (`if true`, no condition, or the test-mode date).
//   CHECK     a policy that lets anyone read (`select ... using (true)`) or add rows (`with check (true)`): right only for public
//             data; a table holding users' data (a user_id, owner_id, tenant_id ... column, or a Prisma model with one) with no
//             test that names it and shows both a signed-out visitor and another user are refused.
// It reads SQL migrations, prisma/schema.prisma and Firebase rules files. It does not run the database: a rule that exists can
// still be wrong, which is why the tests are asked for. Supabase's own security advisor checks a running database, if available.
//   node access-check.mjs --project <dir> [--json]      exit 0 nothing blocks, 1 something blocks, 2 could not read
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isTestFile } from "./code-index.mjs";

const SKIP_DIR = /^(node_modules|\.git|dist|build|out|\.next|\.output|\.svelte-kit|coverage|vendor|\.venv|venv|target)$/;
const SQL_DIR = /(^|\/)(migrations?|migrate|schema|sql|db|database|supabase)\//i;
const USER_COLUMN = /\b(user_?id|owner_?id|tenant_?id|org(anization)?_?id|account_?id|created_?by|profile_?id|author_?id)\b/i;
const ANON = /anon(ymous)?\b|unauthenticated|signed[ -]?out|logged[ -]?out|not (signed|logged) in|no (session|token)|without (a )?(session|token|login)|\b401\b/i;
const OTHER = /(other|another|second|different) user|\buser ?b\b|user_?b\b|someone else|not (their|your) own|\b403\b|forbidden/i;

// A dangling symlink makes statSync throw: skip it instead of crashing the scan.
function smallFile(p) {
  try {
    return statSync(p).size < 5_000_000;
  } catch {
    return false;
  }
}

function walk(dir, keep, out = [], depth = 0) {
  if (depth > 6 || out.length > 5000) return out;
  let list = [];
  try {
    list = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of list) {
    const p = join(dir, d.name);
    if (d.isDirectory()) !SKIP_DIR.test(d.name) && walk(p, keep, out, depth + 1);
    else if (keep(p) && smallFile(p)) out.push(p);
  }
  return out;
}
const read = (p) => readFileSync(p, "utf8");
const bare = (name) => name.replace(/"/g, "").split(".").pop().toLowerCase();
const schemaOf = (name) => (name.replace(/"/g, "").includes(".") ? name.replace(/"/g, "").split(".")[0].toLowerCase() : "public");
const noComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])--.*$/gm, "$1").replace(/^\s*\/\/.*$/gm, "");

export function run(root) {
  root = resolve(root);
  const rel = (p) => relative(root, p).replace(/\\/g, "/");
  const blocking = [];
  const checks = [];
  const top = [root, ...readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && !SKIP_DIR.test(d.name)).map((d) => join(root, d.name))];
  const supabase = existsSync(join(root, "supabase")) || top.some((d) => /"@supabase\//.test(existsSync(join(d, "package.json")) ? read(join(d, "package.json")) : ""));

  // SQL migrations, oldest first, read as one script: a rule may be switched on in a later file.
  const sqlFiles = walk(root, (p) => p.endsWith(".sql") && SQL_DIR.test(rel(p))).sort((a, b) => rel(a).localeCompare(rel(b)));
  const sql = sqlFiles.map((f) => noComments(read(f))).join("\n");
  const tables = new Map(); // name -> { user: bool, where }
  // The table's column list is the text up to the bracket that closes the opening one, whatever follows it (PARTITION BY, WITH (...)).
  for (const m of sql.matchAll(/create\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?([^\s(]+)\s*\(/gi)) {
    if (schemaOf(m[1]) !== "public") continue;
    let level = 1;
    let end = m.index + m[0].length;
    while (end < sql.length && level > 0) {
      const c = sql[end++];
      if (c === "(") level++;
      else if (c === ")") level--;
    }
    const body = sql.slice(m.index + m[0].length, end - 1);
    tables.set(bare(m[1]), { user: USER_COLUMN.test(body) || /^(profiles|users|accounts)$/.test(bare(m[1])) });
  }
  for (const m of sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?([^\s;,]+)/gi)) tables.delete(bare(m[1]));
  if (supabase) {
    // ENABLE and DISABLE in the order the migrations run: the last one for a table wins.
    const rls = new Set();
    for (const m of sql.matchAll(/alter\s+table\s+(?:only\s+)?(?:if\s+exists\s+)?([^\s]+)\s+(enable|disable)\s+row\s+level\s+security/gi)) {
      if (m[2].toLowerCase() === "enable") rls.add(bare(m[1]));
      else rls.delete(bare(m[1]));
    }
    for (const t of tables.keys())
      if (!rls.has(t)) blocking.push({ kind: "NO ROW-LEVEL SECURITY", text: `table "${t}" has no row-level security, so anyone with the app's public key can read and change every row. Add "alter table ${t} enable row level security;" and policies that let each user reach only their own rows, in a new migration.` });
  }
  for (const m of sql.matchAll(/create\s+policy\s+("[^"]*"|\S+)\s+on\s+([^\s(]+)([\s\S]*?);/gi)) {
    const [table, body] = [bare(m[2]), m[3]];
    if (/\bto\s+[^;]*\bservice_role\b/i.test(body)) continue; // the server's own role
    const cmd = (/\bfor\s+(select|insert|update|delete|all)\b/i.exec(body)?.[1] ?? "all").toLowerCase();
    const name = `policy ${m[1]} on "${table}"`;
    if (/user_metadata|raw_user_meta_data/i.test(body)) blocking.push({ kind: "EDITABLE METADATA", text: `${name} decides access from user metadata, which every user can change about themselves. Use app_metadata or a table only the server writes.` });
    else if (/using\s*\(\s*true\s*\)/i.test(body) && cmd !== "select" && cmd !== "insert") blocking.push({ kind: "OPEN POLICY", text: `${name} lets anyone ${cmd === "all" ? "do anything to" : `${cmd}`} every row (using (true)). Limit it to the row's owner, e.g. using (auth.uid() = user_id).` });
    else if (/using\s*\(\s*true\s*\)/i.test(body)) checks.push({ kind: "PUBLIC READ", text: `${name} lets anyone read every row. Right only if everything in "${table}" is meant to be public.` });
    else if (/with\s+check\s*\(\s*true\s*\)/i.test(body)) checks.push({ kind: "PUBLIC WRITE", text: `${name} lets anyone add any row. Right only for something like a public sign-up or feedback form; otherwise check the row's owner.` });
  }

  // Prisma models that hold a user's data.
  const prisma = join(root, "prisma", "schema.prisma");
  if (existsSync(prisma))
    for (const m of read(prisma).matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\n\}/g))
      if (/\b(userId|ownerId|tenantId|orgId|organizationId|accountId|createdById|profileId|authorId)\b/.test(m[2])) tables.set(m[1], { user: true });

  // Each table that holds users' data needs a test that names it and shows a stranger and another user are refused.
  const tests = walk(root, (p) => isTestFile(rel(p))).map((p) => read(p).toLowerCase());
  for (const [t, info] of tables) {
    if (!info.user) continue;
    const names = [t.toLowerCase(), t.toLowerCase().replace(/s$/, "")];
    if (!tests.some((x) => names.some((n) => x.includes(n)) && ANON.test(x) && OTHER.test(x)))
      checks.push({ kind: "NO ACCESS TEST", text: `"${t}" holds users' data, and no test names it while showing that a signed-out visitor AND another signed-in user are refused. Write both tests (they should fail if the access rule were removed).` });
  }

  // Firebase rules files.
  const rulesFiles = top.flatMap((d) => { try { return readdirSync(d).filter((f) => /^(firestore|storage)([.-][\w-]+)?\.rules$|^database\.rules\.json$/.test(f)).map((f) => join(d, f)).filter((p) => existsSync(p)); } catch { return []; } });
  for (const f of rulesFiles) {
    const text = noComments(read(f));
    let open = false;
    if (f.endsWith(".json")) {
      try {
        // Rules nest (rules.posts.$id.".read"): an open .read or .write at any depth is open to everyone below it.
        const openAt = (node) => node && typeof node === "object" && Object.entries(node).some(([k, v]) => ((k === ".read" || k === ".write") && (v === true || v === "true")) || openAt(v));
        open = openAt(JSON.parse(text).rules ?? {});
      } catch {
        /* not JSON: nothing to judge */
      }
    } else open = /allow\s+[a-z,\s]+:\s*if\s+true\s*;/i.test(text) || /allow\s+[a-z,\s]+;/i.test(text) || /request\.time\s*<\s*timestamp\.date\s*\(/i.test(text);
    if (open) blocking.push({ kind: "OPEN FIREBASE RULES", text: `${rel(f)} lets anyone read or write (an "if true", a rule with no condition, or the test-mode date). Require a signed-in user and check that the data is theirs.` });
  }
  return { blocking, checks, read: { sql: sqlFiles.map(rel), prisma: existsSync(prisma), firebase: rulesFiles.map(rel), supabase } };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  let r;
  try {
    r = run(a.includes("--project") ? a[a.indexOf("--project") + 1] : ".");
  } catch (e) {
    console.log(`access-check could not read the project: ${String(e?.message ?? e).split("\n")[0]}`);
    process.exitCode = 2;
  }
  if (r && a.includes("--json")) console.log(JSON.stringify(r));
  else if (r) {
    for (const b of r.blocking) console.log(`BLOCKING ${b.kind}: ${b.text}`);
    for (const c of r.checks) console.log(`CHECK ${c.kind}: ${c.text}`);
    const what = [r.read.sql.length && `${r.read.sql.length} SQL migration(s)`, r.read.prisma && "the Prisma schema", r.read.firebase.length && r.read.firebase.join(", ")].filter(Boolean);
    console.log(what.length ? `READ: ${what.join(", ")}${r.read.supabase ? " (Supabase project)" : ""}.` : "No database access rules or migrations found: nothing to check.");
  }
  if (r) process.exitCode = r.blocking.length ? 1 : 0;
}
