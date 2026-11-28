// Tests for bundle-scan.mjs (keys that reach visitors' browsers) and env-names.mjs (settings by name, never value).
// Fake keys are built from pieces at runtime so this file never holds a real-looking key.
// Run: node --test plugins/starter-kit/scripts/bundle-scan.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "./bundle-scan.mjs";
import { parseEnv, run as envNames } from "./env-names.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const temps = [];
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
function project(files) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "bundle-")));
  temps.push(dir);
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), t);
  }
  return dir;
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (role) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iss: "supabase", role, iat: 1700000000 })}.${"s1gnatureS1gnature".repeat(2)}`;
const STRIPE_SECRET = "sk_" + "live_" + "4eC39HqLyjWDarjtT1zdp7dc";
const STRIPE_PUBLIC = "pk_" + "live_" + "4eC39HqLyjWDarjtT1zdp7dc";
const OPENAI = "sk-" + "proj-" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";
const GOOGLE = "AIza" + "SyD1234567890abcdefghijklmnopqrstuv";
const kinds = (list) => list.map((x) => x.kind);

test("a secret key in the built browser files blocks; a publishable key does not", () => {
  const dir = project({
    "dist/assets/index-abc.js": `const s="${STRIPE_SECRET}";const p="${STRIPE_PUBLIC}";fetch("/x");`,
    "dist/index.html": "<html></html>",
  });
  const r = run(dir);
  assert.deepEqual(kinds(r.blocking), ["KEY IN BROWSER CODE"]);
  assert.match(r.blocking[0].text, /dist\/assets\/index-abc\.js/);
  assert.doesNotMatch(JSON.stringify(r), /4eC39HqLyjWDarjtT1zdp7dc/, "the key itself is never printed");
});

test("Supabase: the service-role key blocks, the anon key is public by design", () => {
  assert.equal(run(project({ ".next/static/chunks/main.js": `x("${jwt("anon")}")` })).blocking.length, 0);
  const r = run(project({ ".next/static/chunks/main.js": `x("${jwt("service_role")}")` }));
  assert.deepEqual(kinds(r.blocking), ["SERVICE KEY IN BROWSER CODE"]);
});

test("a Google key in browser code is a question (restrict it), not a block; server build folders are not scanned", () => {
  const r = run(project({ "build/static/js/app.js": `k="${GOOGLE}"`, ".next/server/app.js": `k="${OPENAI}"` }));
  assert.equal(r.blocking.length, 0);
  assert.deepEqual(kinds(r.checks), ["PUBLIC KEY"]);
});

test("a public-prefixed setting whose name or value is secret blocks, in env files and in source code", () => {
  const dir = project({
    ".env.local": `NEXT_PUBLIC_SUPABASE_URL=https://x.supabase.co\nNEXT_PUBLIC_SUPABASE_ANON_KEY=${jwt("anon")}\nNEXT_PUBLIC_SERVICE_ROLE_KEY=abc\nVITE_OPENAI=${OPENAI}\nOPENAI_API_KEY=${OPENAI}\n`,
    "src/pay.ts": "const s = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;\nconst m = import.meta.env.VITE_MAPS_TOKEN;\n",
  });
  const r = run(dir);
  const text = r.blocking.map((x) => x.text).join("\n");
  assert.match(text, /NEXT_PUBLIC_SERVICE_ROLE_KEY/);
  assert.match(text, /VITE_OPENAI/);
  assert.match(text, /NEXT_PUBLIC_STRIPE_SECRET_KEY/);
  assert.doesNotMatch(text, /OPENAI_API_KEY|ANON_KEY|SUPABASE_URL/, "server-only names and public-by-design keys pass");
  assert.match(r.checks.map((x) => x.text).join("\n"), /VITE_MAPS_TOKEN/);
  assert.doesNotMatch(JSON.stringify(r), /a1B2c3D4e5F6/, "values are never printed");
});

test("test files are not sent to browsers, so a name they mention is not flagged", () => {
  const r = run(project({ "src/pay.test.ts": "process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY = 'x';\n", "tests/env.spec.js": "import.meta.env.VITE_DB_PASSWORD;\n" }));
  assert.deepEqual([...r.blocking, ...r.checks], []);
});

test("no build folder is said plainly; the command line exits 1 on a block and 0 when clean", () => {
  const clean = project({ "src/a.js": "export const a = 1;\n" });
  assert.equal(run(clean).builds.length, 0);
  const cli = (dir) => spawnSync(process.execPath, [join(HERE, "bundle-scan.mjs"), "--project", dir], { encoding: "utf8" });
  const ok = cli(clean);
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /no build output/i);
  assert.equal(cli(project({ "out/a.js": `"${STRIPE_SECRET}"` })).status, 1);
});

test("monorepo: env files and build folders are found two folders down (apps/web, packages/ui)", () => {
  const dir = project({ "apps/web/.env": "A=1\n", "apps/web/dist/main.js": `"${STRIPE_SECRET}"`, "packages/ui/dist/ui.js": `"${OPENAI}"`, "apps/web/node_modules/x/.env": "NO=1\n" });
  assert.deepEqual(envNames(dir).map((f) => f.file), ["apps/web/.env"]);
  const r = run(dir);
  assert.equal(r.blocking.length, 2, JSON.stringify(r.blocking));
  assert.match(JSON.stringify(r.blocking), /apps\/web\/dist\/main\.js/);
  assert.match(JSON.stringify(r.blocking), /packages\/ui\/dist\/ui\.js/);
});

test("a dangling symlink does not crash the scans", (t) => {
  const dir = project({ "dist/ok.js": "var a=1;", ".env": "A=1\n" });
  try {
    symlinkSync(join(dir, "gone.js"), join(dir, "dist", "link.js"));
    symlinkSync(join(dir, "gone-dir"), join(dir, "dist", "link-dir"), "dir");
  } catch {
    return t.skip("this system does not allow creating symlinks");
  }
  assert.doesNotThrow(() => run(dir));
  assert.doesNotThrow(() => envNames(dir));
});

test("env-names lists names and whether each is set, never a value", () => {
  assert.deepEqual(parseEnv('export A=1\nB="two # not a comment"\nC=\n# D=4\nE=five # note\n').map((x) => [x.name, x.value]), [["A", "1"], ["B", "two # not a comment"], ["C", ""], ["E", "five"]]);
  const dir = project({ ".env": `SECRET=${OPENAI}\nEMPTY=\n`, "web/.env.local": "X=1\n", "node_modules/.env": "NO=1\n" });
  const r = envNames(dir);
  assert.deepEqual(r.map((f) => f.file), [".env", "web/.env.local"]);
  assert.deepEqual(r.find((f) => f.file === ".env").names, [{ name: "SECRET", set: true }, { name: "EMPTY", set: false }]);
  assert.doesNotMatch(JSON.stringify(r), /a1B2c3D4e5F6/);
});
