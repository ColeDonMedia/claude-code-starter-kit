// Which settings a project's .env files define, by NAME only: whether each is set or empty, never its value. This is how Claude
// checks the settings without opening a file of keys (setup's deny rules keep its file tools out of them). bundle-scan.mjs reuses
// the parser.
//   node env-names.mjs --project <dir> [--json]
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The env files at the top of a project and in its first-level folders (apps/web/.env in a monorepo), examples included.
export function envFiles(root) {
  const out = [];
  const look = (dir, rel) => {
    let names = [];
    try {
      names = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of names) {
      if (d.isFile() && /^\.env(\.[\w.-]+)?$/.test(d.name)) out.push(rel ? `${rel}/${d.name}` : d.name);
      else if (!rel && d.isDirectory() && !/^(node_modules|\.git|dist|build|\.next|vendor|\.venv|venv)$/.test(d.name)) look(join(dir, d.name), d.name);
    }
  };
  look(root, "");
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
