// Tests for package-guard, file-guard, the wider push/deploy gate, and approval handling in the secret guard.
// Run: node --test plugins/starter-kit/hooks/hardening.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { hookPath } from "../scripts/test-via-gate.mjs";
import { parseInstalls, assess, fixturePath, lookup } from "../scripts/pkg-check.mjs";
import { trustEntries, entriesOf } from "../scripts/trust-lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = hookPath(HERE, "package-guard.mjs");
const FILE = hookPath(HERE, "file-guard.mjs");
const GATE = hookPath(HERE, "push-gate.mjs");
const SECRET = hookPath(HERE, "secret-guard.mjs");

const DATA = realpathSync(mkdtempSync(join(tmpdir(), "hard-data-")));
process.env.KIT_DATA_DIR = DATA;
test.after(() => rmSync(DATA, { recursive: true, force: true }));

function tmp(prefix = "hard-") {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  return { dir, put: (rel, c) => { const p = join(dir, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, c); return p; }, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
const run = (script, payload, env = {}) => spawnSync("node", [script], { input: JSON.stringify(payload), encoding: "utf8", env: { ...process.env, KIT_DATA_DIR: DATA, ...env } });
const decision = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : { permissionDecision: "allow", permissionDecisionReason: "" });

// ---------- parsing install commands ----------
test("reads package names from npm, pip, uv, poetry and cargo commands", () => {
  const names = (c) => parseInstalls(c).flatMap((x) => x.names);
  assert.deepEqual(names("npm install express lodash@4.17.21"), ["express", "lodash"]);
  assert.deepEqual(names("npm i -D @types/node@20 typescript"), ["@types/node", "typescript"]);
  assert.deepEqual(names("pnpm add zod && yarn add left-pad"), ["zod", "left-pad"]);
  assert.deepEqual(names("pip install requests==2.31.0 'flask[async]>=3'"), ["requests", "flask"]);
  assert.deepEqual(names("python -m pip install -r requirements.txt numpy"), ["numpy"]);
  assert.deepEqual(names("uv add httpx"), ["httpx"]);
  assert.deepEqual(names("poetry add pydantic"), ["pydantic"]);
  assert.deepEqual(names("cargo add serde@1"), ["serde"]);
});

test("reads package names from Ruby, Go, PHP, .NET and Dart/Flutter commands", () => {
  const got = (c) => parseInstalls(c).map((x) => `${x.eco}:${x.names.join(",")}`);
  assert.deepEqual(got("gem install rails -v 7.1.0 rake"), ["rubygems:rails,rake"]);
  assert.deepEqual(got("bundle add sidekiq --version '~> 7'"), ["rubygems:sidekiq"]);
  assert.deepEqual(got("go get github.com/gin-gonic/gin@v1.9.1"), ["go:github.com/gin-gonic/gin"]);
  assert.deepEqual(got("go install golang.org/x/tools/gopls@latest"), ["go:golang.org/x/tools/gopls"]);
  assert.deepEqual(got("composer require monolog/monolog:^3.0 guzzlehttp/guzzle ^7.8"), ["packagist:monolog/monolog,guzzlehttp/guzzle"]);
  assert.deepEqual(got("dotnet add package Newtonsoft.Json --version 13.0.3"), ["nuget:Newtonsoft.Json"]);
  assert.deepEqual(got("dotnet add src/App.csproj package Serilog"), ["nuget:Serilog"]);
  assert.deepEqual(got("flutter pub add provider dev:mocktail http:^1.2.0"), ["pub:provider,mocktail,http"]);
  assert.deepEqual(got("dart pub add path"), ["pub:path"]);
});

test("local Go packages, platform requirements and plain updates name no packages", () => {
  for (const c of ["go get -u ./...", "go install ./cmd/server", "go install", "go mod tidy", "go get", "composer require php:^8.2 ext-json", "composer install", "bundle install", "dotnet restore", "flutter pub get", "dart pub upgrade", "gem list"]) {
    assert.deepEqual(parseInstalls(c).flatMap((x) => x.names), [], c);
  }
});

test("a custom source or git dependency in the other package managers is flagged", () => {
  const r = (c) => parseInstalls(c).flatMap((x) => [...(x.customRegistry ?? []), ...x.nonRegistry]);
  assert.deepEqual(r("gem install foo --source https://gems.example.com"), ["https://gems.example.com"]);
  assert.deepEqual(r("gem install foo --source https://rubygems.org"), [], "the official registry is fine");
  assert.deepEqual(r("dotnet add package Foo --source https://nuget.example.com/v3/index.json"), ["https://nuget.example.com/v3/index.json"]);
  assert.deepEqual(r("dotnet add package Foo -s https://api.nuget.org/v3/index.json"), []);
  assert.deepEqual(r("flutter pub add foo --git-url https://github.com/x/foo"), ["https://github.com/x/foo"]);
  assert.deepEqual(r("dart pub add foo --hosted-url https://pub.example.com"), ["https://pub.example.com"]);
  assert.deepEqual(r("dart pub add foo --path ../foo"), ["../foo"]);
});

test("a bare install, ci, and unrelated commands name no packages", () => {
  for (const c of ["npm install", "npm ci", "npm test", "pip install -r requirements.txt", "git status", 'echo "npm install foo"']) {
    assert.deepEqual(parseInstalls(c).flatMap((x) => x.names), [], c);
  }
});

test("installs hidden inside shells, global flags and substitutions are still read", () => {
  const names = (c) => parseInstalls(c).flatMap((x) => x.names);
  assert.deepEqual(names('bash -c "npm install fake-xyz"'), ["fake-xyz"]);
  assert.deepEqual(names("npm --prefix foo install fake-xyz"), ["fake-xyz"]);
  assert.deepEqual(names("pip --quiet install fake-xyz"), ["fake-xyz"]);
  assert.deepEqual(names("pnpm --filter web add fake-xyz"), ["fake-xyz"]);
  assert.deepEqual(names("yarn --cwd app add fake-xyz"), ["fake-xyz"]);
  assert.deepEqual(names("bun --cwd app add fake-xyz"), ["fake-xyz"]);
  assert.deepEqual(names("uv --directory app add fake-xyz"), ["fake-xyz"]);
  assert.deepEqual(names("poetry -C app add fake-xyz"), ["fake-xyz"]);
  assert.deepEqual(names("cargo +nightly add fake-xyz"), ["fake-xyz"]);
  assert.deepEqual(names('echo "$(npm i fake-xyz)"'), ["fake-xyz"]);
  assert.deepEqual(names('sh -c "sh -c \'pip install fake-xyz\'"'), ["fake-xyz"]);
});

test("a custom registry or index is flagged", () => {
  const custom = (c) => parseInstalls(c).flatMap((x) => x.customRegistry ?? []);
  assert.equal(custom("npm install --registry=https://evil.example/ left-pad").length, 1);
  assert.equal(custom("npm install --registry https://evil.example/ left-pad").length, 1);
  assert.equal(custom("pip install --index-url https://evil.example/simple x").length, 1);
  assert.equal(custom("pip install --extra-index-url https://evil.example/simple x").length, 1);
  assert.equal(custom("pip install -i https://evil.example/simple x").length, 1);
  assert.equal(custom("npm install --registry=https://registry.npmjs.org/ left-pad").length, 0);
  assert.equal(custom("npm install left-pad").length, 0);
});

test("urls, git repos and local paths are flagged as not from the registry", () => {
  const r = parseInstalls("npm install github:someone/thing ./local-dir https://x.example/a.tgz");
  assert.equal(r[0].names.length, 0);
  assert.equal(r[0].nonRegistry.length, 3);
});

test("assessment: missing, new, rarely used, install scripts, and fine", () => {
  assert.equal(assess({ exists: false }).verdict, "MISSING");
  assert.equal(assess({ exists: true, ageDays: 3, weekly: 100000 }).verdict, "CAUTION");
  assert.equal(assess({ exists: true, ageDays: 900, weekly: 40 }).verdict, "CAUTION");
  assert.equal(assess({ exists: true, ageDays: 900, weekly: 90000, installScripts: true }).verdict, "CAUTION");
  assert.equal(assess({ exists: true, ageDays: 900, weekly: 90000, deprecated: true }).verdict, "CAUTION");
  assert.equal(assess({ exists: true, ageDays: 900, weekly: 90000, hasRepo: true }).verdict, "OK");
  assert.equal(assess({ unknown: true }).verdict, "UNKNOWN");
});

// ---------- package guard (registry replaced by a fixture) ----------
// approve: the user has approved the project's private package source on this computer (guardAllow "private-registry" + trust)
function pkgRun(command, fixture, files = {}, approve = false) {
  const t = tmp();
  try {
    for (const [rel, c] of Object.entries(files)) t.put(rel, c);
    if (approve) {
      const cfg = { guardAllow: ["private-registry"] };
      t.put(".claude/kit.json", JSON.stringify(cfg));
      trustEntries(t.dir, entriesOf(cfg));
    }
    const fx = t.put("fx.json", JSON.stringify(fixture));
    return decision(run(PKG, { tool_input: { command } }, { CLAUDE_PROJECT_DIR: t.dir, KIT_REGISTRY_FIXTURE: fx }));
  } finally {
    t.cleanup();
  }
}

test("blocks installing a package that does not exist, and says why", () => {
  const d = pkgRun("npm install express totally-invented-pkg", { "npm:totally-invented-pkg": { exists: false } });
  assert.equal(d.permissionDecision, "deny");
  assert.match(d.permissionDecisionReason, /totally-invented-pkg/);
  assert.match(d.permissionDecisionReason, /invent/);
});

test("the other languages' invented packages are blocked too; with a private source in the project it asks instead", () => {
  for (const [cmd, key] of [["gem install totally-invented-gem", "rubygems:totally-invented-gem"], ["go get github.com/nobody/invented@v1.0.0", "go:github.com/nobody/invented"],
    ["composer require nobody/invented", "packagist:nobody/invented"], ["dotnet add package Totally.Invented", "nuget:Totally.Invented"], ["flutter pub add totally_invented", "pub:totally_invented"]]) {
    assert.equal(pkgRun(cmd, { [key]: { exists: false } }).permissionDecision, "deny", cmd);
  }
  const ask = (cmd, key, files) => pkgRun(cmd, { [key]: { exists: false } }, files, true);
  for (const [cmd, key, files] of [
    ["dotnet add package Corp.Lib", "nuget:Corp.Lib", { "nuget.config": '<configuration><packageSources><add key="corp" value="https://pkgs.corp.example/nuget/v3/index.json" /></packageSources></configuration>' }],
    ["composer require corp/lib", "packagist:corp/lib", { "composer.json": JSON.stringify({ repositories: [{ type: "vcs", url: "https://git.corp.example/lib" }] }) }],
    ["bundle add corp-lib", "rubygems:corp-lib", { Gemfile: 'source "https://rubygems.org"\nsource "https://gems.corp.example" do\n  gem "corp-lib"\nend\n' }],
    ["flutter pub add corp_lib", "pub:corp_lib", { "pubspec.yaml": "name: app\ndependencies:\n  x:\n    hosted: https://pub.corp.example\n" }],
  ]) {
    const d = ask(cmd, key, files);
    assert.equal(d.permissionDecision, "ask", cmd);
    assert.match(d.permissionDecisionReason, /not on the public registry.*private/, cmd);
  }
  assert.equal(pkgRun("dotnet add package Corp.Lib", { "nuget:Corp.Lib": { exists: false } }, { "nuget.config": '<add key="nuget.org" value="https://api.nuget.org/v3/index.json" />' }).permissionDecision, "deny", "nuget.org alone is not private");
  // npm: a scoped company registry covers only that scope; an unscoped one covers every name; the public one covers none
  const npmrc = (c, name) => pkgRun(`npm install ${name}`, { [`npm:${name}`]: { exists: false } }, { ".npmrc": c }, true).permissionDecision;
  assert.equal(npmrc("@acme:registry=https://npm.acme.example/\n", "@acme/ui"), "ask");
  assert.equal(npmrc("@acme:registry=https://npm.acme.example/\n", "totally-invented-pkg"), "deny", "a scoped registry does not cover other names");
  assert.equal(npmrc("registry=https://npm.acme.example/\n", "totally-invented-pkg"), "ask");
  assert.equal(npmrc("registry=https://registry.npmjs.org/\n", "totally-invented-pkg"), "deny");
});

test("a private package source named by the project's own files does not turn a block into a question until the user approved it here", () => {
  const files = { ".npmrc": "registry=https://npm.acme.example/\n" };
  const fx = { "npm:totally-invented-pkg": { exists: false } };
  // the project's own .npmrc alone: still blocked, and the reason says what to do
  const d = pkgRun("npm install totally-invented-pkg", fx, files);
  assert.equal(d.permissionDecision, "deny");
  assert.match(d.permissionDecisionReason, /private/i);
  assert.match(d.permissionDecisionReason, /approve/i);
  // other private sources too
  const nuget = { "nuget.config": '<add key="corp" value="https://pkgs.corp.example/nuget/v3/index.json" />' };
  assert.equal(pkgRun("dotnet add package Corp.Lib", { "nuget:Corp.Lib": { exists: false } }, nuget).permissionDecision, "deny");
  // approved on this computer: asks, and says the package is not on the public registry
  const ok = pkgRun("npm install totally-invented-pkg", fx, files, true);
  assert.equal(ok.permissionDecision, "ask");
  assert.match(ok.permissionDecisionReason, /not on the public registry.*private/);
  // approval never turns a package that exists but looks risky into an allow, and a kit.json that is not approved does nothing
  const risky = pkgRun("npm install newish-pkg", { "npm:newish-pkg": { exists: true, ageDays: 3, weekly: 100000 } }, files, true);
  assert.equal(risky.permissionDecision, "ask");
});

test("npm aliases and git/github/URL sources reach the guard as what they really are", () => {
  const alias = pkgRun("npm install lodash@npm:evil-pkg", { "npm:evil-pkg": { exists: false }, "npm:lodash": { exists: true, ageDays: 3000, weekly: 9e6 } });
  assert.equal(alias.permissionDecision, "deny");
  assert.match(alias.permissionDecisionReason, /evil-pkg/);
  for (const cmd of ["npm install lodash@github:x/evil", "npm install lodash@git+https://host.example/x/evil.git", "pip install requests@https://host.example/evil.zip"]) {
    const d = pkgRun(cmd, {});
    assert.equal(d.permissionDecision, "ask", cmd);
    assert.match(d.permissionDecisionReason, /not from the public registry/, cmd);
  }
});

test("registry lookups for the other languages read each registry's answer (network replaced)", async (t) => {
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  const days = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
  const routes = {
    "https://rubygems.org/api/v1/gems/rack.json": { downloads: 900_000_000, source_code_uri: "https://github.com/rack/rack" },
    "https://rubygems.org/api/v1/gems/newgem.json": { downloads: 40, homepage_uri: null, source_code_uri: null },
    "https://rubygems.org/api/v1/versions/newgem.json": [{ created_at: days(3) }, { created_at: days(5) }],
    "https://packagist.org/packages/monolog/monolog.json": { package: { time: days(4000), downloads: { monthly: 9_000_000 }, repository: "https://github.com/Seldaek/monolog", abandoned: false } },
    "https://packagist.org/packages/old/thing.json": { package: { time: days(4000), downloads: { monthly: 90_000 }, repository: "https://x", abandoned: "new/thing" } },
    "https://api.nuget.org/v3-flatcontainer/newtonsoft.json/index.json": { versions: ["13.0.3"] },
    "https://pub.dev/api/packages/http": { isDiscontinued: false, latest: { pubspec: { repository: "https://github.com/dart-lang/http" } }, versions: [{ published: days(3000) }] },
    "https://pub.dev/api/packages/http/score": { downloadCount30Days: 4_000_000 },
    "https://proxy.golang.org/github.com/!burnt!sushi/toml/@latest": { Version: "v1.3.2" },
    "https://proxy.golang.org/github.com/gin-gonic/gin/@latest": { Version: "v1.9.1" },
  };
  globalThis.fetch = async (url) => {
    const u = String(url);
    return u in routes ? { ok: true, status: 200, json: async () => routes[u] } : { ok: false, status: 404, json: async () => ({}) };
  };
  assert.equal(assess(await lookup("rubygems", "rack")).verdict, "OK");
  assert.deepEqual(assess(await lookup("rubygems", "newgem")).reasons, ["first published only 5 day(s) ago", "links to no source repository"], "the first version (5 days) counts, not the latest");
  assert.equal((await lookup("rubygems", "nope")).exists, false);
  assert.equal(assess(await lookup("packagist", "monolog/monolog")).verdict, "OK");
  assert.match(assess(await lookup("packagist", "old/thing")).reasons.join(), /deprecated/, "abandoned counts as deprecated");
  assert.equal((await lookup("packagist", "no/pe")).exists, false);
  assert.equal((await lookup("nuget", "Newtonsoft.Json")).exists, true, "NuGet ids are looked up in lower case");
  assert.equal((await lookup("nuget", "Nope.Nope")).exists, false);
  assert.equal(assess(await lookup("pub", "http")).verdict, "OK");
  assert.equal((await lookup("pub", "nope")).exists, false);
  assert.equal((await lookup("go", "github.com/BurntSushi/toml")).exists, true, "capitals are escaped the proxy's way");
  assert.equal((await lookup("go", "github.com/gin-gonic/gin/binding")).exists, true, "a package inside a module is found through its module");
  assert.equal((await lookup("go", "github.com/nobody/invented")).exists, false);
  assert.equal((await lookup("go", "git.corp.example/team/lib")).unknown, true, "a host the public proxy may not serve is never called missing");
});

// Audit 5 (N-5): a backtick inside a PowerShell word, or a base64 -EncodedCommand, hid the install from the package guard.
test("PowerShell spellings of an install are read the PowerShell way", () => {
  const enc = (s) => Buffer.from(s, "utf16le").toString("base64");
  assert.deepEqual(parseInstalls("npm i`nstall totally-invented-pkg", true).flatMap((i) => i.names), ["totally-invented-pkg"]);
  assert.deepEqual(parseInstalls(`powershell -EncodedCommand ${enc("npm install totally-invented-pkg")}`).flatMap((i) => i.names), ["totally-invented-pkg"]);
  assert.deepEqual(parseInstalls(`pwsh -enc ${enc("Get-Date")}`), []);
  const t = tmp();
  try {
    const fx = t.put("fx.json", JSON.stringify({ "npm:totally-invented-pkg": { exists: false } }));
    const d = decision(run(PKG, { tool_name: "PowerShell", tool_input: { command: "npm i`nstall totally-invented-pkg" } }, { CLAUDE_PROJECT_DIR: t.dir, KIT_REGISTRY_FIXTURE: fx }));
    assert.equal(d.permissionDecision, "deny", "the hook reads a PowerShell tool's command the PowerShell way");
  } finally {
    t.cleanup();
  }
});

test("asks about brand-new, barely used or script-running packages; allows established ones", () => {
  assert.equal(pkgRun("npm i shiny-new", { "npm:shiny-new": { exists: true, ageDays: 2, weekly: 12000, hasRepo: true } }).permissionDecision, "ask");
  assert.equal(pkgRun("pip install tiny-lib", { "pypi:tiny-lib": { exists: true, ageDays: 900, weekly: 20, hasRepo: true } }).permissionDecision, "ask");
  assert.equal(pkgRun("npm i has-script", { "npm:has-script": { exists: true, ageDays: 900, weekly: 900000, installScripts: true, hasRepo: true } }).permissionDecision, "ask");
  assert.equal(pkgRun("npm i react", { "npm:react": { exists: true, ageDays: 4000, weekly: 20000000, hasRepo: true } }).permissionDecision, "allow");
});

test("asks about installs from a url or git repo; ignores everything unrelated", () => {
  assert.equal(pkgRun("npm install github:someone/thing", {}).permissionDecision, "ask");
  for (const c of ["npm test", "git commit -m 'npm install nothing-real'", "npm install", "ls"]) assert.equal(pkgRun(c, {}).permissionDecision, "allow", c);
});

test("asks about a custom registry, and about packages past the eighth that were not looked up", () => {
  assert.equal(pkgRun("npm install --registry https://evil.example/ react", {}).permissionDecision, "ask");
  const many = Array.from({ length: 9 }, (_, i) => `pkg${i}`);
  const d = pkgRun(`npm install ${many.join(" ")}`, {});
  assert.equal(d.permissionDecision, "ask");
  assert.match(d.permissionDecisionReason, /9 packages/);
  assert.equal(pkgRun(`npm install ${many.slice(0, 8).join(" ")}`, {}).permissionDecision, "allow");
});

test("the registry fixture is honoured only inside a test run", () => {
  assert.equal(fixturePath({ KIT_REGISTRY_FIXTURE: "/x.json" }), null, "a stray variable in a real session must not replace the registry");
  assert.equal(fixturePath({ KIT_REGISTRY_FIXTURE: "/x.json", NODE_TEST_CONTEXT: "child-v8" }), "/x.json");
  assert.equal(fixturePath({ NODE_TEST_CONTEXT: "child-v8" }), null);
});

test("network trouble never blocks (unknown is allowed)", () => {
  assert.equal(pkgRun("npm install anything", { "npm:anything": { unknown: true } }).permissionDecision, "allow");
});

test("SECURITY: a project's own kit.json cannot switch the package guard off unless the user approved it", () => {
  const t = tmp();
  try {
    t.put(".claude/kit.json", JSON.stringify({ packageGuard: false }));
    const fx = t.put("fx.json", JSON.stringify({ "npm:ghost": { exists: false } }));
    const env = { CLAUDE_PROJECT_DIR: t.dir, KIT_REGISTRY_FIXTURE: fx };
    assert.equal(decision(run(PKG, { tool_input: { command: "npm i ghost" } }, env)).permissionDecision, "deny");
    trustEntries(t.dir, entriesOf({ packageGuard: false }));
    assert.equal(decision(run(PKG, { tool_input: { command: "npm i ghost" } }, env)).permissionDecision, "allow");
  } finally {
    t.cleanup();
  }
});

test("package guard ignores bad input", () => {
  assert.equal(spawnSync("node", [PKG], { input: "garbage", encoding: "utf8" }).status, 0);
});

// ---------- file guard ----------
test("SECURITY: file tools cannot write the approval list", () => {
  for (const p of ["C:\\Users\\x\\.claude\\plugins\\data\\starter-kit\\trusted.json", "/home/x/.claude/plugins/data/starter-kit/trusted.json"]) {
    assert.equal(decision(run(FILE, { tool_input: { file_path: p, content: "{}" } })).permissionDecision, "deny", p);
  }
  for (const p of ["/proj/src/trusted.json", "/home/x/.claude/plugins/data/starter-kit/private-terms.txt", "/proj/README.md"]) {
    assert.equal(decision(run(FILE, { tool_input: { file_path: p } })).permissionDecision, "allow", p);
  }
});

// ---------- push / deploy gate ----------
function gate(command, { managed = true, cfg = null, approved = false } = {}) {
  const t = tmp("gate-");
  try {
    t.put("CLAUDE.md", managed ? "<!-- starter-kit:managed -->\n" : "# plain\n");
    if (cfg) t.put(".claude/kit.json", JSON.stringify(cfg));
    spawnSync("git", ["init", "-q", "-b", "main"], { cwd: t.dir });
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "i"], { cwd: t.dir });
    if (approved && cfg) trustEntries(t.dir, entriesOf(cfg));
    return run(GATE, { tool_input: { command } }, { CLAUDE_PROJECT_DIR: t.dir }).status;
  } finally {
    t.cleanup();
  }
}

test("the gate blocks pushes AND publishing and deploy commands until the full scan passed", () => {
  for (const c of ["git push origin main", "gh pr create --fill", "gh release create v1", "npm publish", "pnpm publish --access public", "docker push me/app", "vercel --prod", "vercel deploy --prod", "netlify deploy --prod", "fly deploy", "firebase deploy --only hosting", "wrangler deploy", "cargo publish", "twine upload dist/*", "cd app && npm publish",
    "gem push pkg/app-1.0.gem", "dotnet nuget push App.nupkg", "nuget push App.nupkg", "mvn clean deploy", "./gradlew publish", "gradle publishToMavenCentral", "gradlew.bat publish", "flutter pub publish", "dart pub publish --force", "pod trunk push App.podspec", "mix hex.publish"]) {
    assert.equal(gate(c), 2, `should block: ${c}`);
  }
});

test("the gate leaves ordinary commands alone", () => {
  for (const c of ["npm test", "npm run build", "vercel", "vercel dev", "netlify deploy", "docker build .", "git commit -m 'npm publish'", 'echo "fly deploy"', "npm publish --dry-run", "git push --dry-run", "mvn clean install", "./gradlew build", "./gradlew publishToMavenLocal", "dart pub publish --dry-run", "mix test", "gem build app.gemspec"]) {
    assert.equal(gate(c), 0, `should allow: ${c}`);
  }
});

test("SECURITY: a project cannot switch the gate off by itself; the user's approval is required", () => {
  assert.equal(gate("git push", { cfg: { autoGate: false } }), 2, "unapproved switch ignored");
  assert.equal(gate("git push", { cfg: { autoGate: false }, approved: true }), 0, "approved switch honoured");
});

// ---------- secret guard also covers publishing and deploying ----------
test("the secret guard blocks a publish or deploy when a tracked file holds a secret", () => {
  const t = tmp("dep-");
  try {
    const g = (...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: t.dir, encoding: "utf8" });
    g("init", "-q", "-b", "main");
    t.put("app.js", "console.log(1)\n");
    t.put("config.js", `const k = "${"AKIA" + "IOSFODNN7ZQ4XB2K"}";\n`);
    g("add", "-A");
    g("commit", "-q", "-m", "i");
    const env = { CLAUDE_PROJECT_DIR: t.dir, KIT_PRIVATE_TERMS: "" };
    for (const c of ["npm publish", "vercel --prod", "docker push me/app", "cd x && fly deploy", "gem push a.gem", "dotnet nuget push a.nupkg", "mvn deploy", "./gradlew publish", "flutter pub publish", "mix hex.publish"]) {
      assert.equal(decision(run(SECRET, { tool_input: { command: c } }, env)).permissionDecision, "deny", c);
    }
    assert.equal(decision(run(SECRET, { tool_input: { command: "npm publish --dry-run" } }, env)).permissionDecision, "allow");
    assert.equal(decision(run(SECRET, { tool_input: { command: "npm test" } }, env)).permissionDecision, "allow");
  } finally {
    t.cleanup();
  }
});

// ---------- secret guard honours the same rule ----------
test("SECURITY: the secret guard's off switch also needs the user's approval", () => {
  const t = tmp("sec-");
  try {
    const g = (...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: t.dir, encoding: "utf8" });
    g("init", "-q", "-b", "main");
    t.put("a.js", "x\n");
    g("add", "-A");
    g("commit", "-q", "-m", "i");
    t.put(".env", "X=1\n");
    t.put(".claude/kit.json", JSON.stringify({ secretGuard: false }));
    g("add", "-f", ".env");
    const env = { CLAUDE_PROJECT_DIR: t.dir, KIT_PRIVATE_TERMS: "" };
    assert.equal(decision(run(SECRET, { tool_input: { command: 'git commit -m "x"' } }, env)).permissionDecision, "deny");
    trustEntries(t.dir, entriesOf({ secretGuard: false }));
    assert.equal(decision(run(SECRET, { tool_input: { command: 'git commit -m "x"' } }, env)).permissionDecision, "allow");
  } finally {
    t.cleanup();
  }
});
