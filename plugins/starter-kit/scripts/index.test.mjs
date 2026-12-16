// Big codebases: the code index, impact analysis, scoped test selection and the context pack's use of the index.
// Run: node --test plugins/starter-kit/scripts/index.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readdirSync, readFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFile, buildIndex, impact, findSymbol, findElsewhere, hubs, areas, indexPath, isTestFile } from "./code-index.mjs";
import { entriesOf, trustEntries } from "./trust-lib.mjs";
import { selectTests } from "./scoped-tests.mjs";
import { buildPack } from "./context-pack.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

function project(files, { git = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "idx-"));
  const store = mkdtempSync(join(tmpdir(), "idxstore-"));
  process.env.STARTER_KIT_INDEX_DIR = store;
  for (const [p, s] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), s);
  }
  if (git) spawnSync("git", ["-C", dir, "init", "-q"]);
  return { dir, store, put: (p, s) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), s); }, done: () => { for (const d of [dir, store]) { try { rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a temp folder git is still writing to (seen on GitHub Linux): the system clears it */ } } } };
}

test("symbols and imports are read for each language", () => {
  const js = parseFile("import { a } from './a';\nexport { b } from \"../b.js\";\nconst c = require('./c')\nexport async function load() {}\nexport default class Store {}\nexport const add = (x) => x\ninterface Props {}\n", "js");
  assert.deepEqual(js.specs.sort(), ["../b.js", "./a", "./c"]);
  assert.deepEqual(js.symbols.map((s) => s[0]), ["load", "Store", "add", "Props"]);
  const py = parseFile("from .models import User, Order\nfrom app import utils\nimport os, app.db\nclass Repo:\n    def get(self):\n        pass\n", "py");
  for (const s of [".models", ".models.User", "app.utils", "os", "app.db"]) assert.ok(py.specs.includes(s), s);
  assert.deepEqual(py.symbols.map((s) => s[0]), ["Repo", "get"]);
  const go = parseFile('package x\nimport (\n  "fmt"\n  db "example.com/app/internal/db"\n)\nfunc (s *Server) Start() {}\ntype Server struct{}\n', "go");
  assert.deepEqual(go.specs.sort(), ["example.com/app/internal/db", "fmt"]);
  assert.deepEqual(go.symbols.map((s) => s[0]), ["Start", "Server"]);
  const rs = parseFile("mod auth;\nuse crate::db::pool;\npub fn run() {}\npub struct App;\n", "rs");
  assert.deepEqual(rs.specs.sort(), ["auth", "crate::db::pool"]);
  assert.deepEqual(parseFile("import com.shop.billing.Invoice;\npublic class Cart {\n  public void add(Item i) {\n", "java").symbols.map((s) => s[0]), ["Cart", "add"]);
  assert.deepEqual(parseFile("<?php\nuse App\\Models\\User;\nclass Ctl {\n  public function show() {}\n", "php").specs, ["App\\Models\\User"]);
  assert.deepEqual(parseFile("require_relative 'lib/thing'\ndef go!\nend\n", "rb").specs, ["lib/thing"]);
  assert.deepEqual(parseFile('#include "util.h"\n#include <stdio.h>\n', "c").specs, ["util.h"]);
});

test("keywords are not mistaken for function names, and a pathological line cannot hang the parser", () => {
  const c = parseFile("int main(void) {\n  if (x) {\n  while (y) {\n", "c");
  assert.deepEqual(c.symbols.map((s) => s[0]), ["main"]);
  const t0 = Date.now();
  parseFile("int " + "a ".repeat(5000) + "(" + "\n" + "x".repeat(200000), "c");
  parseFile("import " + "{ a, ".repeat(20000), "js");
  assert.ok(Date.now() - t0 < 3000, "parser is too slow on odd input");
});

test("imports are resolved to real files across languages", () => {
  const p = project({
    "src/app.ts": "import { db } from './db';\nimport { log } from '@/util/log';\n",
    "src/db/index.ts": "export const db = 1;\n",
    "src/util/log.ts": "export function log() {}\n",
    "app/services/orders.py": "from ..models import order\nfrom app.models.user import User\n",
    "app/models/order.py": "class Order: pass\n",
    "app/models/user.py": "class User: pass\n",
    "app/__init__.py": "",
    "go.mod": "module example.com/shop\n",
    "cmd/main.go": 'package main\nimport "example.com/shop/internal/pay"\nfunc main() {}\n',
    "internal/pay/pay.go": "package pay\nfunc Charge() {}\n",
    "src/main.rs": "mod auth;\nuse crate::billing::invoice;\n",
    "src/auth.rs": "pub fn login() {}\n",
    "src/billing/invoice.rs": "pub fn total() {}\n",
    "java/com/shop/Cart.java": "import com.shop.billing.Invoice;\npublic class Cart {}\n",
    "java/com/shop/billing/Invoice.java": "public class Invoice {}\n",
  });
  try {
    const { index } = buildIndex(p.dir);
    const deps = (f) => index.files[f].deps.sort();
    assert.deepEqual(deps("src/app.ts"), ["src/db/index.ts", "src/util/log.ts"]);
    assert.deepEqual(deps("app/services/orders.py"), ["app/models/order.py", "app/models/user.py"]);
    assert.deepEqual(deps("cmd/main.go"), ["internal/pay/pay.go"]);
    assert.deepEqual(deps("src/main.rs"), ["src/auth.rs", "src/billing/invoice.rs"]);
    assert.deepEqual(deps("java/com/shop/Cart.java"), ["java/com/shop/billing/Invoice.java"]);
  } finally {
    p.done();
  }
});

test("impact finds dependents through several steps, with distances, and survives import cycles", () => {
  const p = project({
    "a.js": "export const a = 1\n",
    "b.js": "import './a.js'\n",
    "c.js": "import './b.js'\nimport './d.js'\n",
    "d.js": "import './c.js'\n",
    "e.test.js": "import './c.js'\n",
    "x.js": "export const x = 1\n",
  });
  try {
    const { index } = buildIndex(p.dir);
    const hits = impact(index, ["a.js"]);
    assert.deepEqual(hits.map((h) => [h.file, h.distance]), [["b.js", 1], ["c.js", 2], ["d.js", 3], ["e.test.js", 3]]);
    assert.deepEqual(impact(index, ["x.js"]), []);
    assert.deepEqual(hubs(index)[0], { file: "c.js", dependents: 2 });
    assert.ok(findSymbol(index, "a")[0].file === "a.js");
  } finally {
    p.done();
  }
});

test("the index is incremental, lives outside the project, and notices new and deleted files", () => {
  const p = project({ "a.js": "import './b.js'\n", "c.js": "export function c() {}\n" });
  try {
    let r = buildIndex(p.dir);
    assert.equal(r.reread, 2);
    assert.deepEqual(r.index.files["a.js"].deps, [], "b.js does not exist yet");
    assert.ok(existsSync(indexPath(p.dir)) && !readdirSync(p.dir).some((f) => f.startsWith(".claude")));
    r = buildIndex(p.dir);
    assert.equal(r.reread, 0, "unchanged files must not be re-read");
    p.put("b.js", "export const b = 1\n");
    r = buildIndex(p.dir);
    assert.equal(r.reread, 1);
    assert.deepEqual(r.index.files["a.js"].deps, ["b.js"], "a new file turns an unresolved import into a link");
    p.put("c.js", "export function renamed() {}\n");
    utimesSync(join(p.dir, "c.js"), new Date(), new Date(Date.now() + 5000));
    r = buildIndex(p.dir);
    assert.equal(r.index.files["c.js"].symbols[0][0], "renamed");
    rmSync(join(p.dir, "b.js"));
    r = buildIndex(p.dir);
    assert.ok(!r.index.files["b.js"]);
    assert.deepEqual(r.index.files["a.js"].deps, []);
  } finally {
    p.done();
  }
});

test("in a git repository, a committed file that is then edited is re-read (git hashes, then the working copy)", () => {
  const p = project({ "a.js": "export function one() {}\n", "b.js": "export function two() {}\n" });
  try {
    const g = (...a) => spawnSync("git", ["-C", p.dir, ...a], { encoding: "utf8" });
    g("-c", "user.email=t@example.com", "-c", "user.name=t", "add", "-A");
    g("-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "x");
    let r = buildIndex(p.dir);
    assert.ok(r.index.files["a.js"].sig.startsWith("git:"));
    assert.equal(buildIndex(p.dir).reread, 0);
    p.put("a.js", "export function changed() {}\n");
    r = buildIndex(p.dir);
    assert.equal(r.reread, 1);
    assert.equal(r.index.files["a.js"].symbols[0][0], "changed");
    assert.equal(buildIndex(p.dir).reread, 0, "an edited but unchanged-since file is not re-read again");
  } finally {
    p.done();
  }
});

test("ignored, vendored and generated files stay out of the index", () => {
  const p = project({ ".gitignore": "secret/\n", "src/a.js": "x", "secret/b.js": "x", "node_modules/z/index.js": "x", "vendor/v.go": "x", "web/app.min.js": "x", "types.d.ts": "x" });
  try {
    assert.deepEqual(Object.keys(buildIndex(p.dir).index.files), ["src/a.js"]);
  } finally {
    p.done();
  }
});

test("areas summarise the codebase by top-level folder", () => {
  const p = project({ "api/a.py": "1\n2\n", "api/b.py": "1\n", "web/c.ts": "1\n" });
  try {
    const ar = areas(buildIndex(p.dir).index);
    assert.equal(ar[0].area, "api/");
    assert.equal(ar[0].files, 2);
  } finally {
    p.done();
  }
});

// ---- scoped tests ----
function shop() {
  return project({
    "src/price.js": "export function price() {}\n",
    "src/cart.js": "import { price } from './price.js'\n",
    "src/checkout.js": "import './cart.js'\n",
    "src/other.js": "export const other = 1\n",
    "test/cart.test.js": "import '../src/cart.js'\n",
    "test/checkout.test.js": "import '../src/checkout.js'\n",
    "test/other.test.js": "import '../src/other.js'\n",
    "src/price.spec.js": "// sits next to price.js\n",
    "src/lonely.js": "export const l = 1\n",
  });
}
test("scoped tests: a change selects the tests of everything that depends on it, and nothing else", () => {
  const p = shop();
  try {
    const { index } = buildIndex(p.dir);
    const r = selectTests(index, ["src/price.js"]);
    assert.equal(r.full, false);
    assert.deepEqual(r.tests, ["src/price.spec.js", "test/cart.test.js", "test/checkout.test.js"]);
  } finally {
    p.done();
  }
});
test("scoped tests: when it can't be sure, it says to run the full suite", () => {
  const p = shop();
  try {
    const { index } = buildIndex(p.dir);
    assert.match(selectTests(index, ["package.json"]).reason, /package\.json/);
    assert.equal(selectTests(index, ["scripts/deploy.sh"]).full, true);
    assert.match(selectTests(index, ["src/lonely.js"]).reason, /no test was found/);
    assert.equal(selectTests(index, ["src/price.js"], { max: 1 }).full, true);
    const docs = selectTests(index, ["README.md", "docs/a.md"]);
    assert.equal(docs.full, false);
    assert.deepEqual(docs.tests, []);
  } finally {
    p.done();
  }
});
test("scoped tests: a changed file in a language whose imports the index cannot follow runs the full suite", () => {
  const p = project({ "src/Cart.cs": "namespace Shop;\npublic class Cart {}\n", "tests/CartTests.cs": "using Shop;\n", "Sources/App/Cart.swift": "struct Cart {}\n", "Tests/AppTests/CartTests.swift": "import App\n" });
  try {
    const { index } = buildIndex(p.dir);
    assert.match(selectTests(index, ["src/Cart.cs"]).reason, /C#.*cannot follow/);
    assert.equal(selectTests(index, ["Sources/App/Cart.swift"]).full, true);
    for (const f of ["App.csproj", "pubspec.yaml", "Package.swift", "CMakeLists.txt", "mix.exs", "Directory.Build.props", "phpunit.xml"]) assert.equal(selectTests(index, [f]).full, true, f);
  } finally {
    p.done();
  }
});
test("test files are recognised in the usual layouts", () => {
  for (const f of ["test/a.js", "src/__tests__/a.ts", "a.test.ts", "a.spec.js", "pkg/a_test.go", "tests/test_a.py", "test_a.py", "src/CartTest.java", "e2e/login.ts", "app/CartTest.php", "Sources/AppTests/CartTests.swift", "lib/cart_test.dart", "spec/cart_spec.rb", "src/CartTests.cs"]) assert.ok(isTestFile(f), f);
  for (const f of ["src/latest.js", "contest.py", "src/testing.go", "src/Manifest.php", "Sources/App/Contest.swift"]) assert.ok(!isTestFile(f), f);
});

test("the context pack names the files that define related code when an index exists", () => {
  const p = project({ "src/billing/invoice.js": "export function createInvoice() {}\n", "src/app.js": "import './billing/invoice.js'\n" });
  try {
    buildIndex(p.dir);
    const pack = buildPack(p.dir, "send an invoice by email");
    assert.match(pack, /src\/billing\/invoice\.js:1 function createInvoice \(1 dependents\)/);
  } finally {
    p.done();
  }
});

// 2.29.4: reuse across the owner's projects. Each index file records its project's folder, so the index store is the list of
// projects this computer has worked on. --find points to matches there; nothing in another project is run or copied.
// 2.29.6 (audit 6, F2): only from a project that says so. Its own .claude/kit.json has "shareCode": true and the owner approved
// that on this computer; "client": true always wins. Until then every project ever indexed was offered to every other one, a
// client project's worktree had no kit.json and so did not count as client work, and each match gave the full folder path with
// the advice to "name where it came from".
const data = mkdtempSync(join(tmpdir(), "idxdata-"));
process.env.KIT_DATA_DIR = data; // the approvals go here, not to the real data folder
test.after(() => rmSync(data, { recursive: true, force: true }));
const MONEY = { "src/money.js": "// Money.\nexport function formatMoney(cents) { return cents; }\n" };
// Another project on this computer, indexed into the same store. `kit` is its .claude/kit.json; `approve` is the owner's yes.
const also = (store, files, kit, approve = true) => {
  const p = project(kit ? { ...files, ".claude/kit.json": JSON.stringify(kit) } : files);
  process.env.STARTER_KIT_INDEX_DIR = store; // project() points the store at a new folder each time
  if (kit && approve) trustEntries(p.dir, entriesOf(kit, p.dir));
  buildIndex(p.dir);
  return p;
};
const find = (dir, store, name = "formatMoney") => spawnSync(process.execPath, [join(HERE, "code-index.mjs"), "--project", dir, "--find", name], { encoding: "utf8", env: { ...process.env, STARTER_KIT_INDEX_DIR: store } });

test("--find also names matches in the owner's other projects, but only from a project that shares its code and that the owner approved", () => {
  const mine = project({ "src/app.js": "export const run = () => 1;\n" });
  const store = mine.store;
  const shop = also(store, MONEY, { shareCode: true });
  const silent = also(store, MONEY);
  const unapproved = also(store, MONEY, { shareCode: true }, false);
  const client = also(store, MONEY, { shareCode: true, client: true });
  const gone = also(store, MONEY, { shareCode: true });
  rmSync(gone.dir, { recursive: true, force: true });
  try {
    process.env.STARTER_KIT_INDEX_DIR = store;
    assert.ok(entriesOf({ shareCode: true }).includes("share:code") && !entriesOf({}).includes("share:code"), "sharing is one of the things the owner approves");
    const hits = findElsewhere(mine.dir, "formatMoney");
    assert.deepEqual(hits.map((h) => [h.project, h.file, h.line]), [[shop.dir, "src/money.js", 2]]);
    assert.deepEqual(findElsewhere(shop.dir, "formatMoney"), [], "a project's own code is not 'elsewhere'");
    const cli = find(mine.dir, store);
    assert.match(cli.stdout, /Not found in the index/);
    assert.ok(cli.stdout.includes(`  ${basename(shop.dir)}/src/money.js:2  function formatMoney`), cli.stdout);
    assert.match(cli.stdout, /In your other projects \(.*never write that project's name or folder into code, comments or commit messages\)/, "the output itself says what to do with a match, so the builder's instructions don't have to");
    assert.doesNotMatch(cli.stdout, /name where it came from/);
    assert.equal(cli.stdout.split(shop.dir).length - 1, 1, "the folder is given once, to read the file from: " + cli.stdout);
    for (const p of [silent, unapproved, client, gone]) assert.ok(!cli.stdout.includes(basename(p.dir)), cli.stdout);
  } finally {
    for (const p of [mine, shop, silent, unapproved, client, gone]) p.done();
  }
});

test("both sharing settings are in the settings page and the set-up steps, and the approval prompt says what sharing means", () => {
  const settings = readFileSync(join(HERE, "..", "..", "..", "docs", "settings.md"), "utf8");
  assert.match(settings, /\| `\{ "shareCode": true \}` \|[^\n]*approval/);
  assert.match(settings, /\| `\{ "client": true \}` \|[^\n]*never offered/);
  const init = readFileSync(join(HERE, "..", "commands", "init.md"), "utf8");
  assert.match(init, /"shareCode": true/);
  assert.match(init, /"client": true/);
  assert.match(readFileSync(join(HERE, "..", "hooks", "safety-guard.mjs"), "utf8"), /share:code\$\/, "SHOW this project's code to your other projects/);
});

test("a worktree counts as its project: its index is not offered on its own, and its project is not 'elsewhere' to it", () => {
  const mine = project({ "src/app.js": "export const run = () => 1;\n" });
  const store = mine.store;
  const outside = mkdtempSync(join(tmpdir(), "idxwt-"));
  const g = (dir, ...a) => spawnSync("git", ["-C", dir, "-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
  const withWorktree = (kit) => {
    const p = also(store, { ...MONEY, ".gitignore": ".claude/\n" }, kit);
    g(p.dir, "add", "-A");
    g(p.dir, "commit", "-q", "-m", "x");
    const wt = join(p.dir, ".claude", "worktrees", "feat");
    assert.equal(g(p.dir, "worktree", "add", "-q", "-b", "feat", wt).status, 0);
    buildIndex(wt);
    return { ...p, wt };
  };
  const client = withWorktree({ client: true });
  const shop = withWorktree({ shareCode: true });
  try {
    process.env.STARTER_KIT_INDEX_DIR = store;
    assert.equal(existsSync(join(client.wt, ".claude", "kit.json")), false, "kit.json is git-ignored here, so the worktree has none");
    assert.deepEqual(findElsewhere(mine.dir, "formatMoney").map((h) => h.project), [shop.dir], "one match, from the project itself");
    assert.deepEqual(findElsewhere(shop.wt, "formatMoney"), [], "from inside a builder's worktree");
    const far = join(outside, "wt");
    assert.equal(g(shop.dir, "worktree", "add", "-q", "-b", "far", far).status, 0);
    buildIndex(far);
    assert.deepEqual(findElsewhere(far, "formatMoney"), [], "from a worktree kept outside the project folder");
    assert.deepEqual(findElsewhere(mine.dir, "formatMoney").map((h) => h.project), [shop.dir]);
  } finally {
    for (const p of [mine, client, shop]) p.done();
    rmSync(outside, { recursive: true, force: true });
  }
});

// Seen on GitHub's Windows runners: the temp folder is an 8.3 short name (C:\Users\RUNNER~1\...), while git writes the
// worktree's link back to its project with the long name, so the project looked like another one to its own worktree.
test("a worktree counts as its project when the project's folder was given by its 8.3 short name", { skip: process.platform !== "win32" }, (t) => {
  const base = mkdtempSync(join(tmpdir(), "idx-long-folder-name-"));
  const short = spawnSync("cmd", ["/d", "/c", `for %I in ("${base}") do @echo %~sI`], { encoding: "utf8", windowsVerbatimArguments: true }).stdout.trim();
  const saved = { TEMP: process.env.TEMP, TMP: process.env.TMP, store: process.env.STARTER_KIT_INDEX_DIR };
  try {
    if (!short.includes("~") || short.toLowerCase() === base.toLowerCase()) return t.skip("short names are off on this drive");
    process.env.TEMP = process.env.TMP = short;
    const mine = project({ "src/app.js": "export const run = () => 1;\n" });
    const shop = also(mine.store, { ...MONEY, ".gitignore": ".claude/\n" }, { shareCode: true });
    const g = (...a) => spawnSync("git", ["-C", shop.dir, "-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
    g("add", "-A");
    g("commit", "-q", "-m", "x");
    const wt = join(shop.dir, ".claude", "worktrees", "feat");
    assert.equal(g("worktree", "add", "-q", "-b", "feat", wt).status, 0);
    buildIndex(wt);
    process.env.STARTER_KIT_INDEX_DIR = mine.store;
    assert.deepEqual(findElsewhere(mine.dir, "formatMoney").map((h) => h.project), [shop.dir], "the project itself is still offered");
    assert.deepEqual(findElsewhere(wt, "formatMoney"), [], "its own worktree is not shown the project as another one");
  } finally {
    for (const [k, v] of Object.entries({ TEMP: saved.TEMP, TMP: saved.TMP, STARTER_KIT_INDEX_DIR: saved.store })) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    rmSync(base, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("a name this project already has is not looked up in the other projects", () => {
  const mine = project({ "lib/money.js": "export function formatMoney(c) { return c; }\n" });
  const shop = also(mine.store, MONEY, { shareCode: true });
  try {
    const cli = find(mine.dir, mine.store);
    assert.match(cli.stdout, /lib\/money\.js:1  function formatMoney/);
    assert.doesNotMatch(cli.stdout, /other projects/i);
    assert.match(find(mine.dir, mine.store, "formatMone").stdout, /other projects/i, "only an exact match here stops the search elsewhere");
  } finally {
    for (const p of [mine, shop]) p.done();
  }
});

test("outside the tests, an environment variable cannot move the index folder (a project's settings can set one)", () => {
  const mine = project({ "src/app.js": "export const run = () => 1;\n" });
  const planted = mkdtempSync(join(tmpdir(), "idxplant-"));
  const real = mkdtempSync(join(tmpdir(), "idxreal-"));
  try {
    const env = { ...process.env, STARTER_KIT_INDEX_DIR: planted, KIT_DATA_DIR: real, CLAUDE_PROJECT_DIR: mine.dir };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, [join(HERE, "code-index.mjs"), "--project", mine.dir], { encoding: "utf8", env, cwd: mine.dir });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(readdirSync(planted), [], "nothing is written where the variable points");
    assert.equal(readdirSync(join(real, "index")).length, 1, "the index is in the kit's own data folder");
  } finally {
    mine.done();
    for (const d of [planted, real]) rmSync(d, { recursive: true, force: true });
  }
});

test("the builder searches with --find (which shows the other projects), and the milestone step runs the design checks", () => {
  const read = (f) => readFileSync(join(HERE, "..", f), "utf8");
  assert.match(read("agents/implementer.md"), /code-index\.mjs" --project \. --find/);
  const accept = read("commands/accept.md");
  for (const s of ["design-check.mjs", "icon-check.mjs", "craft-check.mjs", ".claude/screens"]) assert.ok(accept.includes(s), s);
});

test("a 10,000-file codebase indexes in reasonable time, and re-indexing is fast", { timeout: 240000 }, () => {
  const files = {};
  for (let i = 0; i < 10000; i++) {
    const d = `pkg${i % 100}`;
    files[`${d}/m${i}.js`] = `import './m${i - 100}.js'\nimport '../pkg${(i + 1) % 100}/m${i + 1}.js'\nexport function f${i}() {}\nexport class C${i} {}\n` + "// filler\n".repeat(30);
  }
  const p = project(files);
  try {
    const g = (...a) => spawnSync("git", ["-C", p.dir, "-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" });
    g("add", "-A");
    g("commit", "-q", "-m", "x");
    let t = Date.now();
    const r = buildIndex(p.dir);
    const first = Date.now() - t;
    assert.equal(r.total, 10000);
    t = Date.now();
    const again = buildIndex(p.dir);
    const second = Date.now() - t;
    assert.equal(again.reread, 0);
    assert.ok(first < 120000, `first build took ${first} ms`);
    assert.ok(second < first, `re-index (${second} ms) should be faster than the first build (${first} ms)`);
    t = Date.now();
    const hits = impact(again.index, ["pkg0/m0.js"]);
    assert.ok(hits.length > 0 && Date.now() - t < 5000);
    console.log(`# 10k files: first ${first} ms, re-index ${second} ms, impact ${hits.length} dependents`);
  } finally {
    p.done();
  }
});
