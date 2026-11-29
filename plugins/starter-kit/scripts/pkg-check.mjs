// Package vetting: is this dependency real, established and safe-looking before it is installed?
//   node pkg-check.mjs npm <name>      node pkg-check.mjs pypi <name>      node pkg-check.mjs cargo <name>
//
// Why: AI tools sometimes invent package names that sound right. Attackers register those names with malicious
// code ("slopsquatting"), and brand-new or barely used packages are the riskiest. This checks the public registry.
// It only reads (HTTP GET) from npmjs.org / pypi.org / crates.io. Verdicts: OK, CAUTION (ask the user), MISSING (block).
// Network trouble gives UNKNOWN, which never blocks.
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { commandsIn, SHELLS } from "./shell-lib.mjs";
import { isInstalledCopy } from "./test-env.mjs";

const DAY = 86_400_000;

// ---------- reading install commands ----------
const FLAGS_WITH_VALUE = new Set(["-r", "--requirement", "-e", "--editable", "-c", "--constraint", "-i", "--index-url", "--extra-index-url", "-f", "--find-links", "--registry", "--prefix", "-w", "--workspace", "--target", "-t", "--python", "--features", "-F", "--tag", "--save-prefix", "--cwd"]);

// Options that come BEFORE the subcommand and take a value (`npm --prefix foo install x`): skipped so the subcommand is found.
const GLOBAL_VALUE_FLAGS = {
  npm: ["--prefix", "--registry", "-C", "--workspace", "-w", "--userconfig", "--globalconfig", "--cache", "--loglevel", "--tag", "--otp", "--before", "--include", "--omit"],
  pnpm: ["--dir", "-C", "--filter", "-F", "--registry", "--config", "--loglevel", "--reporter", "--workspace-dir"],
  yarn: ["--cwd", "--registry", "--use-yarnrc", "--cache-folder", "--modules-folder", "--mutex", "--network-timeout", "--link-folder", "--global-folder"],
  bun: ["--cwd", "--registry", "--config", "-c", "--cache-dir", "--tag"],
  pip: ["--index-url", "-i", "--extra-index-url", "--proxy", "--timeout", "--retries", "--cache-dir", "--log", "--cert", "--client-cert", "--python", "--exists-action", "--trusted-host", "--use-feature", "--keyring-provider", "--config-settings"],
  uv: ["--directory", "--project", "--python", "-p", "--index-url", "-i", "--extra-index-url", "--index", "--default-index", "--config-file", "--cache-dir", "--color", "--find-links", "-f"],
  poetry: ["-C", "--directory", "-P", "--project"],
  cargo: ["-C", "--manifest-path", "-Z", "--config", "--color", "--target-dir"],
};
// Registry options: where the packages come from. Anything but the registry's own address is "custom".
const REGISTRY_FLAGS = new Set(["--registry", "--index-url", "--extra-index-url", "--index", "--default-index", "--find-links"]);
const OFFICIAL_HOST = /^https?:\/\/(registry\.npmjs\.org|registry\.yarnpkg\.com|pypi\.org|files\.pythonhosted\.org|index\.crates\.io|crates\.io)(\/|$)/i;

// The subcommand past the tool's global options: `npm --prefix foo install x` -> { sub: "install", rest: ["x"], flags }.
function subcommand(bin, args) {
  const values = new Set(GLOBAL_VALUE_FLAGS[bin] ?? []);
  const before = [];
  let i = 0;
  while (i < args.length && (args[i].startsWith("-") || (bin === "cargo" && args[i].startsWith("+")))) {
    const a = args[i];
    before.push(a);
    if (!a.includes("=") && values.has(a) && i + 1 < args.length) before.push(args[++i]);
    i++;
  }
  return { sub: args[i], rest: args.slice(i + 1), before };
}

// Every command in the line, with commands inside `bash -c "..."`, `eval`, `$(...)` and backticks (also inside double quotes).
function commandsDeep(text, ps = false, depth = 0) {
  if (depth > 4 || typeof text !== "string") return [];
  const out = commandsIn(text, ps);
  for (const m of text.matchAll(/\$\(([^()]*)\)|`([^`]*)`/g)) out.push(...commandsDeep(m[1] ?? m[2], ps, depth + 1));
  // commandsIn reads nested shells but not substitutions inside them: look in each nested shell's text too
  for (const c of [...out]) {
    if (SHELLS.has(c.cmd) || c.cmd === "eval") {
      for (const a of c.args) if (/\$\(|`/.test(a)) out.push(...commandsDeep(a, ps, depth + 1));
    }
  }
  return out;
}

// Returns [{ eco, names: [..], nonRegistry: [..], customRegistry: [..] }] for each install command found.
// ps: read the command the PowerShell way (a PowerShell tool's command; see shell-lib's parse).
export function parseInstalls(command, ps = false) {
  const out = [];
  for (const { cmd, args } of commandsDeep(command, ps)) {
    let bin = cmd;
    let a0 = args;
    if (bin === "npx" && a0.length) {
      bin = basename(a0[0]).toLowerCase().replace(/\.(exe|cmd)$/, "");
      a0 = a0.slice(1);
    }
    let eco = null;
    let rest = [];
    let before = [];
    const sc = subcommand(bin === "python" || bin === "python3" || bin === "py" ? "pip" : bin, a0);
    if (["npm", "pnpm", "yarn", "bun"].includes(bin) && ["install", "i", "add"].includes(sc.sub)) {
      eco = "npm";
      ({ rest, before } = sc);
    } else if (["pip", "pip3"].includes(bin) && sc.sub === "install") {
      eco = "pypi";
      ({ rest, before } = sc);
    } else if (["python", "python3", "py"].includes(bin) && a0[0] === "-m" && a0[1] === "pip") {
      const s2 = subcommand("pip", a0.slice(2));
      if (s2.sub === "install") {
        eco = "pypi";
        ({ rest, before } = s2);
      }
    } else if (bin === "uv" && sc.sub === "add") {
      eco = "pypi";
      ({ rest, before } = sc);
    } else if (bin === "uv" && sc.sub === "pip") {
      const s2 = subcommand("pip", sc.rest);
      if (s2.sub === "install") {
        eco = "pypi";
        rest = s2.rest;
        before = [...sc.before, ...s2.before];
      }
    } else if (["poetry", "pipenv"].includes(bin) && ["add", "install"].includes(sc.sub)) {
      eco = "pypi";
      ({ rest, before } = sc);
    } else if (bin === "cargo" && sc.sub === "add") {
      eco = "cargo";
      ({ rest, before } = sc);
    }
    if (!eco) continue;
    const customRegistry = [];
    const all = [...before, ...rest];
    for (let k = 0; k < all.length; k++) {
      let flag = all[k];
      let val;
      const eq = flag.match(/^(--[a-z-]+)=(.*)$/);
      if (eq) [, flag, val] = eq;
      else if (REGISTRY_FLAGS.has(flag) || (eco === "pypi" && flag === "-i")) val = all[k + 1] ?? "";
      else continue;
      if (!(REGISTRY_FLAGS.has(flag) || (eco === "pypi" && flag === "-i"))) continue;
      if (!OFFICIAL_HOST.test(val)) customRegistry.push(val || flag);
    }
    const names = [];
    const nonRegistry = [];
    for (let k = 0; k < rest.length; k++) {
      const a = rest[k];
      if (a.startsWith("-")) {
        if (FLAGS_WITH_VALUE.has(a)) k++;
        continue;
      }
      if (/^(\.{1,2}([\\/]|$)|[\\/]|~|file:|git\+|github:|gitlab:|bitbucket:|https?:|ssh:|git@)/i.test(a) || /\.(tgz|tar\.gz|whl|zip)$/i.test(a)) {
        nonRegistry.push(a);
        continue;
      }
      let name = a;
      if (eco === "npm") name = a.replace(/^(@?[^@]+)@.*$/, "$1");
      else if (eco === "pypi") name = a.replace(/[\[<>=!~;].*$/, "");
      else if (eco === "cargo") name = a.replace(/@.*$/, "");
      name = name.trim();
      if (name && /^[A-Za-z0-9@._\/-]+$/.test(name)) names.push(name);
    }
    if (names.length || nonRegistry.length || customRegistry.length) out.push({ eco, names, nonRegistry, customRegistry });
  }
  const seen = new Set();
  return out.filter((e) => {
    const key = JSON.stringify(e);
    return seen.has(key) ? false : (seen.add(key), true);
  });
}

// ---------- looking a package up ----------
const timeout = () => AbortSignal.timeout(4000);

// The registry can be replaced by a fixture file, for tests only: node's test runner sets NODE_TEST_CONTEXT in the processes it
// starts, so a stray KIT_REGISTRY_FIXTURE in a real session cannot make every package look fine.
export function fixturePath(env = process.env) {
  return env.KIT_REGISTRY_FIXTURE && env.NODE_TEST_CONTEXT && !isInstalledCopy(import.meta.url) ? env.KIT_REGISTRY_FIXTURE : null;
}

export async function lookup(eco, name) {
  const fixture = fixturePath();
  if (fixture) {
    const fx = JSON.parse(readFileSync(fixture, "utf8"));
    return fx[`${eco}:${name}`] ?? { exists: true, ageDays: 2000, weekly: 1_000_000 };
  }
  try {
    if (eco === "npm") {
      const enc = name.startsWith("@") ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name);
      // The "latest" document is small and complete (repository, scripts, deprecation). The full document is large
      // and only needed for the creation date, which matters only for packages that aren't obviously popular.
      const r = await fetch(`https://registry.npmjs.org/${enc}/latest`, { signal: timeout() });
      if (r.status === 404) return { exists: false };
      if (!r.ok) return { unknown: true };
      const v = await r.json();
      let weekly = null;
      const d = await fetch(`https://api.npmjs.org/downloads/point/last-week/${enc}`, { signal: timeout() }).catch(() => null);
      if (d && d.ok) weekly = (await d.json()).downloads ?? null;
      let created = null;
      if (weekly == null || weekly < 100_000) {
        const full = await fetch(`https://registry.npmjs.org/${enc}`, { signal: timeout() }).catch(() => null);
        if (full && full.ok) created = (await full.json()).time?.created ?? null;
      }
      const scripts = v?.scripts ?? {};
      return {
        exists: true,
        ageDays: created ? Math.floor((Date.now() - new Date(created)) / DAY) : null,
        weekly,
        deprecated: Boolean(v?.deprecated),
        installScripts: Boolean(scripts.preinstall || scripts.install || scripts.postinstall || v?.hasInstallScript),
        hasRepo: Boolean(v?.repository),
      };
    }
    if (eco === "pypi") {
      const r = await fetch(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`, { signal: timeout() });
      if (r.status === 404) return { exists: false };
      if (!r.ok) return { unknown: true };
      const j = await r.json();
      const times = Object.values(j.releases ?? {}).flat().map((f) => new Date(f.upload_time_iso_8601 ?? f.upload_time)).filter((d) => !Number.isNaN(+d));
      const first = times.length ? new Date(Math.min(...times)) : null;
      const urls = j.info?.project_urls ?? {};
      return { exists: true, ageDays: first ? Math.floor((Date.now() - first) / DAY) : null, weekly: null, deprecated: Boolean(j.info?.yanked), installScripts: false, hasRepo: Boolean(Object.keys(urls).length || j.info?.home_page) };
    }
    if (eco === "cargo") {
      const r = await fetch(`https://crates.io/api/v1/crates/${encodeURIComponent(name)}`, { signal: timeout(), headers: { "user-agent": "starter-kit-pkg-check" } });
      if (r.status === 404) return { exists: false };
      if (!r.ok) return { unknown: true };
      const c = (await r.json()).crate ?? {};
      return { exists: true, ageDays: c.created_at ? Math.floor((Date.now() - new Date(c.created_at)) / DAY) : null, weekly: c.recent_downloads != null ? Math.round(c.recent_downloads / 13) : null, deprecated: false, installScripts: false, hasRepo: Boolean(c.repository) };
    }
  } catch {
    return { unknown: true };
  }
  return { unknown: true };
}

// ---------- the verdict ----------
export function assess(info) {
  if (info.unknown) return { verdict: "UNKNOWN", reasons: [] };
  if (!info.exists) return { verdict: "MISSING", reasons: ["no package with this name exists in the registry"] };
  const reasons = [];
  if (info.ageDays != null && info.ageDays < 30) reasons.push(`first published only ${info.ageDays} day(s) ago`);
  if (info.weekly != null && info.weekly < 500) reasons.push(`only ${info.weekly} downloads last week`);
  if (info.deprecated) reasons.push("marked deprecated or yanked");
  if (info.installScripts) reasons.push("runs a script automatically when installed");
  if (info.hasRepo === false) reasons.push("links to no source repository");
  return { verdict: reasons.length ? "CAUTION" : "OK", reasons };
}

// ---------- CLI ----------
if (process.argv[1] && basename(process.argv[1]) === "pkg-check.mjs") {
  const [eco, name] = process.argv.slice(2);
  if (!eco || !name) {
    console.error("usage: pkg-check.mjs <npm|pypi|cargo> <name>");
    process.exit(64);
  }
  const info = await lookup(eco, name);
  const a = assess(info);
  console.log(`${a.verdict} ${eco}:${name}${a.reasons.length ? " — " + a.reasons.join("; ") : ""}`);
  process.exitCode = a.verdict === "MISSING" ? 1 : 0; // let open network handles close; process.exit() can crash Node on Windows here
}
