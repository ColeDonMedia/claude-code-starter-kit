// Tests for the hard stop on review rounds (agent-route.mjs). The feature workflow's stop rule says round 6 always goes to the
// owner; until now that lived only in the instructions, so a run that drifted from them could send a builder round after round.
// The hook now refuses to start a builder once the build state is at review round 6 or later, unless the owner's go-ahead for
// that round is recorded (build-state.mjs --set ownerRound=<n>).
// Run: node --test plugins/starter-kit/hooks/round-cap.test.mjs   (and with KIT_VIA_GATE=1)
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hookPath } from "../scripts/test-via-gate.mjs";
import { record } from "../scripts/flight-lib.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROUTE = hookPath(HERE, "agent-route.mjs");
const STATE = join(HERE, "..", "scripts", "build-state.mjs");

function sandbox() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "cap-")));
  const data = mkdtempSync(join(tmpdir(), "cap-data-"));
  const logs = mkdtempSync(join(tmpdir(), "cap-log-"));
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, KIT_DATA_DIR: data, STARTER_KIT_FLIGHT_DIR: logs, CLAUDE_CODE_SUBAGENT_MODEL_FORCE: "" };
  const run = (payload) => spawnSync(process.execPath, [ROUTE], { input: JSON.stringify({ cwd: dir, session_id: "s", ...payload }), encoding: "utf8", env });
  const state = (...a) => {
    const r = spawnSync(process.execPath, [STATE, "--project", dir, ...a], { encoding: "utf8", env });
    assert.equal(r.status, 0, r.stderr);
  };
  // An agent that has finished, as the flight recorder logs it (its id and type), so a later message to it can be told apart.
  const finished = (aid, agent) => {
    const was = process.env.STARTER_KIT_FLIGHT_DIR;
    process.env.STARTER_KIT_FLIGHT_DIR = logs;
    record(dir, { ev: "use", agent, aid, end: 40000 });
    if (was === undefined) delete process.env.STARTER_KIT_FLIGHT_DIR;
    else process.env.STARTER_KIT_FLIGHT_DIR = was;
  };
  return { dir, run, state, finished, done: () => [dir, data, logs].forEach((d) => rmSync(d, { recursive: true, force: true })) };
}
const verdict = (r) => (r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput : { permissionDecision: "allow" });
const launch = (type, caller = "starter-kit:conductor") => ({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_use_id: "t", ...(caller ? { agent_id: "a1", agent_type: caller } : {}), tool_input: { subagent_type: type, prompt: "x", description: "x" } });
const atRound = (s, n) => s.state("--set", "item=Invoices list", "stage=review", `round=${n}`, "branch=feat/invoices", "base=abc");

test("round 6 and later: a builder is refused, whoever starts it, and the reason points at the owner and worth-it", () => {
  const s = sandbox();
  try {
    for (const n of [6, 7, 9]) {
      atRound(s, n);
      for (const caller of ["starter-kit:conductor", null]) {
        const v = verdict(s.run(launch("starter-kit:implementer", caller)));
        assert.equal(v.permissionDecision, "deny", `round ${n}, started by ${caller ?? "the main conversation"}`);
        assert.match(v.permissionDecisionReason, new RegExp(`round ${n}`));
        assert.match(v.permissionDecisionReason, /owner/i);
        assert.match(v.permissionDecisionReason, /worth-it\.mjs/);
        assert.match(v.permissionDecisionReason, /ownerRound=/);
      }
    }
  } finally {
    s.done();
  }
});

test("rounds 1 to 5, the first build, and no build at all: a builder starts as before", () => {
  const s = sandbox();
  try {
    assert.equal(verdict(s.run(launch("starter-kit:implementer"))).permissionDecision, "allow", "no build state");
    s.state("--set", "item=Invoices list", "stage=build", "base=abc");
    assert.equal(verdict(s.run(launch("starter-kit:implementer"))).permissionDecision, "allow", "the first build");
    for (const n of [1, 3, 5]) {
      atRound(s, n);
      assert.equal(verdict(s.run(launch("starter-kit:implementer"))).permissionDecision, "allow", `round ${n}`);
    }
  } finally {
    s.done();
  }
});

test("round 6: reviewers and the red team still run, so the round's findings can reach the owner", () => {
  const s = sandbox();
  try {
    atRound(s, 6);
    for (const type of ["starter-kit:reviewer", "starter-kit:challenger", "starter-kit:security-reviewer", "starter-kit:red-team", "starter-kit:ui-reviewer"]) {
      assert.equal(verdict(s.run(launch(type))).permissionDecision, "allow", type);
    }
  } finally {
    s.done();
  }
});

test("the owner's go-ahead lets exactly that round's builder start, and no later round", () => {
  const s = sandbox();
  try {
    atRound(s, 6);
    s.state("--set", "ownerRound=6");
    assert.equal(verdict(s.run(launch("starter-kit:implementer"))).permissionDecision, "allow", "round 6, owner said keep going");
    atRound(s, 7);
    assert.equal(verdict(s.run(launch("starter-kit:implementer"))).permissionDecision, "deny", "round 7 needs its own go-ahead");
    s.state("--set", "ownerRound=7");
    assert.equal(verdict(s.run(launch("starter-kit:implementer"))).permissionDecision, "allow", "round 7, owner said keep going again");
  } finally {
    s.done();
  }
});

test("a round the workflow forgot to record still counts: the highest round seen is the one that applies", () => {
  const s = sandbox();
  try {
    atRound(s, 6);
    // a later --set that lowers the round (by mistake or by drift) does not reopen the loop
    s.state("--set", "round=2");
    assert.equal(verdict(s.run(launch("starter-kit:implementer"))).permissionDecision, "deny");
  } finally {
    s.done();
  }
});

test("finished, or after the merge: the fix of a gap found while proving it is not a review round", () => {
  const s = sandbox();
  try {
    atRound(s, 7);
    for (const stage of ["merge", "prove", "records", "done"]) {
      s.state("--set", `stage=${stage}`);
      assert.equal(verdict(s.run(launch("starter-kit:implementer"))).permissionDecision, "allow", stage);
    }
  } finally {
    s.done();
  }
});

// 2.48.0: the usual fix path wakes the same builder with SendMessage, which no hook saw, so the cap only stopped a fresh builder.
const message = (to, caller = "starter-kit:conductor") => ({ hook_event_name: "PreToolUse", tool_name: "SendMessage", tool_use_id: "t", ...(caller ? { agent_id: "c1", agent_type: caller } : {}), tool_input: { to, message: "Findings: …" } });

test("round 6 and later: waking the builder with a message is refused like starting one, and so is a message to an agent the kit cannot name", () => {
  const s = sandbox();
  try {
    s.finished("b1", "starter-kit:implementer");
    s.finished("r1", "starter-kit:reviewer");
    for (const n of [6, 8]) {
      atRound(s, n);
      for (const caller of ["starter-kit:conductor", null]) {
        for (const to of ["b1", "b1 [3fa9c1]", "builder-of-invoices"]) {
          const v = verdict(s.run(message(to, caller)));
          assert.equal(v.permissionDecision, "deny", `round ${n}, to ${to}, from ${caller ?? "the main conversation"}`);
          assert.match(v.permissionDecisionReason, new RegExp(`round ${n}`));
          assert.match(v.permissionDecisionReason, /owner/i);
          assert.match(v.permissionDecisionReason, /ownerRound=/);
        }
      }
    }
  } finally {
    s.done();
  }
});

test("round 6: a message to a reviewer or back to the main conversation still goes, so the round's findings can reach the owner", () => {
  const s = sandbox();
  try {
    s.finished("b1", "starter-kit:implementer");
    s.finished("r1", "starter-kit:reviewer");
    atRound(s, 6);
    assert.equal(verdict(s.run(message("r1"))).permissionDecision, "allow", "a reviewer");
    assert.equal(verdict(s.run(message("main", "starter-kit:conductor"))).permissionDecision, "allow", "the main conversation");
  } finally {
    s.done();
  }
});

test("below round 6, with the owner's go-ahead, or with no build at all: a message to the builder goes as before", () => {
  const s = sandbox();
  try {
    s.finished("b1", "starter-kit:implementer");
    assert.equal(verdict(s.run(message("b1"))).permissionDecision, "allow", "no build state");
    atRound(s, 5);
    assert.equal(verdict(s.run(message("b1"))).permissionDecision, "allow", "round 5");
    atRound(s, 6);
    s.state("--set", "ownerRound=6");
    assert.equal(verdict(s.run(message("b1"))).permissionDecision, "allow", "round 6, owner said keep going");
    assert.equal(verdict(s.run(message("someone-else"))).permissionDecision, "allow", "round 6 with the go-ahead: any message");
  } finally {
    s.done();
  }
});

test("a new item starts with no rounds, whatever the last one reached", () => {
  const s = sandbox();
  try {
    atRound(s, 8);
    s.state("--set", "item=Customer search", "stage=build", "base=def");
    assert.equal(verdict(s.run(launch("starter-kit:implementer"))).permissionDecision, "allow");
  } finally {
    s.done();
  }
});
