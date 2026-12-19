// Tests for install-git-hooks.mjs. Run: node --test plugins/starter-kit/scripts/install-git-hooks.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const INSTALL = join(dirname(fileURLToPath(import.meta.url)), "install-git-hooks.mjs");
const FAKE_KEY = "AKIA" + "IOSFODNN7ZQ4XB2K";

function repo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "hook-")));
  const g = (...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: dir, encoding: "utf8", env: { ...process.env, KIT_PRIVATE_TERMS: "" } });
  const put = (rel, c) => { const p = join(dir, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, c); };
  g("init", "-q", "-b", "main");
  put("README.md", "hi\n");
  g("add", "-A");
  g("commit", "-q", "-m", "init");
  return { dir, g, put, install: (...x) => spawnSync("node", [INSTALL, "--project", dir, ...x], { encoding: "utf8" }), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test("installs the hook and the scanner copy; a commit with a secret is then refused by git itself", () => {
  const r = repo();
  try {
    assert.equal(r.install().status, 0);
    assert.ok(existsSync(join(r.dir, ".claude", "tools", "secret-scan.mjs")));
    r.put("cfg.js", `const k = "${FAKE_KEY}";\n`);
    r.g("add", "cfg.js");
    const c = r.g("commit", "-m", "leak");
    assert.notEqual(c.status, 0, "git must refuse the commit");
    assert.match(c.stdout + c.stderr, /Commit blocked/);
    assert.ok(!(c.stdout + c.stderr).includes(FAKE_KEY), "the key must not be echoed");
  } finally {
    r.cleanup();
  }
});

test("a clean commit still goes through", () => {
  const r = repo();
  try {
    r.install();
    r.put("app.js", "console.log(1)\n");
    r.g("add", "app.js");
    assert.equal(r.g("commit", "-m", "fine").status, 0);
  } finally {
    r.cleanup();
  }
});

test("an env file is refused", () => {
  const r = repo();
  try {
    r.install();
    r.put(".env", "X=1\n");
    r.g("add", "-f", ".env");
    assert.notEqual(r.g("commit", "-m", "env").status, 0);
  } finally {
    r.cleanup();
  }
});

test("an existing pre-commit hook that the kit did not write is never touched", () => {
  const r = repo();
  try {
    const mine = "#!/bin/sh\n# my own hook\nexit 0\n";
    writeFileSync(join(r.dir, ".git", "hooks", "pre-commit"), mine);
    const out = r.install();
    assert.equal(out.status, 0);
    assert.match(out.stdout, /left unchanged/);
    assert.equal(readFileSync(join(r.dir, ".git", "hooks", "pre-commit"), "utf8"), mine);
  } finally {
    r.cleanup();
  }
});

test("re-installing is safe, and uninstalling removes only the kit's hook", () => {
  const r = repo();
  try {
    r.install();
    assert.equal(r.install().status, 0);
    assert.match(r.install("--uninstall").stdout, /Removed/);
    assert.equal(existsSync(join(r.dir, ".git", "hooks", "pre-commit")), false);
    assert.match(r.install("--uninstall").stdout, /No starter-kit/);
  } finally {
    r.cleanup();
  }
});

test("outside a git repository it installs nothing", () => {
  const plain = realpathSync(mkdtempSync(join(tmpdir(), "nogit-")));
  try {
    const out = spawnSync("node", [INSTALL, "--project", plain], { encoding: "utf8" });
    assert.equal(out.status, 1);
    assert.equal(existsSync(join(plain, ".claude")), false);
  } finally {
    rmSync(plain, { recursive: true, force: true });
  }
});

// ---- the hook goes only into this repo's own hooks folder, and never through a link ----
import { symlinkSync, mkdirSync as mk, readdirSync } from "node:fs";

function outsideDir() {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "shared-hooks-")));
  return { d, cleanup: () => rmSync(d, { recursive: true, force: true }) };
}

test("a global core.hooksPath that points outside the repo is not written to, and the user is told why", () => {
  const r = repo();
  const shared = outsideDir();
  const cfg = join(shared.d, "..", `gitconfig-${Date.now()}`);
  try {
    writeFileSync(cfg, `[core]\n\thooksPath = ${shared.d.replace(/\\/g, "/")}\n`);
    const out = spawnSync("node", [INSTALL, "--project", r.dir], { encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: cfg, GIT_CONFIG_NOSYSTEM: "1" } });
    assert.notEqual(out.status, 0, out.stdout);
    assert.deepEqual(readdirSync(shared.d), [], "nothing may be written into a folder every repo shares");
    assert.equal(existsSync(join(r.dir, ".claude", "tools", "secret-scan.mjs")), false, "nothing is half-installed");
    assert.match(out.stdout + out.stderr, /not installed/i);
    assert.match(out.stdout + out.stderr, /shared|outside/i);
  } finally {
    rmSync(cfg, { force: true });
    shared.cleanup();
    r.cleanup();
  }
});

test("a core.hooksPath set in the repo that points outside it is refused the same way", () => {
  const r = repo();
  const shared = outsideDir();
  try {
    r.g("config", "core.hooksPath", shared.d);
    const out = r.install();
    assert.notEqual(out.status, 0);
    assert.deepEqual(readdirSync(shared.d), []);
    assert.match(out.stdout + out.stderr, /not installed/i);
    assert.notEqual(r.install("--uninstall").status, 0, "uninstalling never reaches outside either");
    assert.deepEqual(readdirSync(shared.d), []);
  } finally {
    shared.cleanup();
    r.cleanup();
  }
});

test("a core.hooksPath folder inside the repo is the repo's own, and is used", () => {
  const r = repo();
  try {
    r.g("config", "core.hooksPath", ".githooks");
    assert.equal(r.install().status, 0);
    assert.ok(existsSync(join(r.dir, ".githooks", "pre-commit")));
  } finally {
    r.cleanup();
  }
});

test("a core.hooksPath folder inside the repo is used when the project is given by its Windows short name (RUNNER~1)", (t) => {
  if (process.platform !== "win32") return t.skip("short (8.3) names are a Windows thing");
  const r = repo();
  try {
    const long = join(r.dir, "a project folder with a long name");
    mkdirSync(long);
    const short = spawnSync("cmd", ["/d", "/s", "/c", `"for %I in ("${long}") do @echo %~sI"`], { encoding: "utf8", windowsVerbatimArguments: true }).stdout.trim();
    if (!short || short.toLowerCase() === long.toLowerCase()) return t.skip("this drive makes no short names");
    const g = (...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { cwd: long, encoding: "utf8" });
    g("init", "-q", "-b", "main");
    g("config", "core.hooksPath", ".githooks");
    const res = spawnSync("node", [INSTALL, "--project", short], { encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
    assert.ok(existsSync(join(long, ".githooks", "pre-commit")));
  } finally {
    r.cleanup();
  }
});

test("a planted link at the hook or the scanner copy is never written through", (t) => {
  const r = repo();
  const shared = outsideDir();
  try {
    const victim = join(shared.d, "victim.txt");
    writeFileSync(victim, "original\n");
    try {
      symlinkSync(victim, join(r.dir, ".git", "hooks", "pre-commit"));
    } catch {
      t.skip("cannot create symlinks on this computer (needs developer mode or admin on Windows)");
      return;
    }
    let out = r.install();
    assert.notEqual(out.status, 0);
    assert.equal(readFileSync(victim, "utf8"), "original\n", "the hook must not be written through the link");
    assert.match(out.stdout + out.stderr, /link/i);
    rmSync(join(r.dir, ".git", "hooks", "pre-commit"));
    // the scanner copy
    mk(join(r.dir, ".claude", "tools"), { recursive: true });
    symlinkSync(victim, join(r.dir, ".claude", "tools", "secret-scan.mjs"));
    out = r.install();
    assert.notEqual(out.status, 0);
    assert.equal(readFileSync(victim, "utf8"), "original\n", "the scanner copy must not be written through the link");
    rmSync(join(r.dir, ".claude", "tools", "secret-scan.mjs"));
  } finally {
    shared.cleanup();
    r.cleanup();
  }
});

test("a folder link (junction) in place of the hooks folder or the tools folder is never written through", () => {
  const r = repo();
  const shared = outsideDir();
  try {
    // the repo's hooks folder replaced by a link to a shared folder
    rmSync(join(r.dir, ".git", "hooks"), { recursive: true, force: true });
    symlinkSync(shared.d, join(r.dir, ".git", "hooks"), "junction");
    let out = r.install();
    assert.notEqual(out.status, 0);
    assert.deepEqual(readdirSync(shared.d), [], "nothing may be created in the folder the link points to");
    assert.match(out.stdout + out.stderr, /link/i);
    rmSync(join(r.dir, ".git", "hooks"), { recursive: true, force: true });
    mk(join(r.dir, ".git", "hooks"), { recursive: true });
    // the tools folder replaced by a link
    mk(join(r.dir, ".claude"), { recursive: true });
    symlinkSync(shared.d, join(r.dir, ".claude", "tools"), "junction");
    out = r.install();
    assert.notEqual(out.status, 0);
    assert.deepEqual(readdirSync(shared.d), [], "nothing may be created in the folder the link points to");
  } finally {
    rmSync(join(r.dir, ".git", "hooks"), { recursive: true, force: true });
    rmSync(join(r.dir, ".claude", "tools"), { recursive: true, force: true });
    shared.cleanup();
    r.cleanup();
  }
});
