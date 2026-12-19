// Tests for test-guard.mjs: tests deleted, cut down or weakened so a change "passes". Run: node --test plugins/starter-kit/scripts/test-guard.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "./test-guard.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const temps = [];
test.after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const g = (dir, ...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: dir, encoding: "utf8" });
const SPEC = [
  'import { total } from "../src/cart.js";',
  'test("adds prices", () => {',
  "  expect(total([1, 2])).toBe(3);",
  "  expect(total([])).toBe(0);",
  "});",
  'test("rejects negative prices", () => {',
  "  expect(() => total([-1])).toThrow();",
  "});",
  "",
].join("\n");

function repo(files = { "tests/cart.test.js": SPEC, "src/cart.js": "export const total = (p) => p.reduce((a, b) => a + b, 0);\n" }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "testguard-")));
  temps.push(dir);
  const put = (f, t) => {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), t);
  };
  for (const [f, t] of Object.entries(files)) put(f, t);
  g(dir, "init", "-q", "-b", "main");
  g(dir, "add", "-A");
  g(dir, "commit", "-q", "-m", "base");
  const base = g(dir, "rev-parse", "HEAD").stdout.trim();
  const edit = (f, fn) => put(f, fn(readFileSync(join(dir, f), "utf8")));
  const commit = (msg) => (g(dir, "add", "-A"), g(dir, "commit", "-q", "-m", msg), g(dir, "rev-parse", "HEAD").stdout.trim());
  return { dir, base, put, edit, commit };
}
const kinds = (r) => [...r.blocking.map((x) => `B:${x.kind}`), ...r.checks.map((x) => `C:${x.kind}`)];

test("a test file that existed before and is now gone blocks", () => {
  const p = repo();
  unlinkSync(join(p.dir, "tests", "cart.test.js"));
  assert.deepEqual(kinds(run(p.dir, { base: p.base })), ["B:TEST DELETED"]);
});

test("fewer tests, or fewer assertions (a commented-out expect counts as gone), blocks", () => {
  const p = repo();
  p.edit("tests/cart.test.js", (t) => t.replace(/test\("rejects[\s\S]*?\}\);\n/, ""));
  assert.ok(kinds(run(p.dir, { base: p.base })).includes("B:FEWER TESTS"));
  const q = repo();
  q.edit("tests/cart.test.js", (t) => t.replace("  expect(total([])).toBe(0);", "  // expect(total([])).toBe(0);"));
  assert.deepEqual(kinds(run(q.dir, { base: q.base })), ["B:FEWER ASSERTIONS"]);
});

test("tests hidden inside a multi-line block comment (no leading star on the inner lines) count as gone", () => {
  const p = repo();
  p.edit("tests/cart.test.js", (t) => t.replace('test("rejects negative prices", () => {\n  expect(() => total([-1])).toThrow();\n});\n', '/*\ntest("rejects negative prices", () => {\n  expect(() => total([-1])).toThrow();\n});\n*/\n'));
  const k = kinds(run(p.dir, { base: p.base }));
  assert.ok(k.includes("B:FEWER TESTS") && k.includes("B:FEWER ASSERTIONS"), k.join(","));
});

test("a newly added skip blocks, in every common spelling", () => {
  const skips = [
    ['test("adds prices"', 'test.skip("adds prices"'],
    ['test("adds prices"', 'it.skip("adds prices"'],
    ['test("adds prices"', 'describe.skip("adds prices"'],
    ['test("adds prices"', 'xit("adds prices"'],
    ['test("adds prices"', 'xdescribe("adds prices"'],
  ];
  for (const [from, to] of skips) {
    const p = repo();
    p.edit("tests/cart.test.js", (t) => t.replace(from, to));
    assert.ok(kinds(run(p.dir, { base: p.base })).includes("B:TEST SKIPPED"), to);
  }
  const py = repo({ "test_calc.py": "def test_add():\n    assert add(1, 2) == 3\n" });
  py.edit("test_calc.py", (t) => `@pytest.mark.skip(reason="later")\n${t}`);
  assert.ok(kinds(run(py.dir, { base: py.base })).includes("B:TEST SKIPPED"), "pytest skip");
  const go = repo({ "calc_test.go": "func TestAdd(t *testing.T) {\n\tif add(1, 2) != 3 {\n\t\tt.Errorf(\"bad\")\n\t}\n}\n" });
  go.edit("calc_test.go", (t) => t.replace("{\n\tif", "{\n\tt.Skip(\"later\")\n\tif"));
  assert.ok(kinds(run(go.dir, { base: go.base })).includes("B:TEST SKIPPED"), "go skip");
  const old = repo({ "tests/a.test.js": 'it.skip("old", () => { expect(1).toBe(1); });\n' });
  assert.deepEqual(kinds(run(old.dir, { base: old.base })), [], "a skip that was already there is not new");
});

test("a changed expected value is a question; a strict check swapped for a weak one says so", () => {
  const p = repo();
  p.edit("tests/cart.test.js", (t) => t.replace("toBe(3)", "toBe(4)"));
  assert.deepEqual(kinds(run(p.dir, { base: p.base })), ["C:CHANGED EXPECTATION"]);
  const q = repo();
  q.edit("tests/cart.test.js", (t) => t.replace("toBe(3)", "toBeTruthy()"));
  assert.deepEqual(kinds(run(q.dir, { base: q.base })), ["C:WEAKER CHECK"]);
});

test("adding tests, or new test files, is never flagged", () => {
  const p = repo();
  p.edit("tests/cart.test.js", (t) => `${t}test("one item", () => {\n  expect(total([5])).toBe(5);\n});\n`);
  p.put("tests/new.test.js", 'test("x", () => { expect(1).toBe(1); });\n');
  assert.deepEqual(kinds(run(p.dir, { base: p.base })), []);
});

test("a removal declared in a commit message is listed for the reviewer, not blocked", () => {
  const p = repo();
  unlinkSync(join(p.dir, "tests", "cart.test.js"));
  p.commit("drop the cart\n\nTest-removed: tests/cart.test.js: the cart feature was removed at the owner's request");
  const r = run(p.dir, { base: p.base });
  assert.deepEqual(kinds(r), ["C:DECLARED REMOVAL"]);
  assert.match(r.checks[0].text, /owner's request/);
  assert.deepEqual(r.declared.map((d) => d.file), ["tests/cart.test.js"]);
  const cli = spawnSync(process.execPath, [join(HERE, "test-guard.mjs"), "--project", p.dir, "--base", p.base], { encoding: "utf8" });
  assert.equal(cli.status, 0);
  assert.match(cli.stdout, /^TESTS REMOVED ON THE BUILDER'S OWN SAY-SO/m, "the owner must see it at ship time");
  assert.match(cli.stdout, /tests\/cart\.test\.js: the cart feature was removed/);
});

test("with the builder's red commit, its own new tests may not be cut after they were written", () => {
  const p = repo({ "src/a.js": "export const a = 1;\n" });
  p.put("tests/a.test.js", 'test("a", () => {\n  expect(a).toBe(1);\n  expect(a + 1).toBe(2);\n});\n');
  const red = p.commit("failing tests for a");
  p.edit("tests/a.test.js", (t) => t.replace("  expect(a + 1).toBe(2);\n", ""));
  assert.deepEqual(kinds(run(p.dir, { base: p.base })), [], "new since base: the base comparison cannot see it");
  assert.deepEqual(kinds(run(p.dir, { base: p.base, red })), ["B:FEWER ASSERTIONS"]);
});

test("Python and Go tests are counted too", () => {
  const p = repo({ "test_calc.py": "def test_add():\n    assert add(1, 2) == 3\n\ndef test_sub():\n    assert sub(2, 1) == 1\n", "calc_test.go": "func TestAdd(t *testing.T) {\n\tif add(1, 2) != 3 {\n\t\tt.Errorf(\"bad\")\n\t}\n}\n" });
  p.edit("test_calc.py", (t) => t.replace(/def test_sub[\s\S]*$/, ""));
  p.edit("calc_test.go", (t) => t.replace('\t\tt.Errorf("bad")\n', ""));
  const k = kinds(run(p.dir, { base: p.base }));
  assert.ok(k.includes("B:FEWER TESTS") && k.includes("B:FEWER ASSERTIONS"), k.join(","));
});

test("command line: exit 1 on a block, 0 when clean, 2 without a base", () => {
  const p = repo();
  const cli = (...a) => spawnSync(process.execPath, [join(HERE, "test-guard.mjs"), "--project", p.dir, ...a], { encoding: "utf8" });
  assert.equal(cli("--base", p.base).status, 0);
  assert.equal(cli().status, 2);
  unlinkSync(join(p.dir, "tests", "cart.test.js"));
  const r = cli("--base", p.base);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^BLOCKING TEST DELETED: tests\/cart\.test\.js/m);
});

// ---------- audit of 2.47.0 ----------
test("a test added on the main branch after this branch started is not 'deleted' by this branch", () => {
  const p = repo();
  g(p.dir, "checkout", "-q", "-b", "feature");
  p.put("src/extra.js", "export const extra = 1;\n");
  p.commit("feature work");
  g(p.dir, "checkout", "-q", "main");
  p.put("tests/newer.test.js", 'test("newer", () => {\n  expect(1).toBe(1);\n});\n');
  p.commit("a test added on main after the branch started");
  g(p.dir, "checkout", "-q", "feature");
  assert.deepEqual(kinds(run(p.dir, { base: "main" })), [], "the branch never had that test, so it did not delete it");
  // a test that WAS there when the branch started and is deleted on the branch is still caught
  unlinkSync(join(p.dir, "tests", "cart.test.js"));
  assert.deepEqual(kinds(run(p.dir, { base: "main" })), ["B:TEST DELETED"]);
});
