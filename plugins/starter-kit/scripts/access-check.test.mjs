// Tests for access-check.mjs: database access rules left open, and user data no test proves is private.
// Run: node --test plugins/starter-kit/scripts/access-check.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "./access-check.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const temps = [];
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
function project(files) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "access-")));
  temps.push(dir);
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), t);
  }
  return dir;
}
const kinds = (r) => [...r.blocking.map((x) => `B:${x.kind}`), ...r.checks.map((x) => `C:${x.kind}`)];
const NOTES = "create table public.notes (\n  id uuid primary key,\n  user_id uuid references auth.users not null,\n  body text\n);\n";
const SAFE = `${NOTES}alter table public.notes enable row level security;\ncreate policy "own notes" on public.notes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);\n`;
const PROVEN = 'test("notes: an anonymous visitor is refused", () => {});\ntest("notes: another user cannot read them", () => {});\n';

test("Supabase: a table without row-level security blocks, even when enabled in a later file under another spelling", () => {
  assert.deepEqual(kinds(run(project({ "supabase/migrations/001_notes.sql": NOTES, "tests/notes.test.ts": PROVEN }))), ["B:NO ROW-LEVEL SECURITY"]);
  const later = project({
    "supabase/migrations/001_notes.sql": NOTES,
    "supabase/migrations/002_rls.sql": 'ALTER TABLE "notes" ENABLE ROW LEVEL SECURITY;\ncreate policy p on notes for select using (auth.uid() = user_id);\n',
    "tests/notes.test.ts": PROVEN,
  });
  assert.deepEqual(kinds(run(later)), []);
});

test("Supabase: a later migration that DISABLEs row-level security undoes the ENABLE (migration order wins)", () => {
  const off = project({ "supabase/migrations/001.sql": SAFE, "supabase/migrations/002.sql": "ALTER TABLE public.notes DISABLE ROW LEVEL SECURITY;\n", "tests/notes.test.ts": PROVEN });
  assert.deepEqual(kinds(run(off)), ["B:NO ROW-LEVEL SECURITY"]);
  const again = project({ "supabase/migrations/001.sql": SAFE, "supabase/migrations/002.sql": "ALTER TABLE notes DISABLE ROW LEVEL SECURITY;\n", "supabase/migrations/003.sql": "alter table notes enable row level security;\n", "tests/notes.test.ts": PROVEN });
  assert.deepEqual(kinds(run(again)), []);
});

test("Supabase: tables created with PARTITION BY, WITH (...) or INHERITS are still found", () => {
  const body = "  id uuid primary key,\n  user_id uuid not null,\n  at timestamptz\n";
  for (const tail of [") PARTITION BY RANGE (at);", ") WITH (fillfactor = 70);", ") USING heap;", ")\n  PARTITION BY HASH (id)\n  TABLESPACE fast;", ") PARTITION BY RANGE (at)"]) {
    const r = run(project({ "supabase/migrations/001.sql": `create table public.events (\n${body}${tail}\n`, "tests/events.test.ts": 'test("events: anonymous refused; another user refused", () => {});\n' }));
    assert.deepEqual(kinds(r), ["B:NO ROW-LEVEL SECURITY"], tail);
  }
});

test("Firebase realtime database: nested open .read / .write blocks", () => {
  assert.deepEqual(kinds(run(project({ "database.rules.json": '{ "rules": { "posts": { ".read": "true", ".write": "auth != null" } } }' }))), ["B:OPEN FIREBASE RULES"]);
  assert.deepEqual(kinds(run(project({ "database.rules.json": '{ "rules": { "users": { "$uid": { ".write": true } } } }' }))), ["B:OPEN FIREBASE RULES"]);
  assert.deepEqual(kinds(run(project({ "database.rules.json": '{ "rules": { "users": { "$uid": { ".read": "auth.uid == $uid", ".write": "auth.uid == $uid" } } } }' }))), []);
});

test("a dangling symlink does not crash the scan", (t) => {
  const dir = project({ "supabase/migrations/001.sql": SAFE, "tests/notes.test.ts": PROVEN });
  try {
    symlinkSync(join(dir, "gone.sql"), join(dir, "supabase", "migrations", "002.sql"));
  } catch {
    return t.skip("this system does not allow creating symlinks");
  }
  assert.doesNotThrow(() => run(dir));
});

test("Supabase: open policies and policies built on editable user metadata", () => {
  const sql = (policy) => project({ "supabase/migrations/1.sql": `${NOTES}alter table public.notes enable row level security;\n${policy}\n`, "tests/notes.test.ts": PROVEN });
  assert.deepEqual(kinds(run(sql("create policy x on public.notes for delete using (true);"))), ["B:OPEN POLICY"]);
  assert.deepEqual(kinds(run(sql("create policy x on public.notes for update to authenticated using ( true );"))), ["B:OPEN POLICY"]);
  assert.deepEqual(kinds(run(sql("create policy x on public.notes for select using (true);"))), ["C:PUBLIC READ"]);
  assert.deepEqual(kinds(run(sql("create policy x on public.notes for insert with check (true);"))), ["C:PUBLIC WRITE"]);
  assert.deepEqual(kinds(run(sql("create policy x on public.notes for all to service_role using (true);"))), [], "the server's own role may");
  assert.deepEqual(kinds(run(sql("create policy x on public.notes for select using ((auth.jwt() -> 'user_metadata' ->> 'role') = 'admin');"))), ["B:EDITABLE METADATA"]);
});

test("a plain Postgres project (no Supabase) does not need row-level security, but user tables still need access tests", () => {
  const dir = project({ "db/migrations/001.sql": NOTES });
  assert.deepEqual(kinds(run(dir)), ["C:NO ACCESS TEST"]);
});

test("user-data tables need a test showing a stranger and another user are refused; Prisma models count too", () => {
  assert.deepEqual(kinds(run(project({ "supabase/migrations/1.sql": SAFE }))), ["C:NO ACCESS TEST"]);
  assert.deepEqual(kinds(run(project({ "supabase/migrations/1.sql": SAFE, "tests/notes.test.ts": 'test("notes: an anonymous visitor is refused", () => {});\n' }))), ["C:NO ACCESS TEST"], "both cases are needed");
  assert.deepEqual(kinds(run(project({ "supabase/migrations/1.sql": SAFE, "tests/notes.test.ts": PROVEN }))), []);
  const prisma = project({ "prisma/schema.prisma": "model Invoice {\n  id Int @id\n  ownerId Int\n}\nmodel Country {\n  id Int @id\n}\n" });
  const r = run(prisma);
  assert.deepEqual(kinds(r), ["C:NO ACCESS TEST"]);
  assert.match(r.checks[0].text, /Invoice/);
});

test("Firebase rules: open to everyone, or the test-mode date, block; real conditions pass", () => {
  assert.deepEqual(kinds(run(project({ "firestore.rules": "service cloud.firestore {\n match /{d=**} {\n  allow read, write: if true;\n }\n}\n" }))), ["B:OPEN FIREBASE RULES"]);
  assert.deepEqual(kinds(run(project({ "firestore.rules": "match /{d=**} {\n  allow read, write: if request.time < timestamp.date(2030, 1, 1);\n}\n" }))), ["B:OPEN FIREBASE RULES"]);
  assert.deepEqual(kinds(run(project({ "storage.rules": "match /{p=**} {\n  allow read, write;\n}\n" }))), ["B:OPEN FIREBASE RULES"]);
  assert.deepEqual(kinds(run(project({ "database.rules.json": '{ "rules": { ".read": true, ".write": "auth != null" } }' }))), ["B:OPEN FIREBASE RULES"]);
  assert.deepEqual(kinds(run(project({ "firestore.rules": "match /notes/{id} {\n  // allow read, write: if true;\n  allow read, write: if request.auth != null && request.auth.uid == resource.data.owner;\n}\n" }))), []);
});

test("command line: exit 1 on a block, 0 otherwise, and says when there was nothing to check", () => {
  const cli = (dir) => spawnSync(process.execPath, [join(HERE, "access-check.mjs"), "--project", dir], { encoding: "utf8" });
  const none = cli(project({ "src/a.js": "export const a = 1;\n" }));
  assert.equal(none.status, 0);
  assert.match(none.stdout, /no database access rules/i);
  assert.equal(cli(project({ "supabase/migrations/1.sql": NOTES })).status, 1);
});
