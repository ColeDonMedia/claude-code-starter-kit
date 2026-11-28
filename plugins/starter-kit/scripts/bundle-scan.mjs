// Bundle scan: keys that would reach every visitor's browser. Two ways a key gets there, and the owner can see neither:
//   1. it is in the built files the browser downloads (dist, build, out, .next/static ...), because front-end code used it;
//   2. it is in a "public" setting (NEXT_PUBLIC_, VITE_, EXPO_PUBLIC_, PUBLIC_, REACT_APP_, NUXT_PUBLIC_, GATSBY_), which the
//      build copies into those files. An AI renames a key this way to clear a "variable undefined in the browser" error.
// Scans of thousands of published AI-built apps found hundreds of keys exposed like this. It prints:
//   BLOCKING  a secret key in browser files; a Supabase service-role key (the anon key is public by design and passes); a public
//             setting whose name says secret (SECRET, PRIVATE, SERVICE_ROLE, PASSWORD) or whose value is a known secret key.
//   CHECK     a key meant to be public but worth restricting (Google, Twilio ids); a public setting named TOKEN or KEY; a
//             secret-looking value next to a credential-like name in browser files.
// Values are never printed. Pattern matching: it finds known key formats, not every secret.
//   node bundle-scan.mjs --project <dir> [--json]      exit 0 nothing blocks, 1 something blocks, 2 could not read
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scanText } from "./secret-scan.mjs";
import { envFiles, parseEnv, workspaceDirs } from "./env-names.mjs";
import { isTestFile } from "./code-index.mjs";

// Folders of files the browser downloads. Server output (.next/server, .output/server) is not sent to visitors.
const BUILD_DIRS = ["dist", "build", "out", "web-build", ".next/static", ".output/public", ".svelte-kit/output/client"];
const BUILT = new Set([".js", ".mjs", ".cjs", ".html", ".css", ".map", ".json", ".txt"]);
const SOURCE = new Set([".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".vue", ".svelte", ".astro", ".html"]);
const SKIP_DIR = /^(node_modules|\.git|dist|build|out|web-build|\.next|\.output|\.svelte-kit|\.nuxt|coverage|vendor|\.venv|venv|target)$/;
const NAME_BASED = new Set(["secret-assignment", "credential-literal", "bearer-token"]);
const RESTRICT = new Set(["google-api-key", "twilio-key"]); // public by design in browser code, but must be locked to the site
const PUBLIC_NAME = /\b((?:NEXT_|NUXT_|EXPO_)?PUBLIC_[A-Z0-9_]+|(?:VITE|REACT_APP|GATSBY)_[A-Z0-9_]+)\b/g;
const SECRET_WORD = /SECRET|PRIVATE|SERVICE_?ROLE|SERVICE_?KEY|PASSWORD|PASSWD/;
const KEY_WORD = /TOKEN|KEY|CREDENTIAL|AUTH/;
const PUBLIC_OK = /ANON|PUBLISHABLE|PUBLIC_?KEY$|SITE_?KEY|MEASUREMENT|DSN|CLIENT_?ID|APP_?ID|PROJECT_?ID|_URL$|_HOST$/;
const JWT = /\beyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;

// A dangling symlink makes statSync throw: treat it as not there (size Infinity keeps it out of the scan).
const sizeOf = (p) => {
  try {
    return statSync(p).size;
  } catch {
    return Infinity;
  }
};
const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};
// Folders that can hold an app's build output: the project, and up to three folders down (apps/web, packages/ui).
const BASE_SKIP = new RegExp(`${SKIP_DIR.source}|^\\.`);

function walk(dir, exts, out, limit = 5000) {
  let list = [];
  try {
    list = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of list) {
    if (out.length >= limit) break;
    const p = join(dir, d.name);
    if (d.isDirectory()) {
      if (!SKIP_DIR.test(d.name) || exts === BUILT) walk(p, exts, out, limit);
    } else if (exts.has(extname(d.name).toLowerCase()) && sizeOf(p) < 20_000_000) out.push(p);
  }
  return out;
}

// Does a value (or a whole file) hold a Supabase key with full rights? The role is in the token's readable middle part.
const serviceRole = (text) =>
  [...String(text).matchAll(JWT)].some((m) => {
    try {
      return JSON.parse(Buffer.from(m[1], "base64url").toString("utf8")).role === "service_role";
    } catch {
      return false;
    }
  });
// Known secret-key formats in a value, leaving out what is public by design.
const secretFormats = (text) => scanText("", String(text)).filter((f) => f.sev === "HIGH" && !NAME_BASED.has(f.rule) && !RESTRICT.has(f.rule) && f.rule !== "supabase-service-key");

export function run(root) {
  root = resolve(root);
  const blocking = [];
  const checks = [];
  const rel = (p) => relative(root, p).replace(/\\/g, "/");
  const once = new Set();
  const add = (list, kind, key, text) => !once.has(`${kind}:${key}`) && (once.add(`${kind}:${key}`), list.push({ kind, text }));

  // 1. The built files the browser downloads, at the top of the project and one folder down (apps in a monorepo).
  const bases = workspaceDirs(root, BASE_SKIP).map((w) => w.dir);
  const builds = bases.flatMap((b) => BUILD_DIRS.map((d) => join(b, d))).filter((d) => isDir(d));
  let files = 0;
  for (const dir of builds) {
    for (const file of walk(dir, BUILT, [])) {
      files++;
      const text = readFileSync(file, "utf8");
      const where = rel(file);
      if (serviceRole(text)) add(blocking, "SERVICE KEY IN BROWSER CODE", where, `${where} contains a Supabase service-role key, which ignores every access rule. It must only ever be used on the server. Remove it from front-end code, then rotate it in Supabase.`);
      for (const f of scanText(where, text)) {
        if (f.sev !== "HIGH" || f.rule === "supabase-service-key") continue;
        if (RESTRICT.has(f.rule)) add(checks, "PUBLIC KEY", `${f.rule}:${f.sample}`, `${where}:${f.line} has a ${f.message} (${f.sample}). It can be public, but only if it is restricted to this site and its APIs at the provider; otherwise anyone can run up a bill with it.`);
        else if (NAME_BASED.has(f.rule)) add(checks, "POSSIBLE SECRET IN BROWSER CODE", `${f.rule}:${f.sample}`, `${where}:${f.line}: ${f.message} (${f.sample}). Open the source that put it there: a real secret must move to the server.`);
        else add(blocking, "KEY IN BROWSER CODE", `${f.rule}:${f.sample}`, `${where}:${f.line} contains a ${f.message} (${f.sample}). Every visitor can read it. Move the call that needs it to the server, then rotate the key at the provider: a key that was published is no longer secret.`);
      }
    }
  }

  // 2. Public-prefixed settings: in the env files, and wherever source code names one.
  const judge = (name, where, value) => {
    const bare = name.replace(/^(NEXT_|NUXT_|EXPO_)?PUBLIC_|^(VITE|REACT_APP|GATSBY)_/, "");
    if (SECRET_WORD.test(bare) || (value && (serviceRole(value) || secretFormats(value).length)))
      add(blocking, "SECRET IN PUBLIC SETTING", name, `${name} (${where}) is copied into the browser by the build, and ${SECRET_WORD.test(bare) ? "its name says it is secret" : "its value is a secret key"}. Rename it without the public prefix, use it only in server code, and rotate it if it was ever deployed.`);
    else if (KEY_WORD.test(bare) && !PUBLIC_OK.test(bare))
      add(checks, "PUBLIC SETTING", name, `${name} (${where}) goes to every visitor's browser. Make sure it is a key the provider says may be public, restricted to this site.`);
  };
  for (const file of envFiles(root)) {
    for (const { name, value, line } of parseEnv(readFileSync(join(root, file), "utf8"))) if (name.match(PUBLIC_NAME)?.[0] === name) judge(name, `${file}:${line}`, value);
  }
  for (const file of walk(root, SOURCE, [])) {
    if (isTestFile(rel(file))) continue; // tests never reach a browser
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(PUBLIC_NAME)) judge(m[1], rel(file), "");
  }
  return { blocking, checks, builds: builds.map(rel), files };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  let r;
  try {
    r = run(a.includes("--project") ? a[a.indexOf("--project") + 1] : ".");
  } catch (e) {
    console.log(`bundle-scan could not read the project: ${String(e?.message ?? e).split("\n")[0]}`);
    process.exitCode = 2;
  }
  if (r && a.includes("--json")) console.log(JSON.stringify(r));
  else if (r) {
    for (const b of r.blocking) console.log(`BLOCKING ${b.kind}: ${b.text}`);
    for (const c of r.checks) console.log(`CHECK ${c.kind}: ${c.text}`);
    console.log(r.builds.length ? `SCANNED: ${r.files} built file(s) in ${r.builds.join(", ")}, plus env files and source code.` : "SCANNED: env files and source code. No build output found: build the app, then run this again to check the files visitors download.");
  }
  if (r) process.exitCode = r.blocking.length ? 1 : 0;
}
