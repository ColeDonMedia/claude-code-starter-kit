// Package vetting: is this dependency real, established and safe-looking before it is installed?
//   node pkg-check.mjs <npm|pypi|cargo|rubygems|go|packagist|nuget|pub> <name>
//
// Why: AI tools sometimes invent package names that sound right. Attackers register those names with malicious
// code ("slopsquatting"), and brand-new or barely used packages are the riskiest. This checks the public registry.
// It only reads (HTTP GET) from npmjs.org, pypi.org, crates.io, rubygems.org, proxy.golang.org, packagist.org, nuget.org and pub.dev. Verdicts: OK, CAUTION (ask the user), MISSING (block).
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
const OFFICIAL_HOST = /^https?:\/\/(registry\.npmjs\.org|registry\.yarnpkg\.com|pypi\.org|files\.pythonhosted\.org|index\.crates\.io|crates\.io|rubygems\.org|api\.nuget\.org|pub\.dev|pub\.dartlang\.org)(\/|$)/i;
// The other package managers' own options: which take a value, which name another registry, which install from outside one.
const ECO_FLAGS = {
  rubygems: { value: ["-v", "--version", "-i", "--install-dir", "--platform", "--group", "--require", "--branch", "--ref", "--glob"], registry: ["--source", "-s"], outside: ["--git", "--github", "--path"] },
  go: { value: ["-C", "-modfile", "-overlay", "-pkgdir", "-tags", "-o"], registry: [], outside: [] },
  packagist: { value: ["--working-dir", "-d"], registry: [], outside: [] },
  nuget: { value: ["-v", "--version", "-f", "--framework", "--package-directory"], registry: ["-s", "--source"], outside: [] },
  pub: { value: ["-C", "--directory", "--sdk", "--git-ref", "--git-path"], registry: ["--hosted-url"], outside: ["--git-url", "--path"] },
};
// What follows "name@" when the package comes from somewhere other than the registry (git, a URL, a file, GitHub shorthand, a tarball).
const NPM_OUTSIDE = /^(file:|link:|git\+|git:|git@|github:|gitlab:|bitbucket:|gist:|[a-z][\w+.-]*:\/\/|[\w.-]+\/[\w.-]+(#.*)?$)|\.(tgz|tar\.gz)$/i;
const isRegistryFlag = (eco, f) => REGISTRY_FLAGS.has(f) || (eco === "pypi" && f === "-i") || Boolean(ECO_FLAGS[eco]?.registry.includes(f));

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
    } else if ((bin === "gem" && sc.sub === "install") || (bin === "bundle" && sc.sub === "add")) {
      eco = "rubygems";
      ({ rest, before } = sc);
    } else if (bin === "go" && (sc.sub === "get" || sc.sub === "install")) {
      eco = "go";
      ({ rest, before } = sc);
      // `go install pkg` without @version builds from this module; only `pkg@version` downloads one
      if (sc.sub === "install") rest = rest.filter((a) => a.startsWith("-") || a.includes("@"));
    } else if (bin === "composer" && ["require", "req"].includes(sc.sub)) {
      eco = "packagist";
      ({ rest, before } = sc);
    } else if (bin === "dotnet" && sc.sub === "add") {
      const at = sc.rest.indexOf("package"); // dotnet add [project] package <Name>
      if (at >= 0) (eco = "nuget"), (rest = sc.rest.slice(at + 1)), (before = sc.before);
    } else if ((bin === "dart" || bin === "flutter") && sc.sub === "pub" && sc.rest[0] === "add") {
      eco = "pub";
      rest = sc.rest.slice(1);
      before = sc.before;
    }
    if (!eco) continue;
    const customRegistry = [];
    const all = [...before, ...rest];
    for (let k = 0; k < all.length; k++) {
      let flag = all[k];
      let val;
      const eq = flag.match(/^(--[a-z-]+)=(.*)$/);
      if (eq) [, flag, val] = eq;
      else if (isRegistryFlag(eco, flag)) val = all[k + 1] ?? "";
      else continue;
      if (!isRegistryFlag(eco, flag)) continue;
      if (!OFFICIAL_HOST.test(val)) customRegistry.push(val || flag);
    }
    const names = [];
    const nonRegistry = [];
    for (let k = 0; k < rest.length; k++) {
      let a = rest[k];
      if (a.startsWith("-")) {
        const own = ECO_FLAGS[eco];
        if (own?.outside.includes(a) && rest[k + 1] !== undefined) nonRegistry.push(rest[++k]);
        else if (own && (own.value.includes(a) || own.registry.includes(a))) k++;
        else if (!own && FLAGS_WITH_VALUE.has(a)) k++;
        continue;
      }
      if (eco === "npm") {
        // name@npm:other is the package "other" under the name "name"; name@<git, URL, file or user/repo> comes from outside the registry
        const m = a.match(/^(@?[^@]+)@(.+)$/);
        if (m && /^npm:./i.test(m[2])) a = m[2].slice(4);
        else if (m && NPM_OUTSIDE.test(m[2])) {
          nonRegistry.push(a);
          continue;
        }
      }
      if (eco === "pypi") {
        if (a === "@") continue; // "name @ url": the url is the next argument and is flagged by itself
        if (/@\s*([a-z][\w+.-]*:|\/\/)/i.test(a)) { // name@https://..., name[extra]@git+https://...: a PEP 508 direct URL
          nonRegistry.push(a);
          continue;
        }
      }
      if (eco === "go" && (/^[.\/\\]/.test(a) || !/^[^/@]+\.[^/@]+\//.test(a))) continue; // a local package or a standard one
      if (eco === "packagist" && !a.includes("/")) continue; // a version (^3.0), or php / ext-json (the platform, not a package)
      if (/^(\.{1,2}([\\/]|$)|[\\/]|~|file:|git\+|github:|gitlab:|bitbucket:|https?:\/\/|ssh:\/\/|git@)/i.test(a) || /\.(tgz|tar\.gz|whl|zip)$/i.test(a)) {
        nonRegistry.push(a);
        continue;
      }
      let name = a;
      if (eco === "npm") name = a.replace(/^(@?[^@]+)@.*$/, "$1");
      else if (eco === "pypi") name = a.replace(/[\[<>=!~;].*$/, "");
      else if (eco === "cargo" || eco === "go") name = a.replace(/@.*$/, "");
      else if (eco === "packagist") name = a.replace(/:.*$/, "").toLowerCase();
      else if (eco === "pub") name = a.replace(/^(dev|override):/, "").replace(/:.*$/, "");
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
    if (eco === "rubygems") {
      const r = await fetch(`https://rubygems.org/api/v1/gems/${encodeURIComponent(name)}.json`, { signal: timeout() });
      if (r.status === 404) return { exists: false };
      if (!r.ok) return { unknown: true };
      const g = await r.json();
      let created = null; // the first version's date, looked up only for a gem that is not obviously popular
      if ((g.downloads ?? 0) < 1_000_000) {
        const v = await fetch(`https://rubygems.org/api/v1/versions/${encodeURIComponent(name)}.json`, { signal: timeout() }).catch(() => null);
        if (v && v.ok) created = Math.min(...(await v.json()).map((x) => +new Date(x.created_at)).filter((n) => !Number.isNaN(n)));
      }
      return { exists: true, ageDays: Number.isFinite(created) ? Math.floor((Date.now() - created) / DAY) : null, weekly: null, deprecated: false, installScripts: false, hasRepo: Boolean(g.source_code_uri || g.homepage_uri) };
    }
    if (eco === "packagist") {
      const r = await fetch(`https://packagist.org/packages/${name.split("/").map(encodeURIComponent).join("/")}.json`, { signal: timeout() });
      if (r.status === 404) return { exists: false };
      if (!r.ok) return { unknown: true };
      const p = (await r.json()).package ?? {};
      const monthly = p.downloads?.monthly;
      return { exists: true, ageDays: p.time ? Math.floor((Date.now() - new Date(p.time)) / DAY) : null, weekly: monthly != null ? Math.round(monthly / 4.3) : null, deprecated: Boolean(p.abandoned), installScripts: false, hasRepo: Boolean(p.repository) };
    }
    if (eco === "nuget") {
      // The package index answers only whether the id exists; that is the check that matters (invented names)
      const r = await fetch(`https://api.nuget.org/v3-flatcontainer/${encodeURIComponent(name.toLowerCase())}/index.json`, { signal: timeout() });
      if (r.status === 404) return { exists: false };
      if (!r.ok) return { unknown: true };
      return { exists: true, ageDays: null, weekly: null, deprecated: false, installScripts: false, hasRepo: null };
    }
    if (eco === "pub") {
      const r = await fetch(`https://pub.dev/api/packages/${encodeURIComponent(name)}`, { signal: timeout() });
      if (r.status === 404) return { exists: false };
      if (!r.ok) return { unknown: true };
      const p = await r.json();
      const s = await fetch(`https://pub.dev/api/packages/${encodeURIComponent(name)}/score`, { signal: timeout() }).catch(() => null);
      const d30 = s && s.ok ? (await s.json()).downloadCount30Days : null;
      const first = (p.versions ?? []).map((v) => +new Date(v.published)).filter((n) => !Number.isNaN(n));
      const spec = p.latest?.pubspec ?? {};
      return { exists: true, ageDays: first.length ? Math.floor((Date.now() - Math.min(...first)) / DAY) : null, weekly: d30 != null ? Math.round(d30 / 4.3) : null, deprecated: Boolean(p.isDiscontinued), installScripts: false, hasRepo: Boolean(spec.repository || spec.homepage) };
    }
    if (eco === "go") return await goLookup(name);
  } catch {
    return { unknown: true };
  }
  return { unknown: true };
}

// Go has no package registry: a module is a code address, served publicly by proxy.golang.org. A package path can sit inside a
// module (github.com/a/b/sub is in module github.com/a/b), so shorter paths are tried too, as `go get` does. Only hosts the public
// proxy is known to serve can be called missing: a company's own host (or one listed in GOPRIVATE) is not on the proxy at all.
const GO_PUBLIC = /^(github\.com|gitlab\.com|bitbucket\.org|golang\.org|google\.golang\.org|cloud\.google\.com|gopkg\.in|go\.uber\.org|go\.opentelemetry\.io|k8s\.io|sigs\.k8s\.io|honnef\.co|gotest\.tools|modernc\.org|filippo\.io|go\.etcd\.io|gorm\.io|entgo\.io)$/i;
async function goLookup(path) {
  const host = path.split("/")[0];
  const priv = [process.env.GOPRIVATE, process.env.GONOPROXY].filter(Boolean).join(",").split(",").map((s) => s.trim()).filter(Boolean);
  if (!GO_PUBLIC.test(host) || priv.some((p) => path.startsWith(p.replace(/\*.*$/, "")))) return { unknown: true };
  const esc = (p) => p.replace(/[A-Z]/g, (c) => "!" + c.toLowerCase());
  const parts = path.split("/");
  // The longest path that exists wins. Up to GO_PARALLEL paths are asked at once; their answers are read longest first, so the
  // result is the one asking them one at a time would give (a server error ahead of the answer still means unknown).
  const GO_PARALLEL = 4;
  for (let n = parts.length; n >= 2; n -= GO_PARALLEL) {
    const lens = [];
    for (let m = n; m >= 2 && lens.length < GO_PARALLEL; m--) lens.push(m);
    const answers = await Promise.allSettled(lens.map((m) => fetch(`https://proxy.golang.org/${esc(parts.slice(0, m).join("/"))}/@latest`, { signal: timeout() })));
    for (const a of answers) {
      if (a.status === "rejected") throw a.reason; // lookup() turns a network failure into "unknown"
      if (a.value.ok) return { exists: true, ageDays: null, weekly: null, deprecated: false, installScripts: false, hasRepo: true };
      if (a.value.status !== 404 && a.value.status !== 410) return { unknown: true };
    }
  }
  return { exists: false };
}

// Where a project names its own package source, a name missing from the public registry may be real (a company package).
// Then the guard asks instead of refusing. Returns the source that was found, or "".
export function privateSource(root, eco, read, name = "") {
  const get = (f) => {
    try {
      return read(f) ?? "";
    } catch {
      return "";
    }
  };
  if (eco === "nuget") {
    for (const f of ["nuget.config", "NuGet.Config", "NuGet.config"]) {
      for (const m of get(f).matchAll(/value\s*=\s*"([^"]+)"/gi)) if (/^https?:|^[A-Za-z]:|^[\\/.]/.test(m[1]) && !/api\.nuget\.org/i.test(m[1])) return m[1];
    }
  }
  if (eco === "packagist") {
    try {
      const repos = JSON.parse(get("composer.json") || "{}").repositories;
      const list = Array.isArray(repos) ? repos : Object.values(repos ?? {});
      const r = list.find((x) => x && x !== false && x.url && !/packagist\.org/i.test(x.url));
      if (r) return r.url;
    } catch {
      /* not json */
    }
  }
  if (eco === "rubygems") {
    const m = [...get("Gemfile").matchAll(/^\s*source\s+["']([^"']+)["']/gm)].find((x) => !/rubygems\.org/i.test(x[1]));
    if (m) return m[1];
  }
  if (eco === "pub") {
    const m = get("pubspec.yaml").match(/hosted:\s*(?:\n\s+url:\s*)?["']?(https?:\/\/[^\s"']+)/);
    if (m && !/pub\.dev|pub\.dartlang\.org/i.test(m[1])) return m[1];
  }
  if (eco === "npm") {
    // A scoped line (@acme:registry=...) covers only that scope's names; a plain registry= line covers every name.
    const scope = name.startsWith("@") ? name.split("/")[0] : null;
    for (const m of get(".npmrc").matchAll(/^\s*(@[\w.-]+:)?registry\s*=\s*(\S+)/gm)) {
      if ((!m[1] || m[1] === `${scope}:`) && !OFFICIAL_HOST.test(m[2])) return m[2];
    }
  }
  return "";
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
