// Tests for pkg-check.mjs: how install commands are read, and the Go module lookup.
// Run: node --test plugins/starter-kit/scripts/pkg-check.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { parseInstalls, lookup } from "./pkg-check.mjs";

const names = (c, ps = false) => parseInstalls(c, ps).flatMap((x) => x.names);
const outside = (c, ps = false) => parseInstalls(c, ps).flatMap((x) => x.nonRegistry);

test("an npm: alias is vetted as the package it really names", () => {
  assert.deepEqual(names("npm install lodash@npm:evil-pkg"), ["evil-pkg"]);
  assert.deepEqual(names("npm install lodash@npm:evil-pkg@^1.2.0"), ["evil-pkg"]);
  assert.deepEqual(names("npm install lodash@npm:@evil/pkg@1"), ["@evil/pkg"]);
  assert.deepEqual(names("yarn add react@npm:preact"), ["preact"]);
  assert.deepEqual(names("pnpm add lodash@npm:evil-pkg"), ["evil-pkg"]);
  assert.deepEqual(outside("npm install lodash@npm:evil-pkg"), []);
});

test("an npm package whose version part is a git, github, URL, file or tarball source cannot be vetted and is flagged", () => {
  for (const cmd of [
    "npm install lodash@github:x/evil",
    "npm install lodash@git+https://host.example/x/evil.git",
    "npm install lodash@git+ssh://git@host.example/x/evil.git",
    "npm install lodash@https://host.example/evil.tgz",
    "npm install lodash@http://host.example/evil.tgz",
    "npm install lodash@file:../evil",
    "npm install lodash@gitlab:x/evil",
    "npm install lodash@bitbucket:x/evil",
    "npm install lodash@x/evil",
    "npm install @scope/pkg@github:x/evil",
    "yarn add lodash@github:x/evil",
  ]) {
    const r = parseInstalls(cmd);
    assert.equal(r.flatMap((x) => x.nonRegistry).length, 1, cmd);
    assert.deepEqual(r.flatMap((x) => x.names), [], `${cmd}: the plain name must not be vetted as if it were the source`);
  }
});

test("ordinary npm versions, tags and ranges are still plain names", () => {
  assert.deepEqual(names("npm install lodash@4.17.21 express@latest zod@^3 @types/node@20"), ["lodash", "express", "zod", "@types/node"]);
  assert.deepEqual(outside("npm install lodash@4.17.21 express@latest zod@^3 @types/node@20"), []);
});

test("a pip PEP 508 direct URL is flagged, however it is written", () => {
  for (const cmd of [
    "pip install requests@https://host.example/evil.zip",
    "pip install requests@http://host.example/evil",
    "pip install 'requests @ https://host.example/evil.zip'",
    "pip install requests @ https://host.example/evil.zip",
    "pip install requests[socks]@https://host.example/evil.zip",
    "pip install requests@git+https://host.example/x/evil.git",
    "pip install requests@file:///tmp/evil",
    "uv add requests@https://host.example/evil.zip",
    "pip install git+https://host.example/x/evil.git",
    "pip install https://host.example/evil.zip",
  ]) {
    const r = parseInstalls(cmd);
    assert.ok(r.flatMap((x) => x.nonRegistry).length >= 1, `${cmd} must be flagged as not from the registry`);
    assert.ok(!r.flatMap((x) => x.names).includes("@"), `${cmd}: a lone @ is not a package name`);
  }
});

test("ordinary pip requirements are still plain names", () => {
  assert.deepEqual(names("pip install requests==2.31.0 'flask[async]>=3' numpy"), ["requests", "flask", "numpy"]);
  assert.deepEqual(outside("pip install requests==2.31.0 numpy"), []);
});

test("Go module lookups run side by side (small cap) and give the same answer as one at a time", async (t) => {
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  let inFlight = 0;
  let peak = 0;
  const calls = [];
  const setup = (status) => {
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight--;
      return { ok: status(String(url)) === 200, status: status(String(url)) };
    };
  };
  const path = "github.com/a/b/c/d/e/f/g";
  // only the shortest module path exists: all 404 until github.com/a/b
  setup((u) => (u.endsWith("github.com/a/b/@latest") ? 200 : 404));
  const found = await lookup("go", path);
  assert.equal(found.exists, true);
  assert.ok(peak > 1, "lookups should overlap");
  assert.ok(peak <= 6, `a small cap, got ${peak}`);
  // nothing exists
  setup(() => 404);
  assert.deepEqual(await lookup("go", path), { exists: false });
  // a server error ahead of the answer is "unknown", as when asked in order
  setup((u) => (u.endsWith("github.com/a/b/c/d/@latest") ? 500 : u.endsWith("github.com/a/b/@latest") ? 200 : 404));
  assert.deepEqual(await lookup("go", path), { unknown: true });
  // the longest path that exists wins over a shorter one that also exists
  setup((u) => (u.endsWith("github.com/a/b/c/@latest") || u.endsWith("github.com/a/b/@latest") ? 200 : 404));
  assert.equal((await lookup("go", path)).exists, true);
});
