// Which settings a project's .env files define, by NAME only: whether each is set or empty, never its value. This is how Claude
// checks the settings without opening a file of keys (setup's deny rules keep its file tools out of them). bundle-scan.mjs reuses
// the parser.
//   node env-names.mjs --project <dir> [--json]
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The project's folders down to `depth` levels (apps/web/.env, packages/ui/dist in a monorepo), breadth first, as { dir, rel }.
// `skip` is a regex of folder names to leave out. Symlinked folders are not followed (no loops, no dangling links).
export function workspaceDirs(root, skip, depth = 3, limit = 3000) {
  const out = [{ dir: root, rel: "" }];
  for (let i = 0; i < out.length && out.length < limit; i++) {
    const { dir, rel } = out[i];
    if (rel && rel.split("/").length >= depth) continue;
    let names = [];
    try {
      names = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of names) if (d.isDirectory() && !skip.test(d.name)) out.push({ dir: join(dir, d.name), rel: rel ? `${rel}/${d.name}` : d.name });
  }
  return out;
}

// The env files at the top of a project and up to three folders down (apps/web/.env in a monorepo), examples included.
export function envFiles(root) {
  const out = [];
  for (const { dir, rel } of workspaceDirs(root, /^(node_modules|\.git|dist|build|\.next|vendor|\.venv|venv)$/)) {
    let names = [];
    try {
      names = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of names) if (d.isFile() && /^\.env(\.[\w.-]+)?$/.test(d.name)) out.push(rel ? `${rel}/${d.name}` : d.name);
  }
  return out.sort();
}

// One env file's text -> [{ name, value, line }]. `export NAME=`, quotes and trailing comments are handled.
export function parseEnv(text) {
  const out = [];
  String(text ?? "").split(/\r?\n/).forEach((l, i) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/.exec(l);
    if (!m) return;
    let v = m[2].trim();
    const q = /^(["'])(.*)\1/.exec(v);
    v = q ? q[2] : v.replace(/\s+#.*$/, "");
    out.push({ name: m[1], value: v, line: i + 1 });
  });
  return out;
}

export function run(root) {
  root = resolve(root);
  return envFiles(root).map((file) => {
    let text = "";
    try {
      text = readFileSync(join(root, file), "utf8");
    } catch {
      /* unreadable: listed with no names */
    }
    return { file, names: parseEnv(text).map(({ name, value }) => ({ name, set: value !== "" })) };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const a = process.argv.slice(2);
  const r = run(a.includes("--project") ? a[a.indexOf("--project") + 1] : ".");
  if (a.includes("--json")) console.log(JSON.stringify(r));
  else if (!r.length) console.log("No .env files in this project.");
  else for (const f of r) console.log(`${f.file}: ${f.names.map((n) => `${n.name}${n.set ? "" : " (empty)"}`).join(", ") || "(no settings)"}`);
}
