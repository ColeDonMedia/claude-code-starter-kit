// Tests for connectors.mjs: which of the user's own connectors load in this project, switching the unneeded ones off for this
// project only, and giving one connector to a single agent. Run: node --test plugins/starter-kit/scripts/connectors.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { projectKey, listConnectors, readNeeds, planSwitch, applySwitch, agentFile } from "./connectors.mjs";

const SCRIPT = fileURLToPath(new URL("./connectors.mjs", import.meta.url));

function setup({ withEntry = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), "conn-home-"));
  const project = mkdtempSync(join(tmpdir(), "conn-proj-"));
  const key = resolve(project).replace(/\\/g, "/");
  const config = {
    numStartups: 7,
    mcpServers: {
      imagegen: { type: "http", url: "https://mcp.example.test/mcp" },
      modeler: { type: "stdio", command: "modeler-mcp", env: { MODELER_TOKEN: "x" } },
      keyed: { type: "http", url: "https://keyed.example.test/mcp", headers: { Authorization: "Bearer x" } },
    },
    projects: withEntry ? { [key]: { allowedTools: ["Bash(ls)"], hasTrustDialogAccepted: true, disabledMcpjsonServers: [] }, "/other/project": { disabledMcpServers: ["imagegen"] } } : {},
  };
  writeFileSync(join(home, ".claude.json"), JSON.stringify(config, null, 2));
  writeFileSync(join(project, ".mcp.json"), JSON.stringify({ mcpServers: { shared: { type: "http", url: "https://shared.example.test" } } }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: "" };
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, "--project", project, ...a], { encoding: "utf8", env });
  const cfg = () => JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"));
  const cleanup = () => [home, project].forEach((d) => rmSync(d, { recursive: true, force: true }));
  return { home, project, key, run, cfg, cleanup };
}

const ROADMAP = [
  "# Roadmap",
  "## Milestone 1 — Accounts",
  "Accepted: yes",
  "Connectors: none",
  "- [x] Sign in",
  "## Milestone 2 — Cover art",
  "Accepted: pending",
  "Connectors: imagegen (agent), modeler",
  "- [ ] Make covers",
  "## Milestone 3 — No line",
  "- [ ] Later",
].join("\n");

test("the project key is spelled the way Claude Code spells it (forward slashes), and an existing entry's spelling wins", () => {
  const s = setup();
  try {
    assert.equal(projectKey(s.project, s.cfg()), s.key);
    assert.ok(!projectKey(s.project, s.cfg()).includes("\\"));
    const upper = { projects: { [s.key.toUpperCase()]: {} } };
    if (process.platform === "win32") assert.equal(projectKey(s.project, upper), s.key.toUpperCase());
  } finally {
    s.cleanup();
  }
});

test("lists the user's own connectors with on or off here, and names the project's shared ones it leaves alone", () => {
  const s = setup();
  try {
    const c = s.cfg();
    c.projects[s.key].disabledMcpServers = ["modeler"];
    const l = listConnectors(s.project, c);
    assert.deepEqual(l.user.map((x) => [x.name, x.type, x.on]), [["imagegen", "http", true], ["modeler", "stdio", false], ["keyed", "http", true]]);
    assert.deepEqual(l.shared, ["shared"]);
  } finally {
    s.cleanup();
  }
});

test("a milestone's Connectors line says what it needs; '(agent)' means one agent gets it and the main chat does not", () => {
  assert.deepEqual(readNeeds(ROADMAP, "Cover art"), { found: true, chat: ["modeler"], agent: ["imagegen"] });
  assert.deepEqual(readNeeds(ROADMAP, "Accounts"), { found: true, chat: [], agent: [] });
  assert.equal(readNeeds(ROADMAP, "No line").found, false);
  assert.equal(readNeeds(ROADMAP, "Nothing like it").found, false);
});

test("the plan switches off every user connector the milestone does not need in the chat, and back on what it does", () => {
  const s = setup();
  try {
    const c = s.cfg();
    c.projects[s.key].disabledMcpServers = ["modeler"];
    const p = planSwitch(s.project, c, { chat: ["modeler"], agent: ["imagegen"] });
    assert.deepEqual(p.off.sort(), ["imagegen", "keyed"]);
    assert.deepEqual(p.on, ["modeler"]);
    assert.deepEqual(p.after.sort(), ["imagegen", "keyed"]);
    assert.deepEqual(p.unknown, []);
    assert.deepEqual(planSwitch(s.project, c, { chat: ["nope"], agent: [] }).unknown, ["nope"]);
    // A connector added for this project only is listed but never switched: only user-wide ones were proven live.
    c.projects[s.key].mcpServers = { localone: { type: "http", url: "https://local.example.test" } };
    assert.equal(listConnectors(s.project, c).local[0].name, "localone");
    assert.ok(!planSwitch(s.project, c, { chat: [], agent: [] }).after.includes("localone"));
  } finally {
    s.cleanup();
  }
});

test("applying writes only this project's disabledMcpServers, keeps every other byte of meaning, and backs the file up first", () => {
  const s = setup();
  try {
    const before = s.cfg();
    const r = applySwitch(s.project, ["imagegen", "keyed"], join(s.home, ".claude.json"));
    assert.equal(r.ok, true);
    const after = s.cfg();
    assert.deepEqual(after.projects[s.key].disabledMcpServers, ["imagegen", "keyed"]);
    const strip = (o) => {
      const c = structuredClone(o);
      delete c.projects[s.key].disabledMcpServers;
      return c;
    };
    assert.deepEqual(strip(after), strip(before)); // nothing else changed, other projects and secrets included
    assert.equal(Object.keys(after.projects).length, 2, "no second entry under another spelling");
    assert.deepEqual(JSON.parse(readFileSync(join(s.home, ".claude.json.kit-backup"), "utf8")), before);
  } finally {
    s.cleanup();
  }
});

test("never creates a project entry Claude Code has not made: it says to open Claude Code here once first", () => {
  const s = setup({ withEntry: false });
  try {
    const r = applySwitch(s.project, ["imagegen"], join(s.home, ".claude.json"));
    assert.equal(r.ok, false);
    assert.match(r.reason, /open Claude Code in this folder once/);
    assert.equal(s.cfg().projects[s.key], undefined);
  } finally {
    s.cleanup();
  }
});

test("a connector for one agent: only a web (http) connector with no headers; a local program or a key in the config is refused", () => {
  const s = setup();
  try {
    const c = s.cfg();
    const ok = agentFile("imagegen", c);
    assert.equal(ok.ok, true);
    assert.match(ok.text, /^---\nname: imagegen-connector\n/);
    assert.match(ok.text, /mcpServers:\n  - imagegen:\n      type: http\n      url: https:\/\/mcp\.example\.test\/mcp\n/);
    assert.match(agentFile("modeler", c).reason, /runs a program/);
    assert.match(agentFile("keyed", c).reason, /headers/);
    assert.doesNotMatch(JSON.stringify(agentFile("keyed", c)), /Bearer/);
    assert.match(agentFile("nope", c).reason, /not one of your connectors/);
  } finally {
    s.cleanup();
  }
});

test("command line: list, a milestone dry run, --apply with its agent file, --on, and honest exits", () => {
  const s = setup();
  try {
    writeFileSync(join(s.project, "ROADMAP.md"), ROADMAP);
    const list = s.run();
    assert.equal(list.status, 0);
    assert.match(list.stdout, /imagegen .*on here/);
    assert.match(list.stdout, /account/i); // says the account's and the app's own connectors are not switched from here

    const dry = s.run("--milestone", "Cover art");
    assert.equal(dry.status, 0);
    assert.match(dry.stdout, /would switch off here: imagegen, keyed/i);
    assert.equal(s.cfg().projects[s.key].disabledMcpServers, undefined, "a dry run writes nothing");

    const go = s.run("--milestone", "Cover art", "--apply");
    assert.equal(go.status, 0, go.stdout + go.stderr);
    assert.deepEqual(s.cfg().projects[s.key].disabledMcpServers.sort(), ["imagegen", "keyed"]);
    assert.ok(existsSync(join(s.project, ".claude", "agents", "imagegen-connector.md")));
    assert.match(go.stdout, /new chat/i);

    assert.equal(s.run("--on", "keyed").status, 0);
    assert.deepEqual(s.cfg().projects[s.key].disabledMcpServers, ["imagegen"]);

    assert.equal(s.run("--milestone", "No line").status, 1);
    assert.equal(s.run("--milestone", "Cover art", "--apply", "--keep", "x").status, 2);
  } finally {
    s.cleanup();
  }
});

test("never runs from a hook: the kit's hooks do not call it", () => {
  const hooks = join(fileURLToPath(new URL("../hooks", import.meta.url)));
  mkdirSync(hooks, { recursive: true });
  const r = spawnSync("git", ["grep", "-l", "connectors.mjs", "--", hooks], { encoding: "utf8", cwd: hooks });
  assert.equal((r.stdout || "").trim(), "");
});

// ---------- audit of 2.47.0 ----------
test("connector names in the roadmap match your connectors whatever their capitals", () => {
  const s = setup();
  try {
    const needs = readNeeds("## Milestone 1 — Art\nConnectors: ImageGen (agent), MODELER, Unknown\n", "Milestone 1");
    const p = planSwitch(s.project, s.cfg(), needs);
    assert.deepEqual(p.unknown, ["Unknown"], "only a name that is really not yours is unknown");
    assert.deepEqual(p.off, ["imagegen", "keyed"], "the agent-only and the unwanted one go off; MODELER keeps modeler on in the chat");
    const f = agentFile("ImageGen", s.cfg());
    assert.equal(f.ok, true, f.reason);
    assert.match(f.text, /url: https:\/\/mcp\.example\.test\/mcp/);
  } finally {
    s.cleanup();
  }
});
