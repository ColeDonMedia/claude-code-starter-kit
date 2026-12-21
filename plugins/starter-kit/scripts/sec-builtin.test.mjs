// Tests for sec-builtin.mjs, the kit's own no-install security checks. Run: node --test plugins/starter-kit/scripts/sec-builtin.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { entriesOf, trustEntries } from "./trust-lib.mjs";
import { checkCompose, checkDeps, checkDockerfile, checkLive, checkLockHosts, checkWorkflow, exitCodeFor, parseLock, render, scan } from "./sec-builtin.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "sec-builtin.mjs");
const rules = (fs) => fs.map((f) => f.rule).sort();

test("workflows: untrusted text in a shell step, stranger's code under pull_request_target, echoed secrets, unpinned actions", () => {
  const bad = [
    "on:", "  pull_request_target:", "permissions: write-all", "jobs:", "  t:", "    runs-on: ubuntu-latest", "    steps:",
    "      - uses: actions/checkout@v4", "        with:", "          ref: ${{ github.event.pull_request.head.sha }}",
    "      - run: |", "          echo \"${{ github.event.issue.title }}\"", "          echo ${{ secrets.TOKEN }}",
    "      - uses: ./local-action", "      - uses: actions/setup-node@1d0ff469b7ec7b3cb9d8673fde0c81c44821de2a",
  ].join("\n");
  assert.deepEqual(rules(checkWorkflow(bad, "ci.yml")), ["wf-injection", "wf-prt-checkout", "wf-secret-echo", "wf-unpinned", "wf-write-all"]);
  const good = ["on: pull_request", "jobs:", "  t:", "    steps:", "      - uses: actions/checkout@1d0ff469b7ec7b3cb9d8673fde0c81c44821de2a",
    "      - env:", "          TITLE: ${{ github.event.issue.title }}", "        run: echo \"$TITLE\"", "      - run: echo ${{ github.event.pull_request.number }}"].join("\n");
  assert.deepEqual(checkWorkflow(good, "ci.yml"), []);
});

test("Dockerfiles: baked secrets, curl into a shell, unpinned images and root are caught; a careful file passes", () => {
  const bad = "FROM node\nENV API_KEY=abc123\nARG NPM_TOKEN\nRUN curl -fsSL https://x.example/i.sh | sh\nADD https://x.example/a.tgz /a\nCMD node app.js";
  assert.deepEqual(rules(checkDockerfile(bad, "Dockerfile")), ["docker-add-url", "docker-latest", "docker-pipe-shell", "docker-root", "docker-secret", "docker-secret-arg"]);
  const good = "FROM node:22-slim AS build\nRUN npm ci\nFROM node:22-slim\nCOPY --from=build /app /app\nENV NODE_ENV=production\nENV DB_PASSWORD=$DB_PASSWORD\nUSER node\nCMD node app.js";
  assert.deepEqual(checkDockerfile(good, "Dockerfile"), []);
});

test("Compose: privileged, the Docker socket and a database open to the network are caught; a local-only port is fine", () => {
  const bad = "services:\n  db:\n    image: postgres:16\n    ports:\n      - \"5432:5432\"\n  x:\n    privileged: true\n    volumes:\n      - /var/run/docker.sock:/var/run/docker.sock\n";
  assert.deepEqual(rules(checkCompose(bad, "compose.yaml")), ["compose-db-exposed", "compose-docker-sock", "compose-privileged"]);
  assert.deepEqual(checkCompose("services:\n  db:\n    ports:\n      - \"127.0.0.1:5432:5432\"\n      - \"3000:3000\"\n", "compose.yaml"), []);
});

test("lockfiles from each language are read into name and version", () => {
  const npm = parseLock("package-lock.json", JSON.stringify({ packages: { "": { name: "me" }, "node_modules/left-pad": { version: "1.3.0" }, "node_modules/@a/b": { version: "2.0.0" }, "node_modules/l": { link: true } } }));
  assert.deepEqual(npm.map((p) => `${p.name}@${p.version}`), ["left-pad@1.3.0", "@a/b@2.0.0"]);
  assert.deepEqual(parseLock("requirements.txt", "flask==3.0.0\nrequests[socks]==2.31.0\n# x==1\ndjango>=4").map((p) => p.name), ["flask", "requests"]);
  assert.deepEqual(parseLock("Cargo.lock", "[[package]]\nname = \"me\"\nversion = \"0.1.0\"\n\n[[package]]\nname = \"serde\"\nversion = \"1.0.0\"\nsource = \"registry+https://x\"\n").map((p) => p.name), ["serde"]);
  assert.deepEqual(parseLock("go.sum", "golang.org/x/net v0.17.0 h1:a=\ngolang.org/x/net v0.17.0/go.mod h1:b=\n"), [{ ecosystem: "Go", name: "golang.org/x/net", version: "v0.17.0" }]);
  assert.deepEqual(parseLock("yarn.lock", "\"@babel/core@^7.0.0\":\n  version \"7.23.0\"\nlodash@^4:\n  version \"4.17.20\"\n").map((p) => `${p.name}@${p.version}`), ["@babel/core@7.23.0", "lodash@4.17.20"]);
  assert.deepEqual(parseLock("Gemfile.lock", "GEM\n  specs:\n    rack (2.2.3)\n      x (>= 1)\n").map((p) => p.name), ["rack"]);
  assert.deepEqual(parseLock("package-lock.json", "not json"), []);
  const pairs = (n, t) => parseLock(n, t).map((p) => `${p.ecosystem}:${p.name}@${p.version}`);
  assert.deepEqual(pairs("composer.lock", JSON.stringify({ packages: [{ name: "monolog/monolog", version: "3.5.0" }], "packages-dev": [{ name: "phpunit/phpunit", version: "v10.5.1" }] })), ["Packagist:monolog/monolog@3.5.0", "Packagist:phpunit/phpunit@10.5.1"]);
  assert.deepEqual(pairs("pubspec.lock", 'packages:\n  http:\n    dependency: "direct main"\n    description:\n      name: http\n      url: "https://pub.dev"\n    source: hosted\n    version: "1.2.0"\n  mine:\n    dependency: "direct main"\n    description:\n      path: "../mine"\n    source: path\n    version: "0.0.1"\n'), ["Pub:http@1.2.0"]);
  assert.deepEqual(pairs("Pipfile.lock", JSON.stringify({ default: { requests: { version: "==2.31.0" } }, develop: { pytest: { version: "==8.0.0" } } })), ["PyPI:requests@2.31.0", "PyPI:pytest@8.0.0"]);
  assert.deepEqual(pairs("packages.lock.json", JSON.stringify({ version: 1, dependencies: { "net8.0": { "Newtonsoft.Json": { type: "Direct", resolved: "13.0.3" }, "Mine": { type: "Project" } } } })), ["NuGet:Newtonsoft.Json@13.0.3"]);
  assert.deepEqual(pairs("gradle.lockfile", "# comment\ncom.google.guava:guava:32.1.3-jre=runtimeClasspath\nempty=\n"), ["Maven:com.google.guava:guava@32.1.3-jre"]);
  assert.deepEqual(pairs("mix.lock", '%{\n  "jason": {:hex, :jason, "1.4.1", "af1504e3", [:mix], [], "hexpm", "fb"},\n  "mine": {:git, "https://x", "abc", []},\n}\n'), ["Hex:jason@1.4.1"]);
});

test("lockfiles: a package fetched over plain http or from an unofficial host is caught; the official registries and a declared private registry pass", () => {
  const npmLock = JSON.stringify({ lockfileVersion: 3, packages: {
    "": { name: "app" },
    "node_modules/ok": { version: "1.0.0", resolved: "https://registry.npmjs.org/ok/-/ok-1.0.0.tgz" },
    "node_modules/plain": { version: "1.0.0", resolved: "http://registry.npmjs.org/plain/-/plain-1.0.0.tgz" },
    "node_modules/odd": { version: "2.0.0", resolved: "https://evil.example.net/odd/-/odd-2.0.0.tgz" },
    "node_modules/mine": { version: "3.0.0", resolved: "https://npm.corp.example.com/mine/-/mine-3.0.0.tgz" },
    "node_modules/local": { version: "1.0.0", resolved: "file:../local" },
  } });
  const f = checkLockHosts("package-lock.json", npmLock, { allowHosts: ["npm.corp.example.com"] });
  const by = (rule) => f.filter((x) => x.rule === rule);
  assert.equal(by("lock-plain-http").length, 1, "plain http is caught");
  assert.equal(by("lock-plain-http")[0].severity, "HIGH");
  assert.match(by("lock-plain-http")[0].message, /plain/);
  assert.equal(by("lock-odd-host").length, 1, "an unknown host is caught, a declared private one is not");
  assert.match(by("lock-odd-host")[0].message, /evil\.example\.net/);
  assert.equal(checkLockHosts("package-lock.json", npmLock, { allowHosts: [] }).filter((x) => x.rule === "lock-odd-host").length, 2, "without the declaration the private host is reported too");

  const yarn = 'ok@^1.0.0:\n  version "1.0.0"\n  resolved "https://registry.yarnpkg.com/ok/-/ok-1.0.0.tgz#abc"\n\nbad@^1.0.0:\n  version "1.0.0"\n  resolved "http://registry.yarnpkg.com/bad/-/bad-1.0.0.tgz#abc"\n';
  assert.deepEqual(checkLockHosts("yarn.lock", yarn).map((x) => x.rule), ["lock-plain-http"]);
  const pipfile = JSON.stringify({ _meta: { sources: [{ name: "pypi", url: "https://pypi.org/simple" }, { name: "x", url: "http://mirror.example.org/simple" }] } });
  assert.deepEqual(checkLockHosts("Pipfile.lock", pipfile).map((x) => x.rule), ["lock-plain-http"], "an http index is caught once, as plain http");
  assert.deepEqual(checkLockHosts("package-lock.json", "not json"), [], "an unreadable lockfile is left to the reader, which reports it");
});

test("a private registry listed in kit.json counts only once the owner approved it on this computer", async () => {
  const store = mkdtempSync(join(tmpdir(), "secb-trust-"));
  const before = process.env.KIT_DATA_DIR;
  process.env.KIT_DATA_DIR = store;
  const dir = mkdtempSync(join(tmpdir(), "secb-"));
  try {
    mkdirSync(join(dir, ".claude"));
    const cfg = { registryHosts: ["npm.corp.example.com"] };
    writeFileSync(join(dir, ".claude", "kit.json"), JSON.stringify(cfg));
    writeFileSync(join(dir, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/mine": { version: "1.0.0", resolved: "https://npm.corp.example.com/mine/-/mine-1.0.0.tgz" } } }));
    const odd = async () => (await scan(dir, { offline: true })).findings.filter((f) => f.rule === "lock-odd-host");
    assert.equal((await odd()).length, 1, "listed but not approved: still reported");
    assert.equal((await odd())[0].file, "package-lock.json");
    trustEntries(dir, entriesOf(cfg));
    assert.equal((await odd()).length, 0, "approved: the private registry passes");
  } finally {
    if (before === undefined) delete process.env.KIT_DATA_DIR;
    else process.env.KIT_DATA_DIR = before;
    rmSync(dir, { recursive: true, force: true });
    rmSync(store, { recursive: true, force: true });
  }
});

test("dependencies: OSV answers become findings with severity and the fixed version; known malware is HIGH", async () => {
  const fake = async (u, opts) => {
    if (u.endsWith("querybatch")) {
      const qs = JSON.parse(opts.body).queries;
      return { ok: true, json: async () => ({ results: qs.map((q) => ({ vulns: q.package.name === "lodash" ? [{ id: "GHSA-1" }] : q.package.name === "evil" ? [{ id: "MAL-2024-1" }] : [] })) }) };
    }
    if (u.endsWith("GHSA-1")) return { ok: true, json: async () => ({ id: "GHSA-1", summary: "prototype pollution", database_specific: { severity: "HIGH" }, affected: [{ package: { name: "lodash" }, ranges: [{ events: [{ introduced: "0" }, { fixed: "4.17.21" }] }] }] }) };
    return { ok: true, json: async () => ({ id: "MAL-2024-1" }) };
  };
  const out = await checkDeps([{ ecosystem: "npm", name: "lodash", version: "4.17.20" }, { ecosystem: "npm", name: "evil", version: "1.0.0" }, { ecosystem: "npm", name: "ok", version: "1.0.0" }], { fetchImpl: fake });
  assert.equal(out.length, 2);
  assert.equal(out[0].severity, "HIGH");
  assert.match(out[0].fix, /upgrade to 4\.17\.21/);
  assert.equal(out[1].rule, "dep-malware");
  assert.equal(out[1].severity, "HIGH");
});

test("past the detail limit a flaw is reported as severity unknown, never invented as MEDIUM; a severity the batch gave is kept", async () => {
  const pkgs = Array.from({ length: 70 }, (_, i) => ({ ecosystem: "npm", name: `p${i}`, version: "1.0.0" }));
  const fake = async (u, opts) => {
    if (u.endsWith("querybatch")) {
      const qs = JSON.parse(opts.body).queries;
      return { ok: true, json: async () => ({ results: qs.map((q) => ({ vulns: [q.package.name === "p65" ? { id: "GHSA-p65", database_specific: { severity: "CRITICAL" } } : { id: `GHSA-${q.package.name}` }] })) }) };
    }
    return { ok: true, json: async () => ({ id: decodeURIComponent(u.split("/").pop()), database_specific: { severity: "LOW" } }) };
  };
  const out = await checkDeps(pkgs, { fetchImpl: fake });
  assert.equal(out.length, 70);
  assert.equal(out.filter((f) => f.severity === "MEDIUM").length, 0, "no severity is made up");
  const p65 = out.find((f) => f.message.startsWith("p65 "));
  assert.equal(p65.severity, "HIGH", "a CRITICAL the batch response carried is kept");
  const unknown = out.filter((f) => /severity unknown/.test(f.message));
  assert.equal(unknown.length, 9, "10 beyond the 60 detail lookups, one of which the batch classified");
  assert.ok(unknown.every((f) => f.severity === "UNKNOWN"));
  const { render } = await import("./sec-builtin.mjs");
  assert.match(render({ findings: unknown.slice(0, 1), notes: [] }), /^UNKNOWN dep-flaw/);
});

test("every request to OSV and to the local app carries a timeout", async () => {
  const seen = [];
  const fake = async (u, opts) => {
    seen.push(opts?.signal instanceof AbortSignal);
    if (String(u).endsWith("querybatch")) return { ok: true, json: async () => ({ results: [{ vulns: [{ id: "GHSA-1" }] }] }) };
    return { ok: true, status: 200, headers: new Headers({ "content-type": "text/plain" }), text: async () => "", json: async () => ({ id: "GHSA-1" }) };
  };
  await checkDeps([{ ecosystem: "npm", name: "a", version: "1.0.0" }], { fetchImpl: fake });
  await checkLive("http://127.0.0.1:1/", { fetchImpl: fake });
  assert.ok(seen.length >= 3 && seen.every(Boolean), seen.join(","));
});

test("no internet is reported as not checked, never as a pass", async () => {
  const dir = mkdtempSync(join(tmpdir(), "secb-"));
  try {
    writeFileSync(join(dir, "requirements.txt"), "flask==3.0.0\n");
    const res = await scan(dir, { fetchImpl: async () => { throw new Error("offline"); } });
    assert.deepEqual(res.findings, []);
    assert.match(res.notes.join(" "), /not checked.*not a pass/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("live: a careless local server is caught (headers, CORS with cookies, script-readable session, served .env, stack trace)", async () => {
  const careless = createServer((req, res) => {
    if (req.url === "/.env") return res.end("DATABASE_URL=postgres://x\n");
    if (req.url.startsWith("/__starter_kit")) return (res.statusCode = 500), res.end("Error\n    at handler (/app/server.js:10:5)\n");
    res.setHeader("content-type", "text/html");
    res.setHeader("x-powered-by", "Express");
    res.setHeader("access-control-allow-origin", req.headers.origin || "*");
    res.setHeader("access-control-allow-credentials", "true");
    res.setHeader("set-cookie", "session=abc; Path=/");
    res.end("<html></html>");
  });
  const careful = createServer((req, res) => {
    res.statusCode = req.url === "/" ? 200 : 404;
    res.setHeader("content-type", "text/html");
    res.setHeader("content-security-policy", "default-src 'self'; frame-ancestors 'self'");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "strict-origin-when-cross-origin");
    res.setHeader("set-cookie", "session=abc; HttpOnly; SameSite=Lax; Path=/");
    res.end(req.url === "/" ? "<html></html>" : "Not found");
  });
  await Promise.all([new Promise((r) => careless.listen(0, "127.0.0.1", r)), new Promise((r) => careful.listen(0, "127.0.0.1", r))]);
  try {
    const bad = await checkLive(`http://127.0.0.1:${careless.address().port}/`);
    assert.deepEqual(rules(bad), ["cookie-httponly", "cookie-samesite", "cors-any-credentials", "error-trace", "hdr-csp", "hdr-frame", "hdr-nosniff", "hdr-referrer", "hdr-version", "leak-file"]);
    assert.deepEqual(await checkLive(`http://127.0.0.1:${careful.address().port}/`), []);
    await assert.rejects(checkLive("https://example.com/"), /only run against this computer/);
  } finally {
    careless.close();
    careful.close();
  }
});

test("the command blocks on a HIGH finding and refuses a real site", () => {
  const dir = mkdtempSync(join(tmpdir(), "secb-"));
  try {
    writeFileSync(join(dir, "Dockerfile"), "FROM node:22\nENV STRIPE_SECRET_KEY=abc\nUSER node\n");
    const r = spawnSync(process.execPath, [SCRIPT, "--project", dir, "--offline"], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^HIGH docker-secret Dockerfile:2: STRIPE_SECRET_KEY is written into the image/m);
    const bad = spawnSync(process.execPath, [SCRIPT, "--project", dir, "--url", "https://example.com"], { encoding: "utf8" });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /never touch a real site/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the same unpinned problem in one workflow is reported once, with every line", async () => {
  const { render } = await import("./sec-builtin.mjs");
  const wf = ["jobs:", "  t:", "    steps:", "      - uses: actions/checkout@v7", "      - uses: actions/setup-node@v7", "      - uses: actions/checkout@v7"].join("\n");
  const out = render({ findings: checkWorkflow(wf, ".github/workflows/ci.yml"), notes: [] });
  assert.equal(out.split("\n").length, 1);
  assert.match(out, /^MEDIUM wf-unpinned \.github\/workflows\/ci\.yml:4,5,6: 3 steps are not pinned .*\(actions\/checkout@v7, actions\/setup-node@v7\)/);
});

test("a lockfile that cannot be read is said so and is not a clean result", async () => {
  const dir = mkdtempSync(join(tmpdir(), "secb-"));
  try {
    writeFileSync(join(dir, "package-lock.json"), "{ this is not json");
    const res = await scan(dir, { fetchImpl: async () => { throw new Error("must not be called"); } });
    assert.match(res.notes.join(" "), /package-lock\.json could not be read.*nothing in it was checked.*not a pass/i);
    assert.equal(res.incomplete.length, 1);
    const text = render(res);
    assert.doesNotMatch(text, /^No findings from the built-in checks\.$/m);
    assert.match(text, /not a pass/);
    const r = spawnSync(process.execPath, [SCRIPT, "--project", dir, "--offline"], { encoding: "utf8" });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stdout, /could not be read/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a dependency check that did not run exits 2, except when the person chose --offline; a real HIGH still wins", async () => {
  const dir = mkdtempSync(join(tmpdir(), "secb-"));
  try {
    writeFileSync(join(dir, "requirements.txt"), "flask==3.0.0\n");
    const down = await scan(dir, { fetchImpl: async () => { throw new Error("offline"); } });
    assert.equal(exitCodeFor(down), 2, "OSV unreachable by accident is not a pass");
    assert.match(render(down), /not a pass/);
    const chosen = await scan(dir, { offline: true });
    assert.equal(exitCodeFor(chosen), 0, "--offline is the person's own choice");
    assert.match(chosen.notes.join(" "), /not checked.*not a pass/i, "but the result still says nothing was checked");
    assert.equal(exitCodeFor({ findings: [{ severity: "HIGH" }], incomplete: down.incomplete }), 1);
    assert.equal(exitCodeFor({ findings: [], incomplete: [] }), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("live checks that could not run are not a clean result either", async () => {
  const dir = mkdtempSync(join(tmpdir(), "secb-"));
  try {
    const res = await scan(dir, { url: "http://127.0.0.1:1/", fetchImpl: async () => { throw new Error("refused"); } });
    assert.equal(res.incomplete.length, 1);
    assert.equal(exitCodeFor(res), 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("when only 60 flaws get details, the result says how many more there are", async () => {
  const pkgs = Array.from({ length: 70 }, (_, i) => ({ ecosystem: "npm", name: `p${i}`, version: "1.0.0" }));
  const fake = async (u, opts) => {
    if (u.endsWith("querybatch")) return { ok: true, json: async () => ({ results: JSON.parse(opts.body).queries.map((q) => ({ vulns: [{ id: `GHSA-${q.package.name}` }] })) }) };
    return { ok: true, json: async () => ({ id: decodeURIComponent(u.split("/").pop()), database_specific: { severity: "LOW" } }) };
  };
  const notes = [];
  const out = await checkDeps(pkgs, { fetchImpl: fake, notes });
  assert.equal(out.length, 70);
  assert.match(notes.join(" "), /looked up for 60 of 70.*10 more/i);
  const dir = mkdtempSync(join(tmpdir(), "secb-"));
  try {
    writeFileSync(join(dir, "requirements.txt"), pkgs.map((p) => `${p.name}==1.0.0`).join("\n"));
    const res = await scan(dir, { fetchImpl: fake });
    assert.match(res.notes.join(" "), /10 more/);
    assert.equal(exitCodeFor(res), 2, "10 flaws of unknown severity may hide a HIGH one: not a pass");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a flaw whose details could not be looked up is severity unknown, said in the notes, and the run is not a pass", async () => {
  const pkgs = [{ ecosystem: "npm", name: "a", version: "1.0.0" }, { ecosystem: "npm", name: "b", version: "1.0.0" }];
  const fake = async (u, opts) => {
    if (u.endsWith("querybatch")) return { ok: true, json: async () => ({ results: JSON.parse(opts.body).queries.map((q) => ({ vulns: [{ id: `GHSA-${q.package.name}` }] })) }) };
    if (u.endsWith("GHSA-a")) throw new Error("timed out");
    if (u.endsWith("GHSA-b")) return { ok: false, status: 503 };
    return { ok: true, json: async () => ({}) };
  };
  const notes = [];
  const out = await checkDeps(pkgs, { fetchImpl: fake, notes });
  assert.deepEqual(out.map((f) => f.severity), ["UNKNOWN", "UNKNOWN"]);
  assert.match(notes.join(" "), /could not be looked up for 2 known flaws/i);
  assert.equal(exitCodeFor({ findings: out, incomplete: [] }), 2);
  // Every severity known and none HIGH: a pass. A HIGH one still blocks first.
  assert.equal(exitCodeFor({ findings: [{ severity: "LOW" }, { severity: "MEDIUM" }], incomplete: [] }), 0);
  assert.equal(exitCodeFor({ findings: [{ severity: "UNKNOWN" }, { severity: "HIGH" }], incomplete: [] }), 1);
});
